import test from "node:test";
import assert from "node:assert/strict";
import { feedbackSource } from "../src/lib/feedback-source";

test("iOS 1.10.0 요청은 지금처럼 iOS", () => {
  assert.deepEqual(feedbackSource("1.10.0 (52)"), { platform: "iOS", version: "1.10.0 (52)" });
  assert.deepEqual(feedbackSource(undefined), { platform: "iOS", version: "" });
});
test("안드로이드 앱은 Android", () => {
  assert.deepEqual(feedbackSource("android 2.2.0"), { platform: "Android", version: "2.2.0" });
  assert.deepEqual(feedbackSource("Android 2.1.0-debug"), { platform: "Android", version: "2.1.0-debug" });
});
test("android 단어만으로는 Android 아님", () => {
  assert.deepEqual(feedbackSource("android"), { platform: "iOS", version: "android" });
});
