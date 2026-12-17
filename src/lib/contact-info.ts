// 프로필 연락 정보 — 순수 로직(클라이언트에서 import 해도 됨). DB 는 contact-info-server.ts
import { safeHttpUrl } from "@/lib/custom-links";

export const CONTACT_KEYS = ["website", "phone", "email", "address"] as const;
export type ContactKey = (typeof CONTACT_KEYS)[number];

export type ContactForm = Record<ContactKey, { value: string; show: boolean }>;
/** 방문자에게 나가도 되는 값만 — 꺼진 칸·빈 칸은 키 자체가 없다 */
export type PublicContact = Partial<Record<ContactKey, string>>;
export type ContactRow = { [K in ContactKey]: string | null } & { [K in ContactKey as `show_${K}`]: boolean };

export const CONTACT_LABEL: Record<ContactKey, string> = {
  website: "웹사이트",
  phone: "전화번호",
  email: "이메일",
  address: "주소",
};

/** 보이지 않는 서식 문자(연락처 복사·자동 완성이 붙이는 방향 표시 U+202A~202E·U+2066~2069, LRM, 폭 없는 공백, BOM 등) */
const INVISIBLE = new RegExp("\\p{Cf}", "gu");
/** 여러 가지 대시(줄바꿈 안 되는 하이픈·en/em dash·빼기 기호·전각) → '-' */
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;
/** 전화번호 — 숫자와 + - ( ) . 공백만. 내선·*·# 는 받지 않는다(tel: 링크에서 본 번호에 이어 붙어 다른 번호로 걸리므로, 앱 아이콘 포함) */
const PHONE = /^\+?[\d\s().-]{3,40}$/;

function normalizeValue(key: ContactKey, raw: string): string | null {
  // 주소는 글자 모양을 바꾸지 않는다(NFC). 나머지는 전각 숫자·문자를 반각으로(NFKC).
  const v = raw.replace(INVISIBLE, "").normalize(key === "address" ? "NFC" : "NFKC").trim();
  if (key === "website") {
    if (v.length > 300 || /\s/.test(v)) return null;
    // scheme 이 있으면 그대로 검사(http·https 만), 없으면 https:// 를 붙인다. 'host:8080' 은 scheme 이 아니다.
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d)/.test(v);
    const url = safeHttpUrl(hasScheme ? v : `https://${v}`);
    return url && url.length <= 300 ? url : null;
  }
  if (key === "phone") {
    const p = v.replace(DASHES, "-").replace(/\s+/g, " ");
    return PHONE.test(p) && p.replace(/\D/g, "").length >= 3 ? p : null;
  }
  if (key === "email") {
    return v.length <= 254 && /^[^\s@,;:<>"?&]+@[^\s@,;:<>"?&]+\.[^\s@,;:<>"?&.]+$/.test(v) ? v : null;
  }
  return v.length <= 300 ? v.replace(/\s*[\r\n]+\s*/g, " ") : null;
}

const INVALID: Record<ContactKey, string> = {
  website: "웹사이트는 http(s) 주소만 넣을 수 있어요.",
  phone: "전화번호는 숫자와 + - ( ) 로 적어 주세요. 내선 번호는 빼고 적어 주세요.",
  email: "이메일 주소를 확인해 주세요.",
  address: "주소는 300자까지 적을 수 있어요.",
};

/** 저장할 때 — 허용한 칸만 읽고 검사한다. 빈 칸은 null + 공개 꺼짐. */
export function parseContactForm(input: unknown): { row: ContactRow } | { error: string; field: ContactKey } {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const row = {} as Record<string, string | boolean | null>;
  for (const k of CONTACT_KEYS) {
    const f = (src[k] && typeof src[k] === "object" ? src[k] : {}) as { value?: unknown; show?: unknown };
    const raw = typeof f.value === "string" ? f.value : "";
    if (!raw.trim()) {
      row[k] = null;
      row[`show_${k}`] = false;
      continue;
    }
    const v = normalizeValue(k, raw);
    if (v === null) return { error: INVALID[k], field: k };
    row[k] = v;
    row[`show_${k}`] = f.show === true;
  }
  return { row: row as ContactRow };
}

/** 그릴 때 — 켜진 칸만, 그리고 한 번 더 검사해서 */
export function publicContactOf(row: Partial<ContactRow> | null | undefined): PublicContact {
  const out: PublicContact = {};
  if (!row) return out;
  for (const k of CONTACT_KEYS) {
    const raw = row[k];
    if (row[`show_${k}`] !== true || typeof raw !== "string" || !raw.trim()) continue;
    const v = normalizeValue(k, raw);
    if (v !== null) out[k] = v;
  }
  return out;
}

export function contactHref(key: ContactKey, value: string): string | null {
  if (key === "website") return value;
  if (key === "phone") return `tel:${value.replace(/[^\d+]/g, "")}`;
  if (key === "email") return `mailto:${encodeURIComponent(value).replace(/%40/g, "@")}`;
  return null;
}

const vEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/([,;])/g, "\\$1");

/** vCard 3.0 — 이름 + 공개 칸만 */
export function buildVCard(name: string, c: PublicContact): string {
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:;${vEsc(name)};;;`, `FN:${vEsc(name)}`];
  if (c.phone) lines.push(`TEL;TYPE=CELL:${vEsc(c.phone)}`);
  if (c.email) lines.push(`EMAIL;TYPE=INTERNET:${vEsc(c.email)}`);
  if (c.website) lines.push(`URL:${c.website}`);
  if (c.address) lines.push(`ADR:;;${vEsc(c.address)};;;;`);
  lines.push("END:VCARD");
  return lines.join("\r\n") + "\r\n";
}
