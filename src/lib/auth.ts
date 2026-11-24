// 일반 서버 모듈 — 서버 액션 아님(보안-6). 클라이언트용은 *-actions.ts
import { nfc } from "@/lib/nfc";
import { errorSummary } from "@/lib/log-safe";
import { cookies, headers } from "next/headers";
import { idForEmail } from "@/lib/email-lookup";
import { auditOauthLogin } from "@/lib/oauth-audit";
import { parseSocialLinks } from "@/lib/social-links";
import { getAdminClient } from "@/lib/supabase";
import { clientKey, rateLimitDb } from "@/lib/rate-limit";
import { signSession, verifySession } from "@/lib/session";
import { isReservedUsername } from "@/lib/reserved-usernames";
import { sanitizeImage, SANITIZE_ERROR } from "@/lib/image-sanitize";

const COOKIE_NAME = "orbit42_session";

const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

// Sets the signed session cookie. The value is HMAC-signed (see lib/session)
// so it cannot be forged client-side.
async function setSessionCookie(username: string) {
  const { passwordVersion } = await import("@/lib/session-version");
  cookies().set(COOKIE_NAME, await signSession({ username, pv: await passwordVersion(username) }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function login(username: string, password: string) {
  const limit = await rateLimitDb(clientKey("login", username), 8, 5 * 60_000);
  if (!limit.ok) {
    return { error: `너무 많은 시도예요. ${limit.retryAfter}초 후 다시 시도해주세요.` };
  }
  const db = getAdminClient();
  const { data, error } = await db
    .rpc("verify_user", { p_username: username, p_password: password });

  if (error || !data) {
    return { error: "아이디 또는 비밀번호가 올바르지 않습니다." };
  }

  await setSessionCookie(username);
  return { success: true, username };
}

export async function signup(
  username: string,
  password: string,
  email: string,
  displayName?: string,
  referrerRef?: string,
) {
  const limit = await rateLimitDb(clientKey("signup"), 5, 60 * 60_000);
  if (!limit.ok) {
    return { error: `너무 많은 시도예요. ${limit.retryAfter}초 후 다시 시도해주세요.` };
  }
  if (!username || !password || !email) {
    return { error: "아이디, 비밀번호, 이메일을 모두 입력해주세요." };
  }
  if (username.length < 2 || !/^[a-z0-9_-]+$/.test(username)) {
    return { error: "아이디는 2자 이상, 영문 소문자/숫자/하이픈만 가능합니다." };
  }
  // 앱 예시 화면에 찍힌 아이디는 쓸 수 없다 — 이미 사용 중인 아이디와 같은 안내
  if (isReservedUsername(username)) {
    return { error: "이미 사용 중인 아이디입니다." };
  }
  if (password.length < 6) {
    return { error: "비밀번호는 6자 이상이어야 합니다." };
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { error: "이메일 형식이 올바르지 않아요." };
  }

  const db = getAdminClient();

  // Check if username exists
  const { data: existing } = await db
    .from("users")
    .select("id")
    .eq("username", username)
    .single();
  if (existing) {
    return { error: "이미 사용 중인 아이디입니다." };
  }

  // Check if email already used
  const { data: byEmail } = await db
    .from("users")
    .select("id")
    .eq("id", await idForEmail(normalizedEmail))
    .maybeSingle();
  if (byEmail) {
    return { error: "이미 사용 중인 이메일입니다." };
  }

  // Create user with hashed password
  const { error } = await db.rpc("create_user", {
    p_username: username,
    p_password: password,
    p_display_name: nfc(displayName) || username,
  });

  if (error) {
    return { error: "회원가입에 실패했습니다." };
  }

  // Attach email + default native calendar + send verification.
  const { data: freshUser } = await db
    .from("users")
    .select("id")
    .eq("username", username)
    .single();
  if (freshUser) {
    await db
      .from("users")
      .update({ email: normalizedEmail, email_verified: false })
      .eq("id", freshUser.id);
    await db.from("calendars").insert({
      user_id: freshUser.id,
      name: "내 캘린더",
      purpose: "personal",
      color: "#6366f1",
      visibility: "private",
      source: "native",
      is_default: true,
    });
    // Fire-and-forget verification email.
    const { startEmailVerification } = await import("@/lib/account");
    await startEmailVerification(freshUser.id as string, normalizedEmail);

    // Optional referral first (sets invited_by + mutual follow + notify)
    // so the welcome email can address the inviter by name.
    const { applyReferralIfPresent, seedNewUser } = await import(
      "@/lib/invite"
    );
    const inviter = await applyReferralIfPresent(
      freshUser.id as string,
      referrerRef,
    );
    await seedNewUser(freshUser.id as string, inviter);
  }

  // Auto login
  await setSessionCookie(username);
  return { success: true, username };
}

/**
 * Shared "verified email from an OAuth provider" flow: find an existing user
 * by email or create a fresh one with a generated username and a random
 * password. Used by Google (web) and Apple (iOS) sign-in.
 */
async function oauthLoginOrSignup(profile: {
  provider: "google" | "apple";
  email: string;
  displayName: string | null;
  referrerRef?: string | null;
  appleSub?: string | null;
}): Promise<{ username: string; created: boolean } | { error: string }> {
  const normalized = profile.email.trim().toLowerCase();
  if (!normalized) return { error: "이메일을 가져올 수 없어요." };

  const db = getAdminClient();

  // 1. Existing user with this email? — simple sign-in, no code needed.
  const { data: existing } = await db
    .from("users")
    .select("id, username, email_verified, apple_sub")
    .eq("id", await idForEmail(normalized))
    .maybeSingle();

  if (existing?.username) {
    // The provider has already verified this email, so promote the flag if
    // it is still false (covers users created before verification shipped).
    // Also link the Apple subject on first Apple sign-in to an existing
    // account, so later logins match even if Apple stops sharing the email.
    const patch: Record<string, unknown> = {};
    if (!existing.email_verified) patch.email_verified = true;
    if (profile.appleSub && !existing.apple_sub) {
      patch.apple_sub = profile.appleSub;
    }
    if (Object.keys(patch).length > 0) {
      await db.from("users").update(patch).eq("id", existing.id);
    }
    await setSessionCookie(existing.username as string);
    await auditOauthLogin({ provider: profile.provider, matchedBy: "email", userId: existing.id as string, email: normalized });
    return { username: existing.username as string, created: false };
  }

  // 2. Fresh signup — open. Referral code is optional.
  const base = normalized
    .split("@")[0]
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 20) || "user";
  let username = isReservedUsername(base) ? `${base}${Math.floor(Math.random() * 9000 + 1000)}` : base;
  for (let i = 0; i < 8; i++) {
    const { data: taken } = await db
      .from("users")
      .select("id")
      .eq("username", username)
      .maybeSingle();
    if (!taken && !isReservedUsername(username)) break;
    username = `${base}${Math.floor(Math.random() * 9000 + 1000)}`;
  }

  const randomPassword = `g_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const { error: createErr } = await db.rpc("create_user", {
    p_username: username,
    p_password: randomPassword,
    p_display_name: nfc(profile.displayName) || username, // Google·Apple 이름은 NFD 로 올 수 있다
  });
  if (createErr) {
    console.error("oauth signup create_user", errorSummary(createErr));
    return { error: "회원가입에 실패했어요." };
  }

  // Attach email + default native calendar.
  const { data: fresh } = await db
    .from("users")
    .select("id")
    .eq("username", username)
    .single();
  if (fresh) {
    await db
      .from("users")
      .update({
        email: normalized,
        email_verified: true,
        ...(profile.appleSub ? { apple_sub: profile.appleSub } : {}),
      })
      .eq("id", fresh.id);
    await db.from("calendars").insert({
      user_id: fresh.id,
      name: "내 캘린더",
      purpose: "personal",
      color: "#6366f1",
      visibility: "private",
      source: "native",
      is_default: true,
    });

    const { applyReferralIfPresent, seedNewUser } = await import(
      "@/lib/invite"
    );
    const inviter = await applyReferralIfPresent(
      fresh.id as string,
      profile.referrerRef ?? null,
    );
    await seedNewUser(fresh.id as string, inviter);
  }

  await setSessionCookie(username);
  return { username, created: true };
}

export async function loginOrSignupWithGoogle(
  email: string,
  displayName: string | null,
  referrerRef: string | null = null,
): Promise<{ username: string; created: boolean } | { error: string }> {
  return oauthLoginOrSignup({ provider: "google", email, displayName, referrerRef });
}

/**
 * Sign in or sign up with a verified Apple identity. Matches by the stable
 * Apple subject first (works even when the email was a private relay and has
 * since disappeared from the token), then falls back to the email flow.
 */
export async function loginOrSignupWithApple(
  appleSub: string,
  email: string | null,
  displayName: string | null,
  referrerRef: string | null = null,
): Promise<{ username: string; created: boolean } | { error: string }> {
  const db = getAdminClient();
  const { data: bySub } = await db
    .from("users")
    .select("id, username")
    .eq("apple_sub", appleSub)
    .maybeSingle();
  if (bySub?.username) {
    await setSessionCookie(bySub.username as string);
    await auditOauthLogin({ provider: "apple", matchedBy: "apple_sub", userId: bySub.id as string, email });
    return { username: bySub.username as string, created: false };
  }

  if (!email) {
    // Apple이 이메일을 안 내려주는 재인증 상태 (계정 미연결) — 사용자가
    // 스스로 풀 수 있도록 계정 연결 경로를 안내한다.
    return {
      error:
        "Apple에서 이메일을 받지 못했어요. 이메일이나 Google로 로그인한 뒤 설정 > 계정에서 Apple 계정을 연결하면 다음부터 Apple로 로그인할 수 있어요.",
    };
  }
  return oauthLoginOrSignup({
    provider: "apple",
    email,
    displayName,
    referrerRef,
    appleSub,
  });
}

export async function logout() {
  cookies().delete(COOKIE_NAME);
  return { success: true };
}

export async function getSession() {
  const fromCookie = await verifySession(cookies().get(COOKIE_NAME)?.value);
  // 쿠키 자리에 목적 토큰(연동 토큰 등)을 넣어도 웹 세션이 되지 않게.
  if (fromCookie && !fromCookie.purpose) {
    const { isSessionCurrent } = await import("@/lib/session-version");
    if (await isSessionCurrent(fromCookie)) return fromCookie;
  }
  // 모바일 /api/v1: 쿠키 대신 같은 서명 포맷의 Bearer 토큰(lib/api-auth 발급)을
  // 허용한다. 이 폴백 덕에 requireUserId() 기반 도메인 함수를 그대로 재사용한다.
  const auth = headers().get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const session = await verifySession(auth.slice(7).trim());
    // 개인 액세스 토큰: 부를 수 있는 경로는 미들웨어가 이미 허용 목록으로 막았다
    // (서버 액션 등 다른 경로는 403). 여기서는 폐기 여부만 본다.
    if (session?.purpose === "personal_access") {
      if (!session.pat) return null;
      const { isPersonalAccessTokenActive } = await import("@/lib/pat");
      if (!(await isPersonalAccessTokenActive(session.pat, session.username))) return null;
      return { username: session.username };
    }
    // 단일 목적 토큰(OAuth state 등)은 세션으로 인정하지 않는다.
    if (session?.purpose) return null;
    if (session) {
      const { isSessionCurrent } = await import("@/lib/session-version");
      if (!(await isSessionCurrent(session))) return null;
    }
    return session;
  }
  return null;
}

export async function isAuthenticated() {
  return (await getSession()) !== null;
}

export async function getProfile(username: string) {
  const db = getAdminClient();
  const { data } = await db
    .from("users")
    .select(
      "username, display_name, birth_date, bio, avatar_url, social_links, custom_links, education, experience, interests, email, email_verified, created_at, share_image_url, link_theme, is_private",
    )
    .eq("username", username)
    .single();
  return data;
}

export async function uploadAvatar(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "로그인이 필요합니다." };

  const file = formData.get("avatar") as File | null;
  if (!file || file.size === 0) return { error: "사진을 선택해주세요." };
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
    return { error: "JPG, PNG, WEBP, GIF 이미지만 가능합니다." };
  }
  if (file.size > 3 * 1024 * 1024) return { error: "3MB 이하 사진만 가능해요." };

  const db = getAdminClient();
  const { data: user } = await db
    .from("users")
    .select("id, avatar_url")
    .eq("username", session.username)
    .single();
  if (!user) return { error: "사용자를 찾을 수 없습니다." };

  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().slice(0, 5);
  const key = `${user.id}/${Date.now()}.${ext}`;
  // ⑪ 저장 전 다시 인코딩 — 위치(GPS) 등 메타데이터를 지우고 방향은 픽셀에 반영
  const buf = await sanitizeImage(Buffer.from(await file.arrayBuffer()), file.type);
  if (!buf) return { error: SANITIZE_ERROR };

  const { error: upErr } = await db.storage
    .from("avatars")
    .upload(key, buf, { contentType: file.type, upsert: false });
  if (upErr) return { error: "업로드에 실패했습니다." };

  const { data: pub } = db.storage.from("avatars").getPublicUrl(key);
  if (!pub?.publicUrl) return { error: "업로드 URL을 가져오지 못했습니다." };

  const { error: saveErr } = await db
    .from("users")
    .update({ avatar_url: pub.publicUrl, updated_at: new Date().toISOString() })
    .eq("id", user.id);
  if (saveErr) {
    // 주소를 못 바꿨으면 새로 올린 파일을 치우고 옛 사진은 그대로 둔다
    await db.storage.from("avatars").remove([key]);
    return { error: "저장에 실패했습니다." };
  }
  // 옛 사진 파일 정리(⑨) — 주소를 바꾼 뒤, 내 폴더 안 것만
  const old = (user.avatar_url as string | null) ?? null;
  if (old && old !== pub.publicUrl) {
    const { removeOwnFile } = await import("@/lib/storage-cleanup");
    await removeOwnFile("avatars", old, `${user.id}/`);
  }
  return { success: true, url: pub.publicUrl };
}

export async function clearAvatar() {
  const session = await getSession();
  if (!session) return { error: "로그인이 필요합니다." };
  const db = getAdminClient();
  const { data: user } = await db.from("users").select("id, avatar_url").eq("username", session.username).maybeSingle();
  const { error } = await db
    .from("users")
    .update({ avatar_url: null, updated_at: new Date().toISOString() })
    .eq("username", session.username);
  if (error) return { error: "저장에 실패했습니다." };
  // 지운 사진 파일도 저장소에서(⑨) — 주소를 비운 뒤, 내 폴더 안 것만
  if (user?.avatar_url) {
    const { removeOwnFile } = await import("@/lib/storage-cleanup");
    await removeOwnFile("avatars", user.avatar_url as string, `${user.id}/`);
  }
  return { success: true };
}

export type SocialLinks = {
  instagram?: string;
  x?: string;
  youtube?: string;
  facebook?: string;
  linkedin?: string;
};

export type Education = {
  school: string;
  degree?: string;
  field?: string;
  startYear?: string;
  endYear?: string;
};

export type Experience = {
  company: string;
  role?: string;
  description?: string;
  startYear?: string;
  endYear?: string;
  current?: boolean;
};

export async function updateProfile(
  username: string,
  displayName: string,
  birthDate?: string | null,
  socialLinks?: SocialLinks,
  extra?: {
    bio?: string | null;
    education?: Education[];
    experience?: Experience[];
    interests?: string[];
  },
) {
  const session = await getSession();
  if (!session || session.username !== username) {
    return { error: "권한이 없습니다." };
  }

  const db = getAdminClient();
  const updateData: Record<string, unknown> = {
    display_name: nfc(displayName),
    updated_at: new Date().toISOString(),
  };
  if (birthDate !== undefined) {
    updateData.birth_date = birthDate || null;
  }
  if (socialLinks !== undefined) {
    const parsed = parseSocialLinks(socialLinks);
    if ("error" in parsed) return { error: parsed.error };
    updateData.social_links = parsed.links;
  }
  if (extra) {
    if (extra.bio !== undefined) updateData.bio = extra.bio || null;
    if (extra.education !== undefined) updateData.education = extra.education;
    if (extra.experience !== undefined) updateData.experience = extra.experience;
    if (extra.interests !== undefined) updateData.interests = extra.interests;
  }

  const { error } = await db
    .from("users")
    .update(updateData)
    .eq("username", username);

  if (error) return { error: "프로필 업데이트에 실패했습니다." };
  return { success: true };
}

export async function changePassword(
  username: string,
  currentPassword: string,
  newPassword: string
) {
  const session = await getSession();
  if (!session || session.username !== username) {
    return { error: "권한이 없습니다." };
  }
  if (newPassword.length < 6) {
    return { error: "새 비밀번호는 6자 이상이어야 합니다." };
  }

  const db = getAdminClient();

  // Verify current password
  const { data: valid } = await db.rpc("verify_user", {
    p_username: username,
    p_password: currentPassword,
  });

  if (!valid) {
    return { error: "현재 비밀번호가 올바르지 않습니다." };
  }

  // Update password
  const { error } = await db.rpc("change_password", {
    p_username: username,
    p_new_password: newPassword,
  });

  if (error) return { error: "비밀번호 변경에 실패했습니다." };
  (await import("@/lib/session-version")).forgetPasswordVersion(username);
  // 다른 기기의 옛 세션은 끊기고(지문이 바뀜), 지금 웹에서 바꿨다면 이 브라우저는 새 지문으로 이어간다.
  if (cookies().get(COOKIE_NAME)?.value) await setSessionCookie(username);
  return { success: true };
}
