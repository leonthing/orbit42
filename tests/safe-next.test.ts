import test from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "../src/lib/safe-next";

test("같은 사이트 경로는 그대로(쿼리·# 포함)", () => {
  assert.equal(safeNext("/feed"), "/feed");
  assert.equal(safeNext("/leokim/bookings?tab=host"), "/leokim/bookings?tab=host");
  assert.equal(safeNext("/a/blog/new#x"), "/a/blog/new#x");
});

test("나쁜 next 6가지 — 모두 거절(null → /calendar)", () => {
  const bad = [
    "//evil.com/x", // 1 프로토콜 상대 주소
    "/\\evil.com", // 2 역슬래시
    "https://evil.com/x", // 3 다른 호스트
    "/feed\r\nSet-Cookie: x=1", // 4 제어 문자
    "/" + "a".repeat(600), // 5 아주 긴 값
    "/%2F%2Fevil.com", // 6 인코딩된 //
  ];
  for (const b of bad) assert.equal(safeNext(b), null, JSON.stringify(b.slice(0, 40)));
});

test("그 밖의 거절: 빈 값·글자 아님·상대 경로·인코딩된 역슬래시·제어 문자·자바스크립트·로그인 쪽", () => {
  for (const b of [null, undefined, 3, "", "feed", "/%5Cevil.com", "/x%0Ay", "javascript:alert(1)", "/javascript:alert(1)", "/login?next=/feed", "/api/auth/google", "/", "%2F%2Fevil.com", "/%E0%A4%A"])
    assert.equal(safeNext(b), null, String(b));
});
