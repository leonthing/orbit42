"use server";

import { revalidatePath } from "next/cache";
import { getSession, type Education, type Experience, type SocialLinks } from "@/lib/auth";
import { parseSocialLinks } from "@/lib/social-links";
import { getAdminClient } from "@/lib/supabase";
import { requireUserId } from "@/lib/db";
import { parseContactForm, type ContactKey } from "@/lib/contact-info";
import { contactOpenFor } from "@/lib/contact-access";
import { parseCustomLinks } from "@/lib/custom-links";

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

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const YEAR = (v: unknown) => { const t = str(v, 8); return /^\d{4}$/.test(t) ? t : ""; };

/** 학력·경력·관심사 — 옛 설정 저장(updateProfile)은 모양·길이를 거르지 않았다. 여기서 칸·길이·개수를 정해 걸러 낸다. */
function cleanEducation(v: unknown): Education[] {
  return (Array.isArray(v) ? v : []).slice(0, 10).map((e) => {
    const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    return { school: str(x.school, 100), degree: str(x.degree, 60), field: str(x.field, 100), startYear: YEAR(x.startYear), endYear: YEAR(x.endYear) };
  }).filter((e) => e.school);
}
function cleanExperience(v: unknown): Experience[] {
  return (Array.isArray(v) ? v : []).slice(0, 10).map((e) => {
    const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    return { company: str(x.company, 100), role: str(x.role, 100), description: str(x.description, 500), startYear: YEAR(x.startYear), endYear: YEAR(x.endYear), current: x.current === true };
  }).filter((e) => e.company);
}
function cleanInterests(v: unknown): string[] {
  const out: string[] = [];
  for (const t of Array.isArray(v) ? v : []) { const s = str(t, 40); if (s && !out.includes(s)) out.push(s); if (out.length >= 10) break; }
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
  const displayName = str(src.displayName, 100);
  if (!displayName) return { error: "이름을 적어 주세요.", field: "displayName" };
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
      bio: str(src.bio, 500) || null,
      social_links: social.links,
      education: cleanEducation(src.education),
      experience: cleanExperience(src.experience),
      interests: cleanInterests(src.interests),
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
