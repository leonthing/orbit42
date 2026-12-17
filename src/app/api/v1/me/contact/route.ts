import { apiUserId } from "@/lib/api-auth";
import { getAdminClient } from "@/lib/supabase";
import { contactOpenFor } from "@/lib/contact-access";
import { CONTACT_KEYS, parseContactForm, type ContactForm } from "@/lib/contact-info";
import { getMyContactForm } from "@/lib/contact-info-server";

export const dynamic = "force-dynamic";

// 내 연락 정보 (12/17) — 세션 본인만, 허용 목록 밖 계정은 404(앱은 404면 진입점을 그리지 않는다).
// GET·PUT 같은 모양: { website: { value, show }, phone: …, email: …, address: … }. PUT 은 4칸 통째로.
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const userId = await apiUserId(request);
  if (!userId) return json({ error: "로그인이 필요해요." }, 401);
  if (!contactOpenFor(userId)) return json({ error: "찾을 수 없어요." }, 404);
  return json(await getMyContactForm(userId));
}

export async function PUT(request: Request) {
  const userId = await apiUserId(request);
  if (!userId) return json({ error: "로그인이 필요해요." }, 401);
  if (!contactOpenFor(userId)) return json({ error: "찾을 수 없어요." }, 404);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "잘못된 요청이에요." }, 400);
  }
  // 빠진 칸이 '비우기'로 읽히지 않게, 4칸이 모두 있어야 받는다
  const src = (body && typeof body === "object" ? body : {}) as Record<string, { value?: unknown } | null>;
  if (!CONTACT_KEYS.every((k) => typeof src[k]?.value === "string")) return json({ error: "잘못된 요청이에요." }, 400);
  const parsed = parseContactForm(body);
  if ("error" in parsed) return json({ error: parsed.error }, 400);
  const { error } = await getAdminClient()
    .from("user_contact_info")
    .upsert({ user_id: userId, ...parsed.row, updated_at: new Date().toISOString() });
  if (error) {
    console.error("[me/contact] save", error.code);
    return json({ error: "저장하지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
  return json(Object.fromEntries(CONTACT_KEYS.map((k) => [k, { value: parsed.row[k] ?? "", show: parsed.row[`show_${k}`] }])) as ContactForm);
}
