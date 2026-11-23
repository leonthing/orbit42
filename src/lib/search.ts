// 일반 서버 모듈 — 서버 액션 아님(보안-6). 클라이언트용은 *-actions.ts
import { nfc } from "@/lib/nfc";
import { getAdminClient } from "@/lib/supabase";
import { likeContains, pgrstQuote } from "@/lib/like";

export type SearchResult = {
  users: {
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    bio: string | null;
    interests: string[];
  }[];
  slots: {
    id: string;
    slug: string;
    title: string;
    host: { username: string; display_name: string | null; avatar_url: string | null };
    price_cents: number;
    pricing_model: "fixed" | "auction";
    reserve_price_cents: number | null;
    duration_min: number;
  }[];
};

/**
 * 비공개 프로필(is_private)은 사람 결과와 그 사람의 예약 링크 결과에서 뺀다 — iOS 설정 문구
 * '검색과 프로필 조회, 다른 사람의 오르빗에서 숨겨져요'와 같은 약속(11/21). 본인(viewer)은 예외.
 */
export async function searchAll(q: string, viewer?: string | null): Promise<SearchResult> {
  const query = nfc(q).trim(); // NFD 검색어(붙여 넣기)도 NFC 로 저장된 글을 찾게
  if (query.length < 1) return { users: [], slots: [] };
  const db = getAdminClient();

  // 아이디의 '.'·'_' 를 글자 그대로 찾는다(PO 11/15): LIKE 와일드카드는 이스케이프, `.or(...)` 안의 값은 큰따옴표로 감싸
  // ',' '.' '(' ')' 가 PostgREST 문법으로 읽히지 않게 한다(필터 끼워 넣기 방지는 그대로).
  const pattern = likeContains(query);
  const quoted = pgrstQuote(pattern);

  const [usersRes, slotsRes] = await Promise.all([
    db
      .from("users")
      .select("username, display_name, avatar_url, bio, interests, is_private")
      .or(`username.ilike.${quoted},display_name.ilike.${quoted}`)
      .limit(20),
    db
      .from("time_slots")
      .select(
        "id, slug, title, host_id, price_cents, pricing_model, reserve_price_cents, duration_min, active",
      )
      .ilike("title", pattern)
      .eq("active", true)
      .limit(20),
  ]);

  const visible = (u: { username: unknown; is_private?: unknown }) => !u.is_private || u.username === viewer;
  const users = (usersRes.data ?? []).filter(visible).map((u) => ({
    username: u.username as string,
    display_name: (u.display_name as string | null) ?? null,
    avatar_url: (u.avatar_url as string | null) ?? null,
    bio: (u.bio as string | null) ?? null,
    interests: (u.interests as string[] | null) ?? [],
  }));

  // Resolve slot hosts.
  const hostIds = Array.from(
    new Set((slotsRes.data ?? []).map((s) => s.host_id as string)),
  );
  const hostMap = new Map<
    string,
    { username: string; display_name: string | null; avatar_url: string | null }
  >();
  if (hostIds.length > 0) {
    const { data: hosts } = await db
      .from("users")
      .select("id, username, display_name, avatar_url, is_private")
      .in("id", hostIds);
    for (const h of (hosts ?? []).filter(visible)) {
      hostMap.set(h.id as string, {
        username: h.username as string,
        display_name: (h.display_name as string | null) ?? null,
        avatar_url: (h.avatar_url as string | null) ?? null,
      });
    }
  }

  const slots = (slotsRes.data ?? [])
    .map((s) => {
      const host = hostMap.get(s.host_id as string);
      if (!host) return null;
      return {
        id: s.id as string,
        slug: s.slug as string,
        title: s.title as string,
        host,
        price_cents: (s.price_cents as number) ?? 0,
        pricing_model: s.pricing_model as "fixed" | "auction",
        reserve_price_cents:
          (s.reserve_price_cents as number | null) ?? null,
        duration_min: (s.duration_min as number) ?? 30,
      };
    })
    .filter(Boolean) as SearchResult["slots"];

  return { users, slots };
}
