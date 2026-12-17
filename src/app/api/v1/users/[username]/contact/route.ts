import { apiSession } from "@/lib/api-auth";
import { visibleContactFor } from "@/lib/contact-info-server";

export const dynamic = "force-dynamic";

/**
 * 남의 프로필 연락 아이콘(12/17) — 공개를 켠 웹사이트·전화·이메일만. 주소는 내보내지 않는다.
 * 비공개·양방향 차단·허용 목록 밖·없는 계정은 모두 {} (있는지 드러나지 않게). 토큰 없이도 되고,
 * 토큰이 있으면 그 사람 기준으로 차단을 본다. 토큰이 있는데 틀리면 401. 판정은 visibleContactFor 한 곳.
 */
export async function GET(request: Request, { params }: { params: { username: string } }) {
  const headers = { "Cache-Control": "private, no-store" };
  const hasToken = (request.headers.get("authorization") ?? "").toLowerCase().startsWith("bearer ");
  const session = hasToken ? await apiSession(request) : null;
  if (hasToken && !session) return Response.json({ error: "다시 로그인해 주세요." }, { status: 401, headers });
  const found = await visibleContactFor(params.username, session?.username ?? null);
  const c = found?.contact ?? {};
  const body: { website?: string; phone?: string; email?: string } = {};
  if (c.website) body.website = c.website;
  if (c.phone) body.phone = c.phone;
  if (c.email) body.email = c.email;
  return Response.json(body, { headers });
}
