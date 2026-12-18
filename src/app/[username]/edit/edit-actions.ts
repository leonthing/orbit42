"use server";

import { revalidatePath } from "next/cache";
import { getSession, type Education, type Experience, type SocialLinks } from "@/lib/auth";
import { parseSocialLinks } from "@/lib/social-links";
import { getAdminClient } from "@/lib/supabase";
import { requireUserId } from "@/lib/db";
import { parseContactForm, type ContactKey } from "@/lib/contact-info";
import { contactOpenFor } from "@/lib/contact-access";
import { parseCustomLinks } from "@/lib/custom-links";
import { nfc } from "@/lib/nfc";

type Input = {
  displayName: string;
  bio: string;
  socialLinks: SocialLinks;
  education: Education[];
  experience: Experience[];
  interests: string[];
  contact: unknown;
  links: unknown;
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** 연도 — 앞의 4자리 숫자를 뽑는다('2020년'·'2020.03' → '2020'). 못 읽으면 적힌 그대로 둔다(지우지 않는다). */
const YEAR = (v: unknown) => { const t = str(v); return t.match(/\d{4}/)?.[0] ?? t; };
class Bad extends Error {}
const limit = (v: string, max: number, what: string) => { if (v.length > max) throw new Bad(`${what}은(는) ${max}자까지 적을 수 있어요.`); return v; };

/** 학력·경력·관심사 — 옛 저장은 모양·길이를 거르지 않았다. 넘치면 잘라 버리지 않고 저장을 거절하고 이유를 알린다. */
function cleanEducation(v: unknown): Education[] {
  const list = Array.isArray(v) ? v : [];
  if (list.length > 20) throw new Bad("학력은 20개까지 적을 수 있어요.");
  return list.map((e) => {
    const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    return { school: limit(str(x.school), 100, "학교명"), degree: limit(str(x.degree), 60, "학위"), field: limit(str(x.field), 100, "전공"), startYear: limit(YEAR(x.startYear), 20, "연도"), endYear: limit(YEAR(x.endYear), 20, "연도") };
  }).filter((e) => e.school);
}
function cleanExperience(v: unknown): Experience[] {
  const list = Array.isArray(v) ? v : [];
  if (list.length > 20) throw new Bad("경력은 20개까지 적을 수 있어요.");
  return list.map((e) => {
    const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    return { company: limit(str(x.company), 100, "회사·조직"), role: limit(str(x.role), 100, "직무"), description: limit(str(x.description), 1000, "성과"), startYear: limit(YEAR(x.startYear), 20, "연도"), endYear: limit(YEAR(x.endYear), 20, "연도"), current: x.current === true };
  }).filter((e) => e.company);
}
function cleanInterests(v: unknown): string[] {
  const out: string[] = [];
  for (const t of Array.isArray(v) ? v : []) { const s = limit(str(t), 40, "관심사"); if (s && !out.includes(s)) out.push(s); }
  if (out.length > 20) throw new Bad("관심사는 20개까지 적을 수 있어요.");
  return out;
}

/**
 * 프로필 편집 저장(12/17) — 세션 본인만. 모든 칸을 먼저 검사하고(하나라도 틀리면 아무것도 안 바꿈) 저장한다.
 * users 행(이름·소개·소셜·학력·경력·관심사·링크 페이지 버튼)은 한 번의 update 로 — 일부만 저장되는 일이 없게.
 * 연락 정보는 따로 표라 마지막에. 그것만 실패하면 무엇이 저장됐는지 문구에 적는다. 생년월일은 건드리지 않는다(설정 › 계정).
 */
export async function saveProfileEdit(input: Input): Promise<{ success: true } | { error: string; field?: string }> {
  const userId = await requireUserId();
  const session = await getSession();
  if (!session) return { error: "다시 로그인해 주세요." };
  const src = (input && typeof input === "object" ? input : {}) as Partial<Input>;
  const displayName = nfc(str(src.displayName)); // ⑥ 이름은 NFC 로 저장(옛 설정 저장과 같게)
  if (!displayName) return { error: "이름을 적어 주세요.", field: "displayName" };
  if (displayName.length > 100) return { error: "이름은 100자까지 적을 수 있어요.", field: "displayName" };
  const bio = str(src.bio);
  if (bio.length > 500) return { error: "소개는 500자까지 적을 수 있어요.", field: "displayName" };
  let education: Education[], experience: Experience[], interests: string[];
  try {
    education = cleanEducation(src.education);
    experience = cleanExperience(src.experience);
    interests = cleanInterests(src.interests);
  } catch (e) {
    if (e instanceof Bad) return { error: e.message };
    throw e;
  }
  const social = parseSocialLinks(src.socialLinks ?? {});
  if ("error" in social) return { error: social.error };
  const contactOpen = contactOpenFor(userId);
  const contact = contactOpen && src.contact ? parseContactForm(src.contact) : null;
  if (contact && "error" in contact) return { error: contact.error, field: `contact.${contact.field as ContactKey}` };
  const links = parseCustomLinks(src.links ?? []);
  if ("error" in links) return { error: links.error, field: "links" };

  const db = getAdminClient();
  const { error } = await db
    .from("users")
    .update({
      display_name: displayName,
      bio: bio || null,
      social_links: social.links,
      education,
      experience,
      interests,
      custom_links: links.links,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId)
    .eq("username", session.username);
  if (error) return { error: "저장하지 못했어요. 아무것도 바뀌지 않았어요. 잠시 후 다시 시도해 주세요." };
  if (contact && !("error" in contact)) {
    const { error: ce } = await db.from("user_contact_info").upsert({ user_id: userId, ...contact.row, updated_at: new Date().toISOString() });
    if (ce) {
      revalidatePath("/", "layout");
      return { error: "연락 정보만 저장하지 못했어요. 나머지(이름·소개·링크 등)는 저장됐어요. 다시 저장해 주세요.", field: "contact.website" };
    }
  }
  revalidatePath("/", "layout");
  return { success: true };
}

/** 설정 › 계정의 생년월일 — 이 칸만 바꾼다 */
export async function saveBirthDate(value: string | null): Promise<{ success: true } | { error: string }> {
  const userId = await requireUserId();
  const v = typeof value === "string" && value ? value : null;
  if (v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)))) return { error: "날짜를 확인해 주세요." };
  const { error } = await getAdminClient().from("users").update({ birth_date: v, updated_at: new Date().toISOString() }).eq("id", userId);
  if (error) return { error: "저장하지 못했어요." };
  return { success: true };
}
