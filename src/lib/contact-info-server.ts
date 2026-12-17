// 일반 서버 모듈 — 서버 액션 아님. 연락 정보를 방문자에게 내보내는 판정은 여기 하나로.
import { getAdminClient } from "@/lib/supabase";
import { hiddenFrom } from "@/lib/profile-privacy";
import { contactOpenFor } from "@/lib/contact-access";
import { CONTACT_KEYS, publicContactOf, type ContactForm, type ContactRow, type PublicContact } from "@/lib/contact-info";

const COLS = "website, phone, email, address, show_website, show_phone, show_email, show_address";

/** 본인 설정 화면용. userId 는 세션 사용자 본인. */
export async function getMyContactForm(userId: string): Promise<ContactForm> {
  const { data } = await getAdminClient().from("user_contact_info").select(COLS).eq("user_id", userId).maybeSingle();
  const row = data as ContactRow | null;
  return Object.fromEntries(
    CONTACT_KEYS.map((k) => [k, { value: row?.[k] ?? "", show: row?.[`show_${k}`] === true }]),
  ) as ContactForm;
}

/**
 * owner(아이디)의 연락 정보 중 viewer(로그인 아이디, 손님은 null)에게 보여도 되는 것.
 * 없는 사람·비공개·어느 쪽이든 차단·조회 오류(표가 아직 없는 경우 포함)는 빈 값.
 */
export async function visibleContactFor(
  ownerUsername: string,
  viewerUsername: string | null,
): Promise<{ name: string; contact: PublicContact } | null> {
  const db = getAdminClient();
  const { data: owner } = await db
    .from("users")
    .select("id, username, display_name, is_private")
    .eq("username", ownerUsername)
    .maybeSingle();
  if (!owner || !contactOpenFor(owner.id as string) || hiddenFrom(owner, viewerUsername)) return null;

  if (viewerUsername && viewerUsername !== owner.username) {
    const { data: viewer, error: ve } = await db.from("users").select("id").eq("username", viewerUsername).maybeSingle();
    if (ve) return null;
    if (viewer) {
      const me = viewer.id as string;
      const { data: blocks, error: be } = await db
        .from("user_blocks")
        .select("blocker_id")
        .or(`and(blocker_id.eq.${me},blocked_id.eq.${owner.id}),and(blocker_id.eq.${owner.id},blocked_id.eq.${me})`)
        .limit(1);
      if (be || (blocks ?? []).length > 0) return null;
    }
  }

  const { data, error } = await db.from("user_contact_info").select(COLS).eq("user_id", owner.id).maybeSingle();
  if (error) return null;
  const contact = publicContactOf(data as ContactRow | null);
  if (Object.keys(contact).length === 0) return null;
  return { name: (owner.display_name as string | null) || (owner.username as string), contact };
}
