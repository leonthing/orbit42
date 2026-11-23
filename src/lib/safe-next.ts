/**
 * 로그인 뒤 돌아갈 주소(next) 검사 — 받는 곳(/api/auth/google·AuthCard)과 쓰는 곳(콜백·AuthCard) 양쪽에서 부른다(⑦).
 * 같은 사이트 경로만: '/' 로 시작, '//'·'/\'·역슬래시·제어 문자·다른 호스트·512자 넘김은 거절.
 * 로그인·가입·API 로 되돌아가는 주소와 첫 화면('/')도 거절 — 거절이면 null(부르는 쪽이 /calendar 로).
 * 서버·화면 양쪽에서 쓰므로 서버 전용 모듈을 들이지 않는다.
 */
const BASE = "https://orbit42.invalid";

export function safeNext(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  // 인코딩해 숨긴 것(%2F%2F·%5C·%0A 등)도 풀어서 같은 검사
  let dec: string;
  try {
    dec = decodeURIComponent(raw);
  } catch {
    return null;
  }
  // eslint-disable-next-line no-control-regex
  if (dec.startsWith("//") || dec.includes("\\") || /[\u0000-\u001f\u007f]/.test(dec) || /^\/[^/?#]*:/.test(dec)) return null;
  let u: URL;
  try {
    u = new URL(raw, BASE);
  } catch {
    return null;
  }
  if (u.origin !== BASE) return null;
  const path = u.pathname;
  if (path === "/" || /^\/(login|signup|api|oauth|forgot-password|reset-password|verify-email)(\/|$)/.test(path)) return null;
  return path + u.search + u.hash;
}

export const NEXT_COOKIE = "orbit42_next";
