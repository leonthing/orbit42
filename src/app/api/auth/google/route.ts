import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSignInUrl } from "@/lib/google";
import { NEXT_COOKIE, safeNext } from "@/lib/safe-next";

// GET /api/auth/google → redirect to Google OAuth for sign-in / sign-up.
// Accepts ?ref=<username> which is forwarded via OAuth state so fresh
// Google signups get credited to the referrer.
export async function GET(request: NextRequest) {
  const rawRef = (request.nextUrl.searchParams.get("ref") ?? "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  const state = rawRef ? `signin:${rawRef}` : "signin";
  const res = NextResponse.redirect(getSignInUrl(state));
  // 로그인 뒤 돌아갈 주소(⑦): state 는 그대로 두고 짧은 쿠키로 — 콜백의 웹 로그인 분기만 읽는다.
  // next 가 없거나 나쁘면 앞서 그만둔 시도의 쿠키를 지운다.
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  if (next) res.cookies.set(NEXT_COOKIE, next, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/api/google/callback" });
  else res.cookies.set(NEXT_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0, path: "/api/google/callback" });
  return res;
}
