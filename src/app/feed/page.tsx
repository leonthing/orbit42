import { hiddenFrom } from "@/lib/profile-privacy";
import type { Metadata } from "next";
import { slotTypeLabel } from "@/lib/constants";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession, getProfile } from "@/lib/auth";
import { getAdminClient } from "@/lib/supabase";
import { listFollowing } from "@/lib/follows";
import { getPublicEvents } from "@/lib/public-calendar";
import { getReactionsForMany } from "@/lib/reactions";
import { listFeedPostsByAuthors } from "@/lib/feed-posts";
import { listFeedAppPosts } from "@/lib/posts";
import { isGoogleCalendarConnected } from "@/app/[username]/calendar/actions";
import { ReactionStrip } from "@/components/ReactionStrip";
import { ComposeBox } from "@/components/ComposeBox";
import { DeleteFeedPostButton } from "@/components/DeleteFeedPostButton";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { VerifyEmailBanner } from "@/app/[username]/settings/AccountDangerZone";
import { CommentSection } from "@/components/CommentSection";
import { Markdown } from "@/components/Markdown";

export const metadata: Metadata = { title: "피드" };
export const dynamic = "force-dynamic";

type Author = { username: string; display_name: string | null; avatar_url: string | null };

type FeedItem =
  | {
      kind: "event";
      id: string;
      timestamp: string;
      author: Author;
      title: string;
      end_at: string;
      all_day: boolean;
      calendar_color: string;
    }
  | {
      kind: "post";
      id: string;
      timestamp: string;
      author: Author;
      title: string;
      slug: string;
      excerpt: string | null;
      cover_image: string | null;
    }
  | {
      kind: "slot";
      id: string;
      timestamp: string;
      author: Author;
      title: string;
      slug: string;
      duration_min: number;
      price_cents: number;
      slot_type: string;
      pricing_model: "fixed" | "auction";
      reserve_price_cents: number | null;
      auction_ends_at: string | null;
      current_high_bid_cents: number | null;
      bid_count: number;
    }
  | {
      // 앱 글·사진(1.10.0, origin 'app') — 공개 스위치가 켜졌을 때만(11/27 뒤 묶음 ②)
      kind: "app_post";
      id: string;
      timestamp: string;
      author: Author;
      title: string;
      body: string;
      slug: string;
      cover_url: string | null;
      photo_count: number;
    }
  | {
      kind: "feed_post";
      id: string;
      timestamp: string;
      author: Author;
      body: string;
      image_urls: string[];
      location_label: string | null;
      attached_event_id: string | null;
    };

