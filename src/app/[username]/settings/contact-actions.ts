"use server";

import { revalidatePath } from "next/cache";
import { getAdminClient } from "@/lib/supabase";
import { requireUserId } from "@/lib/db";
import { parseContactForm } from "@/lib/contact-info";
import { contactOpenFor } from "@/lib/contact-access";

/** 내 연락 정보 저장 — 세션 사용자 본인 행만, 허용한 칸만(parseContactForm). */
export async function saveMyContactInfo(input: unknown) {
  const userId = await requireUserId();
  if (!contactOpenFor(userId)) return { error: "아직 쓸 수 없는 기능이에요." };
  const parsed = parseContactForm(input);
  if ("error" in parsed) return { error: parsed.error, field: parsed.field };
  const { error } = await getAdminClient()
    .from("user_contact_info")
    .upsert({ user_id: userId, ...parsed.row, updated_at: new Date().toISOString() });
  if (error) return { error: "저장에 실패했어요." };
  revalidatePath("/", "layout");
  return { success: true as const, row: parsed.row };
}
