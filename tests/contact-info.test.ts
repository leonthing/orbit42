import { test } from "node:test";
import assert from "node:assert/strict";
import { parseContactForm, publicContactOf, buildVCard, contactHref } from "../src/lib/contact-info";

const on = (value: string) => ({ value, show: true });

test("웹사이트는 http(s)만", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://a.b", "mailto:a@b.co", "file:///etc/passwd"]) {
    assert.ok("error" in parseContactForm({ website: on(bad) }), bad);
  }
  const r = parseContactForm({ website: on("example.com") });
  assert.ok("row" in r && r.row.website?.startsWith("https://example.com"));
});

test("빈 칸은 null + 공개 꺼짐, show 는 true 일 때만 켜짐", () => {
  const r = parseContactForm({ phone: on("  "), email: { value: "a@example.com", show: "yes" } });
  assert.ok("row" in r);
  assert.equal(r.row.phone, null);
  assert.equal(r.row.show_phone, false);
  assert.equal(r.row.show_email, false);
});

test("허용하지 않은 키는 행에 들어가지 않는다", () => {
  const r = parseContactForm({ user_id: "someone-else", role: "admin" });
  assert.ok("row" in r);
  assert.deepEqual(Object.keys(r.row).sort(), ["address", "email", "phone", "show_address", "show_email", "show_phone", "show_website", "website"]);
});

test("꺼진 칸은 공개 값에 키 자체가 없다", () => {
  const c = publicContactOf({ website: "https://example.com/", show_website: false, phone: "010-0000-0000", show_phone: true, email: "a@example.com", show_email: false, address: "비밀 주소", show_address: false });
  assert.deepEqual(c, { phone: "010-0000-0000" });
  const v = buildVCard("시험", c);
  for (const s of ["example.com", "비밀 주소", "EMAIL", "URL", "ADR"]) assert.ok(!v.includes(s), s);
});

test("DB 에 나쁜 값이 있어도 그릴 때 뺀다", () => {
  assert.deepEqual(publicContactOf({ website: "javascript:alert(1)", show_website: true }), {});
});

test("vCard 줄 끼워 넣기 방지", () => {
  const v = buildVCard("a\r\nTEL:999", { address: "x;y,z" });
  assert.ok(!/\r\nTEL:999/.test(v));
  assert.ok(v.includes(String.raw`x\;y\,z`));
});

test("전화·이메일 링크", () => {
  assert.equal(contactHref("phone", "+82 (10) 0000-0000"), "tel:+821000000000");
  assert.equal(contactHref("email", "a+b@example.com"), "mailto:a%2Bb@example.com");
  assert.ok("error" in parseContactForm({ email: on("a@b.co?bcc=x@y.z") }));
});

test("허용 목록: 비면 아무도, 목록에 있는 id 만, CONTACT_OFF 가 앞선다", async () => {
  const { contactOpenFor } = await import("../src/lib/contact-access");
  delete process.env.CONTACT_OFF;
  delete process.env.CONTACT_PREVIEW_USER_IDS;
  assert.equal(contactOpenFor("a"), false);
  process.env.CONTACT_PREVIEW_USER_IDS = "a, b";
  assert.equal(contactOpenFor("b"), true);
  assert.equal(contactOpenFor("c"), false);
  assert.equal(contactOpenFor(null), false);
  process.env.CONTACT_OFF = "1";
  assert.equal(contactOpenFor("a"), false);
});

test("공개 스위치: 기본 꺼짐, CONTACT_PUBLIC=1 이면 모두, CONTACT_OFF=1 이 우선", async () => {
  const { contactOpenFor } = await import("@/lib/contact-access");
  const keep = { ...process.env };
  try {
    delete process.env.CONTACT_OFF;
    delete process.env.CONTACT_PUBLIC;
    process.env.CONTACT_PREVIEW_USER_IDS = "a";
    assert.equal(contactOpenFor("a"), true);
    assert.equal(contactOpenFor("b"), false);
    process.env.CONTACT_PUBLIC = "1";
    assert.equal(contactOpenFor("b"), true);
    assert.equal(contactOpenFor(null), false);
    process.env.CONTACT_OFF = "1";
    assert.equal(contactOpenFor("a"), false);
    assert.equal(contactOpenFor("b"), false);
  } finally {
    process.env = keep;
  }
});

test("전화번호: 복사·자동 완성 문자를 바로잡아 저장, 내선 허용, 거절은 그 칸을 알려 줌", () => {
  const save = (v: string) => parseContactForm({ phone: on(v) });
  const ok: [string, string][] = [
    ["010-1234-5678", "010-1234-5678"], ["\u202A010-1234-5678\u202C", "010-1234-5678"], ["\u202A+82 10-1234-5678\u202C", "+82 10-1234-5678"],
    ["\u200E010-1234-5678", "010-1234-5678"], ["010\u20111234\u20115678", "010-1234-5678"], ["010–1234–5678", "010-1234-5678"],
    ["０１０-１２３４-５６７８", "010-1234-5678"], ["010\u00A01234\u00A05678", "010 1234 5678"],
    ["+82 (0)10-1234-5678", "+82 (0)10-1234-5678"],
  ];
  for (const [input, want] of ok) {
    const r = save(input);
    assert.ok(!("error" in r), input);
    if (!("error" in r)) { assert.equal(r.row.phone, want, input); assert.equal(r.row.show_phone, true); }
  }
  // 내선·*·# 는 거절 — tel: 링크(웹·앱 아이콘 모두 숫자만 남긴다)에서 본 번호 뒤에 이어 붙어 다른 번호로 걸리지 않게
  for (const bad of ["전화해", "12", "010-1234-5678; drop", "*123#", "02-123-4567 ext. 12", "02-123-4567 내선 12", "02-123-4567 x12", "010-1234-5678#1"]) {
    const r = save(bad);
    assert.ok("error" in r && r.field === "phone", bad);
  }
  // 저장되는 값은 숫자·+ 외엔 기호뿐이라 tel: 은 본 번호 그대로
  for (const [input] of ok) {
    const r = save(input);
    if (!("error" in r)) assert.match(contactHref("phone", r.row.phone!)!, /^tel:\+?\d{9,13}$/, input);
  }
  assert.equal(contactHref("phone", "+82 (0)10-1234-5678"), "tel:+8201012345678");
  // 옛 값이 남아 있어도 공개 판정에서 한 번 더 거른다
  assert.deepEqual(publicContactOf({ phone: "02-123-4567 내선 12", show_phone: true }), {});
});

test("이메일·웹사이트도 보이지 않는 문자를 뺀다", () => {
  const r = parseContactForm({ email: on("\u202Aa@example.com\u202C"), website: on("\u200Bexample.com") });
  assert.ok(!("error" in r));
  if (!("error" in r)) { assert.equal(r.row.email, "a@example.com"); assert.equal(r.row.website, "https://example.com/"); }
});