export default async function FeedPage() {
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent("/feed")}`);

  const [followingAll, viewerProfile, googleConnected] = await Promise.all([
    listFollowing(session.username),
    getProfile(session.username),
    isGoogleCalendarConnected().catch(() => false),
  ]);

  // 비공개로 바꾼 사람의 글·예약 링크·공개 일정은 팔로워 피드에도 내보내지 않는다(/api/v1/timeline 과 같게, lib/profile-privacy)
  const following = followingAll.filter((u) => !hiddenFrom(u, session.username));

  const db = getAdminClient();
  const { data: viewerRow } = await db
    .from("users")
    .select("id")
    .eq("username", session.username)
    .single();
  const viewerId = viewerRow?.id as string | undefined;

  const authorMap = new Map<string, Author>();
  for (const u of following) {
    authorMap.set(u.id, {
      username: u.username,
      display_name: u.display_name,
      avatar_url: u.avatar_url,
    });
  }

  // Include my own posts in my feed (like every other social feed).
  if (viewerId) {
    authorMap.set(viewerId, {
      username: session.username,
      display_name: (viewerProfile?.display_name as string | null) ?? null,
      avatar_url: (viewerProfile?.avatar_url as string | null) ?? null,
    });
  }

  const authorIds = Array.from(authorMap.keys());

  // Time windows
  const now = new Date();
  const eventsHorizon = new Date(now.getTime() + 14 * 24 * 60 * 60_000);
  const recentSince = new Date(now.getTime() - 14 * 24 * 60 * 60_000);

  const [postsRes, slotsRes, feedPostsRes, eventLists, appPosts] = await Promise.all([
    db
      .from("blog_posts")
      .select("id, slug, title, excerpt, cover_image, published_at, user_id")
      .eq("origin", "web") // 앱 글·사진(1.10.0 시험)은 웹 블로그 경로에 내보내지 않는다
      .eq("published", true)
      .in("user_id", authorIds)
      .gte("published_at", recentSince.toISOString())
      .order("published_at", { ascending: false })
      .limit(40),
    db
      .from("time_slots")
      .select(
        "id, slug, title, duration_min, price_cents, slot_type, created_at, host_id, pricing_model, reserve_price_cents, auction_ends_at, current_high_bid_cents, image_urls",
      )
      .eq("active", true)
      .eq("show_on_feed", true)
      .in("host_id", authorIds)
      .gte("created_at", recentSince.toISOString())
      .order("created_at", { ascending: false })
      .limit(40),
    listFeedPostsByAuthors(authorIds, 60),
    Promise.all(
      following
        .slice(0, 26)
        .map(async (u) => {
          try {
            const evs = await getPublicEvents(
              u.username,
              now,
              eventsHorizon,
              undefined,
              true, // forPublicFeed — only public-visibility calendars
            );
            return evs.map((e) => ({
              ...e,
              author: {
                username: u.username,
                display_name: u.display_name,
                avatar_url: u.avatar_url,
              },
            }));
          } catch {
            return [];
          }
        }),
    ),
    viewerId ? listFeedAppPosts(viewerId, authorIds, recentSince, 40) : Promise.resolve([]),
  ]);

  const items: FeedItem[] = [];

  for (const p of postsRes.data ?? []) {
    const author = authorMap.get(p.user_id as string);
    if (!author || !p.published_at) continue;
    items.push({
      kind: "post",
      id: p.id as string,
      timestamp: p.published_at as string,
      author,
      title: (p.title as string) || "(제목 없음)",
      slug: p.slug as string,
      excerpt: (p.excerpt as string | null) ?? null,
      cover_image: (p.cover_image as string | null) ?? null,
    });
  }
  const slotRows = slotsRes.data ?? [];
  const auctionSlotIds = slotRows
    .filter((s) => s.pricing_model === "auction")
    .map((s) => s.id as string);
  const bidCountsBySlot = new Map<string, number>();
  if (auctionSlotIds.length > 0) {
    const { data: bidRows } = await db
      .from("bids")
      .select("slot_id")
      .in("slot_id", auctionSlotIds);
    for (const row of (bidRows ?? []) as { slot_id: string }[]) {
      bidCountsBySlot.set(
        row.slot_id,
        (bidCountsBySlot.get(row.slot_id) ?? 0) + 1,
      );
    }
  }
  for (const s of slotRows) {
    const author = authorMap.get(s.host_id as string);
    if (!author) continue;
    items.push({
      kind: "slot",
      id: s.id as string,
      timestamp: s.created_at as string,
      author,
      title: s.title as string,
      slug: s.slug as string,
      duration_min: s.duration_min as number,
      price_cents: s.price_cents as number,
      slot_type: s.slot_type as string,
      pricing_model: (s.pricing_model as "fixed" | "auction") ?? "fixed",
      reserve_price_cents: (s.reserve_price_cents as number | null) ?? null,
      auction_ends_at: (s.auction_ends_at as string | null) ?? null,
      current_high_bid_cents:
        (s.current_high_bid_cents as number | null) ?? null,
      bid_count: bidCountsBySlot.get(s.id as string) ?? 0,
    });
  }
  const authorByName = new Map(Array.from(authorMap.values()).map((a) => [a.username, a]));
  for (const ap of appPosts) {
    const author = authorByName.get(ap.author.username);
    if (!author || !ap.publishedAt) continue;
    items.push({
      kind: "app_post",
      id: ap.id,
      timestamp: ap.publishedAt,
      author,
      title: ap.title,
      body: ap.body,
      slug: ap.slug,
      cover_url: ap.photos[0]?.url ?? null,
      photo_count: ap.photoCount,
    });
  }
  for (const fp of feedPostsRes) {
    const author = authorMap.get(fp.user_id);
    if (!author) continue;
    items.push({
      kind: "feed_post",
      id: fp.id,
      timestamp: fp.created_at,
      author,
      body: fp.body,
      image_urls: fp.image_urls ?? [],
      location_label: fp.location_label,
      attached_event_id: fp.attached_event_id,
    });
  }
  for (const list of eventLists) {
    for (const e of list) {
      items.push({
        kind: "event",
        id: e.id,
        timestamp: e.start_at,
        author: e.author,
        title: e.title,
        end_at: e.end_at,
        all_day: e.all_day,
        calendar_color: e.calendar_color,
      });
    }
  }

  // Sort: upcoming events first by start time, then everything else by recency.
  items.sort((a, b) => {
    const ta = new Date(a.timestamp).getTime();
    const tb = new Date(b.timestamp).getTime();
    const nowMs = now.getTime();
    const aFuture = a.kind === "event" && ta >= nowMs;
    const bFuture = b.kind === "event" && tb >= nowMs;
    if (aFuture && !bFuture) return -1;
    if (!aFuture && bFuture) return 1;
    if (aFuture && bFuture) return ta - tb;
    return tb - ta;
  });

  // Bulk fetch reactions
  const eventIds = items.filter((i) => i.kind === "event").map((i) => i.id);
  const slotIds = items.filter((i) => i.kind === "slot").map((i) => i.id);
  const postIds = items.filter((i) => i.kind === "post").map((i) => i.id);
  const feedPostIds = items.filter((i) => i.kind === "feed_post").map((i) => i.id);
  const [eventReactions, slotReactions, postReactions, feedPostReactions] =
    await Promise.all([
      getReactionsForMany("event", eventIds),
      getReactionsForMany("slot", slotIds),
      getReactionsForMany("post", postIds),
      getReactionsForMany("feed_post", feedPostIds),
    ]);

  const dayGroups = groupByDay(items, now);

  return (
    <>
      <FeedHeader />

      {viewerProfile && !viewerProfile.email_verified && (
        <div className="mb-6">
          <VerifyEmailBanner
            email={(viewerProfile.email as string | null) ?? null}
          />
        </div>
      )}


      {viewerProfile && (
        <div className="mb-6">
          <ComposeBox
            viewerUsername={viewerProfile.username}
            viewerName={viewerProfile.display_name || viewerProfile.username}
            viewerAvatarUrl={(viewerProfile.avatar_url as string | null) ?? null}
            googleConnected={googleConnected}
          />
        </div>
      )}

      {following.length === 0 ? (
        <EmptyState
          title="아직 궤도가 비어있어요"
          body="관심 있는 사람을 팔로우(Orbit)하면 그들의 일정과 글이 여기에 흘러들어옵니다."
          cta={{ href: "/explore", label: "사람 찾아보기" }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="조용한 하루네요"
          body="팔로우하는 분들이 아직 최근 2주 안에 올린 소식이 없어요. 탐색에서 더 많은 궤도를 찾아볼까요?"
          cta={{ href: "/explore", label: "더 찾아보기" }}
        />
      ) : (
        <DailyCalendar
          days={dayGroups}
          viewerUsername={session.username}
          viewerUserId={viewerId ?? null}
          reactions={{
            event: eventReactions,
            slot: slotReactions,
            post: postReactions,
            feed_post: feedPostReactions,
          }}
        />
      )}

      <section className="mt-10 rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-charcoal-200">
            궤도 ({following.length})
          </h3>
          <Link href="/explore" className="text-xs text-navy-400 hover:text-navy-300">
            더 찾기 →
          </Link>
        </div>
        {following.length === 0 ? (
          <p className="mt-3 text-xs text-charcoal-500">
            아직 팔로우한 사람이 없어요. <Link href="/explore" className="text-navy-400 hover:underline">탐색</Link>에서 찾아보세요.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {following.map((u) => (
              <Link
                key={u.id}
                href={`/${u.username}`}
                className="rounded-full border border-charcoal-800/60 bg-charcoal-800/30 px-3 py-1 text-xs text-charcoal-300 hover:border-charcoal-600 hover:text-charcoal-100"
              >
                {u.display_name || u.username}
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function FeedHeader() {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-bold text-charcoal-100">피드</h1>
    </header>
  );
}

type DayGroup = {
  key: string;
  date: Date;
  dayOffset: number; // 0 = today, 1 = tomorrow, -1 = yesterday
  items: FeedItem[];
};

function DailyCalendar({
  days,
  reactions,
  viewerUsername,
  viewerUserId,
}: {
  days: DayGroup[];
  reactions: {
    event: Map<string, import("@/lib/reactions-types").ReactionSummary[]>;
    slot: Map<string, import("@/lib/reactions-types").ReactionSummary[]>;
    post: Map<string, import("@/lib/reactions-types").ReactionSummary[]>;
    feed_post: Map<string, import("@/lib/reactions-types").ReactionSummary[]>;
  };
  viewerUsername: string;
  viewerUserId: string | null;
}) {
  return (
    <div className="space-y-6">
      {days.map((day) => (
        <DayCard key={day.key} day={day}>
          {day.items.map((item) => (
            <DayEntry
              key={`${item.kind}-${item.id}`}
              item={item}
              viewerUsername={viewerUsername}
              viewerUserId={viewerUserId}
              reactions={
                item.kind === "event"
                  ? reactions.event.get(item.id) ?? []
                  : item.kind === "slot"
                    ? reactions.slot.get(item.id) ?? []
                    : item.kind === "post"
                      ? reactions.post.get(item.id) ?? []
                      : reactions.feed_post.get(item.id) ?? []
              }
            />
          ))}
        </DayCard>
      ))}
    </div>
  );
}

function DayCard({
  day,
  children,
}: {
  day: DayGroup;
  children: React.ReactNode;
}) {
  const monthDay = day.date.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
  });
  const weekday = day.date.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", weekday: "long" });
  const isToday = day.dayOffset === 0;
  const isPast = day.dayOffset < 0;
  const relative =
    day.dayOffset === 0
      ? "오늘"
      : day.dayOffset === 1
        ? "내일"
        : day.dayOffset === -1
          ? "어제"
          : day.dayOffset > 0
            ? `+${day.dayOffset}일`
            : `${day.dayOffset}일`;

  return (
    <article
      className={`overflow-hidden rounded-xl border bg-charcoal-900/30 ${
        isToday
          ? "border-navy-400/50 shadow-[0_0_0_1px_rgb(245_158_11_/_0.2)]"
          : "border-charcoal-800/60"
      }`}
    >
      <header
        className={`flex items-baseline justify-between border-b px-5 py-3 ${
          isToday
            ? "border-navy-400/30 bg-navy-400/5"
            : "border-charcoal-800/50"
        }`}
      >
        <div className="flex items-baseline gap-3">
          <span
            className={`text-lg font-bold ${
              isPast ? "text-charcoal-400" : "text-charcoal-100"
            }`}
          >
            {monthDay}
          </span>
          <span className="text-xs text-charcoal-500">{weekday}</span>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-2xs font-bold uppercase tracking-wider ${
            isToday
              ? "bg-navy-500 text-white"
              : isPast
                ? "bg-charcoal-800/40 text-charcoal-500 ring-1 ring-charcoal-300 dark:ring-0"
                : "bg-navy-400/15 text-navy-700 ring-1 ring-navy-400/40 dark:text-navy-200 dark:ring-navy-400/30"
          }`}
        >
          {relative}
        </span>
      </header>
      <div className="px-3 py-3 md:px-4">
        <ul className="space-y-2.5">{children}</ul>
      </div>
    </article>
  );
}

