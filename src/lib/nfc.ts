/**
 * 한글 자모가 풀린 글(NFD — 맥·Google 에서 온 이름·붙여 넣은 글)을 합친 글(NFC)로 맞춘다.
 * DB ilike·화면 안 includes 는 정규화를 하지 않아, 한쪽만 NFD 면 같은 글자도 못 찾는다(11/24 조사 ㄱ).
 * 저장할 때와 검색어 양쪽에 쓴다. 글자가 아닌 값은 그대로 돌려준다.
 */
export function nfc<T>(v: T): T {
  return (typeof v === "string" ? v.normalize("NFC") : v) as T;
}
