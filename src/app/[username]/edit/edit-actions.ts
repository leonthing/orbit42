"use server";

import { revalidatePath } from "next/cache";
import { getSession, updateProfile, type Education, type Experience, type SocialLinks } from "@/lib/auth";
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

/**
 * 프로필 편집 저장(12/17) — 세션 본인만. 모든 칸을 먼저 검사하고(하나라도 틀리면 아무것도 안 바꿈) 그 뒤에 저장.
 * 생년월일은 건드리지 않는다(설정 › 계정). 연락 정보는 허용 목록 계정만.
 */
export async function saveProfileEdit(input: Input): Promise<{ success: true } | { error: string; field?: string }> {
  const userId = await requireUserId();
  const session = await getSession();
  if (!session) return { error: "다시 로그인해 주세요." };
  const src = (input && typeof input === "object" ? input : {}) as Partial<Input>;
  const displayName = typeof src.displayName === "string" ? src.displayName.trim() : "";
  if (!displayName) return { error: "이름을 적어 주세요.", field: "displayName" };

  const contactOpen = contactOpenFor(userId);
  const contact = contactOpen && src.contact ? parseContactForm(src.contact) : null;
  if (contact && "error" in contact) return { error: contact.error, field: `contact.${contact.field as ContactKey}` };
  const links = parseCustomLinks(src.links ?? []);
  if ("error" in links) return { error: links.error, field: "links" };

  const r = await updateProfile(session.username, displayName, undefined, src.socialLinks ?? {}, {
    bio: typeof src.bio === "string" ? src.bio : null,
    education: Array.isArray(src.education) ? src.education : [],
    experience: Array.isArray(src.experience) ? src.experience : [],
    interests: Array.isArray(src.interests) ? src.interests.filter((x) => typeof x === "string") : [],
  });
  if ("error" in r && r.error) return { error: r.error };

  const db = getAdminClient();
  const { error: le } = await db.from("users").update({ custom_links: links.links }).eq("id", userId);
  if (le) return { error: "링크 페이지 버튼을 저장하지 못했어요." };
  if (contact && !("error" in contact)) {
    const { error: ce } = await db.from("user_contact_info").upsert({ user_id: userId, ...contact.row, updated_at: new Date().toISOString() });
    if (ce) return { error: "연락 정보를 저장하지 못했어요." };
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