function DayEntry({
  item,
  reactions,
  viewerUsername,
  viewerUserId,
}: {
  item: FeedItem;
  reactions: import("@/lib/reactions-types").ReactionSummary[];
  viewerUsername: string;
  viewerUserId: string | null;
}) {
  return (
    <li>
      <EntryBody
        item={item}
        reactions={reactions}
        viewerUsername={viewerUsername}
        viewerUserId={viewerUserId}
      />
    </li>
  );
}

function EntryBody({
  item,
  reactions,
  viewerUsername,
  viewerUserId,
}: {
  item: FeedItem;
  reactions: import("@/lib/reactions-types").ReactionSummary[];
  viewerUsername: string;
  viewerUserId: string | null;
}) {
  const isMine = item.author.username === viewerUsername;
  const author = item.author;
  const timeStr = formatTimeShort(item.timestamp);
  return (
    <div className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-3 md:p-4">
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <Link
          href={`/${author.username}`}
          className="shrink-0"
          title={`${author.display_name || author.username} (@${author.username})`}
        >
          <Avatar
            url={author.avatar_url}
            name={author.display_name || author.username}
            size={24}
          />
        </Link>
        <Link
          href={`/${author.username}`}
          className="min-w-0 truncate font-semibold text-charcoal-200 hover:text-charcoal-100"
        >
          {author.display_name || author.username}
        </Link>
        <span className="hidden min-w-0 truncate text-charcoal-600 sm:inline">
          @{author.username}
        </span>
        <span className="shrink-0 font-medium tabular-nums text-charcoal-500">
          · {timeStr}
        </span>
        <div className="shrink-0">
          <KindBadge kind={item.kind} />
        </div>
        {isMine && item.kind === "feed_post" && (
          <div className="ml-auto shrink-0">
            <DeleteFeedPostButton id={item.id} />
          </div>
        )}
      </div>

      {item.kind === "event" && (
        <div className="mt-3 flex items-start gap-3">
          <span
            className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: item.calendar_color }}
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-charcoal-100">{item.title}</p>
            <p className="mt-0.5 text-xs text-charcoal-500">
              {formatEventTime(item.timestamp, item.end_at, item.all_day)}
            </p>
          </div>
        </div>
      )}

      {item.kind === "post" && (
        <Link href={`/${author.username}/blog/${item.slug}`} className="mt-3 block">
          {item.cover_image && (
            <div className="relative mb-2 aspect-video overflow-hidden rounded-xl border border-charcoal-800/60 bg-charcoal-800/30">
              <Image
                src={item.cover_image}
                alt=""
                fill
                sizes="(max-width: 768px) 100vw, 50vw"
                className="object-cover"
                unoptimized
              />
            </div>
          )}
          <p className="text-base font-semibold text-charcoal-100 hover:text-navy-300">
            {item.title}
          </p>
          {item.excerpt && (
            <p className="mt-1 line-clamp-2 text-sm text-charcoal-400">{item.excerpt}</p>
          )}
        </Link>
      )}

      {item.kind === "slot" && <FeedSlotCard item={item} username={author.username} />}

      {item.kind === "app_post" && (
        <Link href={`/${author.username}/blog/${encodeURIComponent(item.slug)}`} className="mt-3 block" data-testid="feedAppPost">
          {item.cover_url && (
            <div className="relative mb-2 aspect-video overflow-hidden rounded-xl border border-charcoal-800/60 bg-charcoal-800/30">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.cover_url} alt="" className="h-full w-full object-cover" loading="lazy" />
              {item.photo_count > 1 && (
                <span className="absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-2xs font-semibold text-white">
                  사진 {item.photo_count}장
                </span>
              )}
            </div>
          )}
          {item.title && <p className="text-base font-semibold text-charcoal-100 hover:text-navy-300">{item.title}</p>}
          {item.body && <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-charcoal-300">{item.body}</p>}
        </Link>
      )}

      {item.kind === "feed_post" && (
        <div className="mt-3 space-y-3">
          {item.attached_event_id && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-emerald-800 ring-1 ring-emerald-500/40 dark:text-emerald-200 dark:ring-0">
              일정 공유
            </div>
          )}
          {item.body && (
            <Markdown
              body={item.body}
              className="break-words text-sm leading-relaxed text-charcoal-100"
            />
          )}
          {item.image_urls.length > 0 && (
            <div
              className={`grid gap-2 ${
                item.image_urls.length === 1
                  ? "grid-cols-1"
                  : item.image_urls.length === 2
                    ? "grid-cols-2"
                    : "grid-cols-2"
              }`}
            >
              {item.image_urls.map((src, i) => (
                <div
                  key={i}
                  className="relative aspect-video overflow-hidden rounded-xl border border-charcoal-800/60 bg-charcoal-800/30"
                >
                  <Image
                    src={src}
                    alt=""
                    fill
                    sizes="(max-width: 768px) 100vw, 50vw"
                    className="object-cover"
                    unoptimized
                  />
                </div>
              ))}
            </div>
          )}
          {item.location_label && (
            <p className="text-xs text-charcoal-500">
              <span className="mr-1 text-2xs font-semibold uppercase tracking-wider">
                위치
              </span>
              {item.location_label}
            </p>
          )}
        </div>
      )}

      {item.kind !== "app_post" && <div className="mt-3">
        <ReactionStrip
          target_type={item.kind === "feed_post" ? "feed_post" : item.kind}
          target_id={item.id}
          initial={reactions}
          loggedIn
          size="sm"
        />
      </div>}

      {item.kind === "feed_post" && (
        <CommentSection
          targetType="feed_post"
          targetId={item.id}
          loggedIn
          viewerId={viewerUserId}
        />
      )}
    </div>
  );
}

