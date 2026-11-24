/** 앱 피드백이 어느 앱에서 왔는지(⑩) — 안드로이드 앱은 appVersion 을 "android 2.2.0" 처럼 보낸다. 그 밖(iOS 1.10.0 은 "1.10.0 (52)")은 지금처럼 iOS */
export function feedbackSource(appVersion: unknown): { platform: "iOS" | "Android"; version: string } {
  const raw = typeof appVersion === "string" ? appVersion.trim().slice(0, 40) : "";
  const m = /^android\s+(.+)$/i.exec(raw);
  if (m) return { platform: "Android", version: m[1].slice(0, 30) };
  return { platform: "iOS", version: raw.slice(0, 30) };
}
