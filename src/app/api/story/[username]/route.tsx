import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import QRCode from "qrcode";
import { getProfile } from "@/lib/auth";
import { storyTemplate } from "@/lib/story-templates";
import { SITE } from "@/lib/constants";
import { storyFonts } from "@/lib/og-font";
import { getAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

/**
 * 인스타 스토리용 프로필 이미지 (1080×1920 PNG) — '프로필 공유' 카드와 같은 모양(12/17 Leo).
 *   /api/story/{username}?t=indigo|sunset|forest|paper|midnight
 * 공개 링크 페이지에 이미 보이는 정보(사진·이름·아이디·소개)와 프로필 주소 QR 만. 비공개 계정은 만들지 않는다.
 * 인스타 화면이 위 ~220px·아래 ~340px 를 가리므로 내용은 그 사이에 둔다.
 */
export async function GET(request: NextRequest, { params }: { params: { username: string } }) {
  const profile = await getProfile(params.username);
  if (!profile) return new Response("Not found", { status: 404 });
  const { data: priv } = await getAdminClient().from("users").select("is_private").eq("username", params.username).single();
  if ((priv as { is_private: boolean | null } | null)?.is_private) return new Response("Not found", { status: 404 });

  const t = storyTemplate(request.nextUrl.searchParams.get("t"));
  const light = t.key === "paper";
  const name = (profile.display_name as string | null) || profile.username;
  const bio = ((profile.bio as string | null) ?? "").replace(/\s+/g, " ").trim();
  const url = `${SITE.url}/${profile.username}`;
  const shortUrl = `orbit42.org/${profile.username}`;
  const qr = await QRCode.toDataURL(url, { margin: 0, width: 560, errorCorrectionLevel: "M", color: { dark: "#16161C", light: "#FFFFFF" } });
  const fonts = await storyFonts(name + profile.username + bio + shortUrl + "@orbit42….");
  const nameSize = name.length > 16 ? 54 : name.length > 10 ? 68 : 84;
  const ring = light ? "rgba(24,24,27,0.12)" : "rgba(255,255,255,0.55)";
  const chip = light ? "rgba(24,24,27,0.07)" : "rgba(255,255,255,0.14)";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center",
        background: `linear-gradient(160deg, ${t.from} 0%, ${t.to} 100%)`, fontFamily: "KR", color: t.text, padding: "250px 90px 360px" }}>
        {profile.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.avatar_url as string} width={240} height={240} alt="" style={{ borderRadius: 120, objectFit: "cover", border: `6px solid ${ring}` }} />
        ) : (
          <div style={{ width: 240, height: 240, borderRadius: 120, display: "flex", alignItems: "center", justifyContent: "center",
            background: chip, border: `6px solid ${ring}`, fontSize: 106, fontWeight: 900 }}>
            {name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div style={{ display: "block", fontSize: nameSize, fontWeight: 900, marginTop: 34, textAlign: "center", lineHeight: 1.22, maxWidth: 900, lineClamp: 2, wordBreak: "keep-all" }}>{name}</div>
        <div style={{ fontSize: 38, color: t.sub, marginTop: 8 }}>{`@${profile.username}`}</div>
        {bio && (
          <div style={{ display: "block", fontSize: 36, fontWeight: 700, color: t.sub, marginTop: 20, textAlign: "center", lineHeight: 1.4, maxWidth: 860, lineClamp: 2 }}>{bio}</div>
        )}
        <div style={{ display: "flex", flex: 1, minHeight: 48 }} />
        <div style={{ display: "flex", padding: 40, borderRadius: 52, background: "#FFFFFF", boxShadow: "0 16px 40px rgba(0,0,0,0.18)" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} width={460} height={460} alt="" />
        </div>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, padding: "14px 38px", borderRadius: 999, background: chip, marginTop: 40 }}>{shortUrl}</div>
        <div style={{ display: "flex", alignItems: "center", marginTop: 26, gap: 14 }}>
          <div style={{ display: "flex", width: 40, height: 40, borderRadius: 20, border: `6px solid ${t.text}`, alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 12, height: 12, borderRadius: 6, background: t.text }} />
          </div>
          <div style={{ fontSize: 38, fontWeight: 900, letterSpacing: 1 }}>orbit42</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1920, fonts, headers: { "Cache-Control": "public, max-age=300" } },
  );
}