function formatTimeShort(iso: string) {
  return new Date(iso).toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function KindBadge({ kind }: { kind: FeedItem["kind"] }) {
  const map: Record<FeedItem["kind"], { label: string; color: string }> = {
    event: {
      label: "일정",
      color:
        "bg-emerald-500/15 text-emerald-800 ring-1 ring-emerald-500/40 dark:text-emerald-200 dark:ring-emerald-500/30",
    },
    feed_post: {
      label: "글",
      color:
        "bg-charcoal-800/15 text-charcoal-200 ring-1 ring-charcoal-300 dark:bg-charcoal-800/60 dark:text-charcoal-100 dark:ring-charcoal-700",
    },
    app_post: {
      label: "글·사진",
      color:
        "bg-navy-400/15 text-navy-700 ring-1 ring-navy-400/40 dark:text-navy-200 dark:ring-navy-400/30",
    },
    post: {
      label: "긴 글",
      color:
        "bg-navy-400/15 text-navy-700 ring-1 ring-navy-400/40 dark:text-navy-200 dark:ring-navy-400/30",
    },
    slot: {
      label: "예약 링크",
      color:
        "bg-navy-400/15 text-navy-700 ring-1 ring-navy-400/40 dark:text-navy-200 dark:ring-navy-400/30",
    },
  };
  const m = map[kind];
  return (
    <span className={`rounded-full px-2 py-0.5 text-2xs font-semibold ${m.color}`}>
      {m.label}
    </span>
  );
}

function formatEventTime(start: string, end: string, allDay: boolean) {
  const s = new Date(start);
  if (allDay) {
    return s.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul",
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "short",
    });
  }
  const e = new Date(end);
  return `${s.toLocaleString("ko-KR", { timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  })} – ${e.toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

function dayKeyOf(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function groupByDay(items: FeedItem[], now: Date): DayGroup[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayKey = dayKeyOf(startOfToday);

  const map = new Map<string, DayGroup>();
  for (const item of items) {
    const ts = new Date(item.timestamp);
    const dayStart = new Date(ts);
    dayStart.setHours(0, 0, 0, 0);
    const key = dayKeyOf(dayStart);
    if (!map.has(key)) {
      const offset = Math.round(
        (dayStart.getTime() - startOfToday.getTime()) / (24 * 60 * 60_000),
      );
      map.set(key, { key, date: dayStart, dayOffset: offset, items: [] });
    }
    map.get(key)!.items.push(item);
  }

  // Sort each day's items chronologically within the day.
  for (const g of Array.from(map.values())) {
    g.items.sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    );
  }

  // Order days: today first, then future ascending, then past descending.
  return Array.from(map.values()).sort((a, b) => {
    if (a.key === todayKey) return -1;
    if (b.key === todayKey) return 1;
    const af = a.dayOffset > 0;
    const bf = b.dayOffset > 0;
    if (af && !bf) return -1;
    if (!af && bf) return 1;
    if (af && bf) return a.dayOffset - b.dayOffset;
    return b.dayOffset - a.dayOffset;
  });
}

function FeedSlotCard({
  item,
  username,
}: {
  item: Extract<FeedItem, { kind: "slot" }>;
  username: string;
}) {
  const isAuction = item.pricing_model === "auction";
  const auctionEnded =
    isAuction &&
    !!item.auction_ends_at &&
    new Date(item.auction_ends_at).getTime() <= Date.now();
  if (!isAuction) {
    return (
      <Link
        href={`/${username}/s/${item.slug}`}
        className="mt-3 block rounded-lg border border-navy-400/30 bg-navy-400/5 p-3 hover:border-navy-400/60"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold text-charcoal-100">
            {item.title}
          </p>
          <span className="shrink-0 rounded-lg bg-navy-400/15 px-2 py-0.5 text-xs font-bold text-navy-600 dark:text-navy-300">
            {item.price_cents === 0
              ? "무료"
              : `₩${(item.price_cents / 100).toLocaleString("ko-KR")}`}
          </span>
        </div>
        <p className="mt-1 text-xs text-charcoal-500">
          {item.duration_min}분 · {slotTypeLabel(item.slot_type)}
        </p>
      </Link>
    );
  }
  const topBid = item.current_high_bid_cents ?? item.reserve_price_cents ?? 0;
  const priceLabel = `₩${(topBid / 100).toLocaleString("ko-KR")}`;
  const remaining = item.auction_ends_at
    ? relativeTimeToLabel(item.auction_ends_at)
    : null;
  return (
    <Link
      href={`/${username}/s/${item.slug}`}
      className="mt-3 block rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 hover:border-amber-500/70"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-amber-500/20 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-amber-800 ring-1 ring-amber-500/40 dark:text-amber-200 dark:ring-0">
            {auctionEnded ? "경매 종료" : "경매중"}
          </span>
          <p className="truncate text-sm font-semibold text-charcoal-100">
            {item.title}
          </p>
        </div>
        <span className="shrink-0 rounded-lg bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-200">
          {priceLabel}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-charcoal-500">
        <span>
          {item.duration_min}분 · {slotTypeLabel(item.slot_type)}
        </span>
        <span className="text-charcoal-400">
          <span className="font-semibold text-charcoal-200">입찰 {item.bid_count}</span>
          {item.bid_count > 0 && (
            <span className="ml-1 text-charcoal-500">
              {item.current_high_bid_cents ? "· 현재가" : ""}
            </span>
          )}
        </span>
        {remaining && (
          <span
            className={`rounded-full px-2 py-0.5 text-2xs font-semibold ${
              auctionEnded
                ? "bg-charcoal-700/40 text-charcoal-500"
                : "bg-amber-500/20 text-amber-800 dark:text-amber-200"
            }`}
          >
            {remaining}
          </span>
        )}
      </div>
    </Link>
  );
}

function relativeTimeToLabel(iso: string): string {
  const now = Date.now();
  const target = new Date(iso).getTime();
  const diff = target - now;
  if (diff <= 0) return "종료";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}분 남음`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}시간 남음`;
  const days = Math.floor(hours / 24);
  return `${days}일 남음`;
}

