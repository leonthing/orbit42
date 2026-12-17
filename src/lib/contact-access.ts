/**
 * 프로필 연락 정보 + QR — 처리방침 개정 전 허용 목록(12/17 PO, 명함 lib/cards-access 와 같은 방식).
 * env CONTACT_PREVIEW_USER_IDS(쉼표로 구분한 users.id). 값이 없거나 비면 아무에게도 열지 않는다(fail closed).
 * CONTACT_OFF=1 이면 모두 닫는다. 입력·QR 은 본인이, 표시·vCard 는 프로필 주인이 목록에 있을 때만.
 */
export function contactOpenFor(userId: string | null | undefined): boolean {
  if (!userId || process.env.CONTACT_OFF === "1") return false;
  const raw = process.env.CONTACT_PREVIEW_USER_IDS ?? "";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(userId);
}
