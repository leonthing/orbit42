import test from "node:test";
import assert from "node:assert/strict";
import { nfc } from "../src/lib/nfc";
import { likeContains } from "../src/lib/like";

const NFD = (s: string) => s.normalize("NFD");

test("NFD 한글 → NFC(글자 수가 줄고 같은 글이 된다)", () => {
  const d = NFD("주간 회의");
  assert.ok(d.length > "주간 회의".length);
  assert.equal(nfc(d), "주간 회의");
  assert.equal(nfc("이미 합친 글"), "이미 합친 글");
});

test("글자가 아닌 값은 그대로", () => {
  assert.equal(nfc(undefined), undefined);
  assert.equal(nfc(null), null);
  assert.equal(nfc(3), 3);
});

test("NFD 검색어 → NFC 로 맞춘 뒤 LIKE 패턴(저장된 NFC 와 같은 글자)", () => {
  assert.equal(likeContains(nfc(NFD("김하린")).trim()), "%김하린%");
  assert.notEqual(likeContains(NFD("김하린")), "%김하린%"); // 맞추지 않으면 다른 글자
});

test("화면 안 검색(블로그 목록과 같은 비교): 양쪽 NFC 면 서로 찾아진다", () => {
  const n = (x: string) => x.normalize("NFC").toLowerCase();
  assert.ok(n(NFD("시험 회의록")).includes(n("회의")));
  assert.ok(n("시험 회의록").includes(n(NFD("회의"))));
  assert.ok(!NFD("시험 회의록").includes("회의")); // 맞추기 전엔 못 찾음
});
