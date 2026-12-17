import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import QRCode from "qrcode";
import { getProfile, getSession } from "@/lib/auth";
import { contactOpenFor } from "@/lib/contact-access";
import { storyTemplate } from "@/lib/story-templates";
import { SITE } from "@/lib/constants";
import { storyFonts } from "@/lib/og-font";
import { getAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

/**
 * 프로필 공유 카드 (1080×1350 PNG) — 공유 시트의 미리보기이자 '이미지 저장' 결과물. 본인만 받는다.
 *   /api/share-card/{username}        QR 없는 카드
 *   /api/share-card/{username}?qr=1   가운데 QR(연락 정보+QR 이 열린 계정만)
 * 담는 것: 사진·이름·아이디·한 줄 소개·프로필 주소. 연락 정보 표는 읽지 않는다.
 */
export async function GET(request: NextRequest, { params }: { params: { username: string } }) {
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
  const session = await getSession();
  if (!session || session.username !== params.username) return new Response("Not found", { status: 404, headers });
  const profile = await getProfile(params.username);
  if (!profile) return new Response("Not found", { status: 404, headers });
  const withQr = request.nextUrl.searchParams.get("qr") === "1";
  if (withQr) {
    const { data } = await getAdminClient().from("users").select("id").eq("username", params.username).maybeSingle();
    if (!contactOpenFor(data?.id as string | undefined)) return new Response("Not found", { status: 404, headers });
  }

  const t = storyTemplate("indigo");
  const name = (profile.display_name as string | null) || profile.username;
  const bio = ((profile.bio as string | null) ?? "").replace(/\s+/g, " ").trim();
  const url = `${SITE.url}/${profile.username}`;
  const shortUrl = `orbit42.org/${profile.username}`;
  const qr = withQr
    ? await QRCode.toDataURL(url, { margin: 0, width: 520, errorCorrectionLevel: "M", color: { dark: "#16161C", light: "#FFFFFF" } })
    : null;
  const fonts = await storyFonts(name + profile.username + bio + shortUrl + "@orbit42….");
  const nameSize = name.length > 18 ? 52 : name.length > 10 ? 64 : 80;
  const av = withQr ? 190 : 340;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center",
          background: `linear-gradient(160deg, ${t.from} 0%, ${t.to} 100%)`,
          fontFamily: "KR", color: "#FFFFFF", padding: withQr ? "76px 90px 60px" : "150px 90px 60px",
        }}
      >
        {profile.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.avatar_url as string} width={av} height={av} alt=""
            style={{ borderRadius: av / 2, objectFit: "cover", border: "6px solid rgba(255,255,255,0.55)" }} />
        ) : (
          <div style={{ width: av, height: av, borderRadius: av / 2, display: "flex", alignItems: "center", justifyContent: "center",
            background: "rgba(255,255,255,0.18)", border: "6px solid rgba(255,255,255,0.35)", fontSize: av * 0.44, fontWeight: 900 }}>
            {name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div style={{ display: "block", fontSize: withQr ? Math.min(nameSize, 58) : nameSize, fontWeight: 900, marginTop: withQr ? 24 : 52,
          textAlign: "center", lineHeight: 1.22, maxWidth: 900, lineClamp: 2, wordBreak: "keep-all" }}>
          {name}
        </div>
        <div style={{ fontSize: withQr ? 32 : 40, color: "rgba(255,255,255,0.72)", marginTop: 8 }}>{`@${profile.username}`}</div>
        {bio && (
          <div style={{ display: "block", fontSize: withQr ? 31 : 40, fontWeight: 700, color: "rgba(255,255,255,0.86)", marginTop: withQr ? 14 : 34,
            textAlign: "center", lineHeight: 1.4, maxWidth: 860, lineClamp: withQr ? 1 : 2 }}>
            {bio}
          </div>
        )}
        {qr && (
          <div style={{ display: "flex", marginTop: 34, padding: 40, borderRadius: 48, background: "#FFFFFF" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} width={470} height={470} alt="" />
          </div>
        )}
        <div style={{ display: "flex", flex: 1 }} />
        <div style={{ display: "flex", fontSize: 32, fontWeight: 700, padding: "14px 36px", borderRadius: 999, background: "rgba(255,255,255,0.14)" }}>
          {shortUrl}
        </div>
        <div style={{ display: "flex", alignItems: "center", marginTop: 28, gap: 14 }}>
          <div style={{ display: "flex", width: 40, height: 40, borderRadius: 20, border: "6px solid #FFFFFF", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 12, height: 12, borderRadius: 6, background: "#FFFFFF" }} />
          </div>
          <div style={{ fontSize: 38, fontWeight: 900, letterSpacing: 1 }}>orbit42</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1350, fonts, headers },
  );
}
