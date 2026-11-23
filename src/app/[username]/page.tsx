import { hiddenFrom, PRIVATE_PROFILE_METADATA } from "@/lib/profile-privacy";
import { LineIcon } from "@/components/LineIcon";
import { PrivateProfileScreen } from "@/components/PrivateProfileScreen";
import { safeSocialLinks } from "@/lib/social-links";
import { contactIcons, evenRowStyle } from "@/components/SocialIcon";
import { socialIconFor } from "@/components/SocialIcon";
import { PhotoPostGrid, toGridPost } from "@/components/posts/PhotoPostGrid";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/PendingButton";
import { notFound } from "next/navigation";
import { FunnelBeacon } from "@/components/FunnelBeacon";
import { getProfile, getSession } from "@/lib/auth";
import type { SocialLinks, Education, Experience } from "@/lib/auth";
import { getFollowStats, isFollowing } from "@/lib/follows";
import { listPublicSlotsByUsername } from "@/lib/slots";
import { listVisibleCalendars } from "@/lib/calendars";
import { getReactionsForMany } from "@/lib/reactions";
import { SlotPanelProvider } from "@/components/SlotPanel";
import { AllSlotsGrid } from "@/components/AllSlotsGrid";
import { getValueStats } from "@/lib/value-stats";
import { getHostRating } from "@/lib/reviews";
import { ProfileAvatar } from "./ProfileAvatar";
import { FollowButton } from "./FollowButton";
import { MessageButton, type DmButtonState } from "./MessageButton";
import { v190Open } from "@/lib/dm-flags";
import { TimeRequestButton } from "./TimeRequestButton";
import { BlockMenu } from "./BlockMenu";
import { isBlocked } from "@/lib/blocks";
import { listFeedPostsByAuthors } from "@/lib/feed-posts";
import { getAdminClient } from "@/lib/supabase";
import { DeleteFeedPostButton } from "@/components/DeleteFeedPostButton";
import { ReactionStrip } from "@/components/ReactionStrip";
import { CommentSection } from "@/components/CommentSection";
import { Markdown } from "@/components/Markdown";
import { ComingUpCard } from "./ComingUpCard";
import { InsightsCard } from "./InsightsCard";
import { ProfileCalendarCards } from "./ProfileCalendarCards";
import { PublicLinkProfile } from "./PublicLinkProfile";
import { ProfileShareSheet } from "./ProfileShareSheet";
import { visibleContactFor } from "@/lib/contact-info-server";
import { contactOpenFor } from "@/lib/contact-access";
import { displayCustomLinks } from "@/lib/custom-links";
import { ProfileTabs } from "./ProfileTabs";
import { ShareMenu } from "@/components/ShareMenu";
import { JsonLd } from "@/components/JsonLd";
import { SITE } from "@/lib/constants";
import {
  fetchTimeBlocks,
  getWorkHours,
  summarizeBlocks,
  weekStartMonday,
} from "@/lib/insights";
import type { PublicEvent } from "@/lib/public-calendar";
import Image from "next/image";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: { username: string };
}): Promise<Metadata> {
  const profile = await getProfile(params.username);
  if (!profile) return { title: "찾을 수 없음" };
  // 비공개: 남·손님에게는 이름·소개 없는 메타 + noindex (lib/profile-privacy)
  if (hiddenFrom(profile, (await getSession())?.username)) return PRIVATE_PROFILE_METADATA;
  const name = profile.display_name || profile.username;
  const title = name;
  const description = profile.bio || `${name}'s orbit on Orbit42`;
  const profileUrl = `${SITE.url}/${profile.username}`;
  return {
    title,
    description,
    alternates: { canonical: profileUrl },
    openGraph: {
      title,
      description,
      type: "profile",
      siteName: "Orbit42",
      locale: "ko_KR",
      url: profileUrl,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function PublicProfile({
  params,
  searchParams,
}: {
  params: { username: string };
  searchParams?: { view?: string };
}) {
  const profile = await getProfile(params.username);
  if (!profile) notFound();
  {
    // 비공개: 남·손님에게는 '비공개 프로필이에요'만(이름·사진·소개·링크 0). 본인의 '손님으로 보기' 미리보기도 같은 화면.
    const s = await getSession();
    if (hiddenFrom(profile, s?.username) || (profile.is_private && searchParams?.view === "guest")) {
      return <PrivateProfileScreen />;
    }
  }

  const [session, stats, viewerFollowing, slots, value, viewerBlocked] =
    await Promise.all([
      getSession(),
      getSession().then((s) => getFollowStats(params.username, { viewer: s?.username ?? null })),
      isFollowing(params.username),
      listPublicSlotsByUsername(params.username),
      getValueStats(params.username),
      isBlocked(params.username).catch(() => false),
    ]);
  const slotReactions = await getReactionsForMany(
    "slot",
    slots.map((s) => s.id),
  );

  const db = getAdminClient();
  const { data: userRow } = await db
    .from("users")
    .select("id")
    .eq("username", params.username)
    .single();
  const authorId = (userRow?.id as string | undefined) ?? null;
  const [myFeedPosts, hostRating] = authorId
    ? await Promise.all([
        listFeedPostsByAuthors([authorId], 20),
        getHostRating(authorId),
      ])
    : [[], null];
  const feedPostReactions = await getReactionsForMany(
    "feed_post",
    myFeedPosts.map((p) => p.id),
  );

  const isOwner = session?.username === params.username;
  // '내 공개 페이지 보기'(iOS) — 주인이 손님 화면을 그대로 본다. 로그인 안 한 손님 기준(공개 글만), 방문 집계 안 함.
  const guestPreview = isOwner && searchParams?.view === "guest";
  const asVisitor = !isOwner || guestPreview;
  // 글·사진 칸(1.10.0) — 시험 기간에는 허용 목록 계정으로 로그인한 방문자에게만, 공개 스위치 뒤엔 누구나
  let photoPosts: Awaited<ReturnType<typeof import("@/lib/posts").listPostsForWeb>> = [];
  // 블로그 카드: 옛 마크다운 글(origin 'web') 공개 글이 있을 때 (전엔 feed_posts 개수로 판단해 안 보였다)
  let hasWebPosts = false;
  // 1.10.0 통합: 글·사진을 볼 수 있는 방문자에게는 '블로그' 대신 '글·사진' 이름 하나로
  let postsUnified = false;
  let viewerUid: string | null = null;
  if (session) viewerUid = ((await db.from("users").select("id").eq("username", session.username).maybeSingle()).data?.id as string | undefined) ?? null;
  {
    const { postsVisibleTo, postsOpenFor } = await import("@/lib/posts-access");
    postsUnified = guestPreview ? postsVisibleTo(null) : isOwner ? postsOpenFor(viewerUid) : postsVisibleTo(viewerUid);
  }
  // 주인 '포스트' 탭의 앱 글·사진(11/27 뒤 묶음 ①) — 공개 스위치(POSTS_PUBLIC)가 켜졌을 때만. 주인이라 나만 보기·임시 저장도 보인다
  let ownAppPosts: Awaited<ReturnType<typeof import("@/lib/posts").listPostsForWeb>> = [];
  if (isOwner && !guestPreview && authorId && viewerUid === authorId) {
    const { postsPublic } = await import("@/lib/posts-access");
    if (postsPublic()) ownAppPosts = await (await import("@/lib/posts")).listPostsForWeb(viewerUid, authorId, 12);
  }
  if (asVisitor && authorId) {
    const { listPostsForWeb } = await import("@/lib/posts");
    const viewerId = guestPreview ? null : viewerUid;
    const [pp, wp] = await Promise.all([
      listPostsForWeb(viewerId, authorId, 7), // 고정 글 1 + 칸 6
      db.from("blog_posts").select("id", { count: "exact", head: true }).eq("user_id", authorId).eq("origin", "web").eq("published", true),
    ]);
    photoPosts = pp;
    hasWebPosts = (wp.count ?? 0) > 0;
  }
  // 1:1 대화 버튼 상태(1.9.0) — 시행일 전·본인·차단이면 null
  let dmState: DmButtonState = null;
  if (!isOwner && authorId && (v190Open() || !!session)) {
    if (!session) dmState = "request";
    else {
      const { dmButtonState, userIdOf } = await import("@/lib/dm");
      dmState = await dmButtonState(await userIdOf(session.username), authorId);
    }
  }
  // 링크트리형 화면에서 "캘린더 보기" 카드를 띄울지 — 방문자에게 보이는 캘린더가 있는지
  const hasPublicCalendar = asVisitor
    ? (await listVisibleCalendars(params.username)).length > 0
    : false;

  const now = new Date();
  const upcomingEnd = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
  // For the owner, fetch one block range that covers both surfaces
  // (ComingUp = now..+7d, InsightsCard = this Monday..+7d). One Google
  // API burst instead of two.
  const { upcomingEvents, weekInsights } = isOwner
    ? await (async () => {
        if (!authorId) {
          return { upcomingEvents: [] as PublicEvent[], weekInsights: null };
        }
        const weekStart = weekStartMonday(now);
        const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60_000);
        const rangeStart = weekStart < now ? weekStart : now;
        const rangeEnd = weekEnd > upcomingEnd ? weekEnd : upcomingEnd;
        const [blocks, hours] = await Promise.all([
          fetchTimeBlocks(authorId, rangeStart, rangeEnd).catch(() => []),
          getWorkHours(authorId).catch(() => ({})),
        ]);
        const insights = summarizeBlocks(blocks, weekStart, weekEnd, hours);
        const upcoming: PublicEvent[] = blocks
          .filter((b) => {
            const end = b.end.getTime();
            return end > now.getTime() && b.start.getTime() < upcomingEnd.getTime();
          })
          .sort((a, b) => a.start.getTime() - b.start.getTime())
          .map((b) => ({
            id: b.id,
            title: b.title,
            start_at: b.start.toISOString(),
            end_at: b.end.toISOString(),
            all_day: b.all_day,
            calendar_color: b.calendar_color,
            calendar_label: b.calendar_name,
            tentative: false,
          }));
        return { upcomingEvents: upcoming, weekInsights: insights };
      })()
    : { upcomingEvents: [] as PublicEvent[], weekInsights: null };

  // 그릴 때도 http(s) 만(보안-7)
  const socialLinks = safeSocialLinks(profile.social_links) as SocialLinks;
  const education = ((profile.education || []) as Education[]).sort((a, b) => {
    const yearA = parseInt(a.startYear || "0") || 0;
    const yearB = parseInt(b.startYear || "0") || 0;
    return yearB - yearA;
  });
  const experience = ((profile.experience || []) as Experience[]).sort((a, b) => {
    // Current roles first, then by startYear desc.
    if (a.current && !b.current) return -1;
    if (!a.current && b.current) return 1;
    const yearA = parseInt(a.startYear || "0") || 0;
    const yearB = parseInt(b.startYear || "0") || 0;
    return yearB - yearA;
  });
  const interests = (profile.interests || []) as string[];
  const totalSlotWindows = slots.length;

  const sameAs = Object.values(socialLinks).filter(
    (v): v is string => typeof v === "string" && !!v,
  );
  const profileUrl = `${SITE.url}/${profile.username}`;
  const personSchema = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: profile.display_name || profile.username,
    alternateName: profile.username,
    url: profileUrl,
    description: profile.bio || undefined,
    image: profile.avatar_url || undefined,
    sameAs: sameAs.length > 0 ? sameAs : undefined,
  };
  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "홈", item: SITE.url },
      {
        "@type": "ListItem",
        position: 2,
        name: profile.display_name || profile.username,
        item: profileUrl,
      },
    ],
  };

  // 방문자에게는 SNS 바이오에 걸어두기 좋은 링크트리형 화면을 보여준다.
  // (소유자는 아래의 대시보드 화면을 그대로 쓴다)
  // 주인 화면 소셜 줄 끝의 연락 아이콘 — 손님에게 보이는 것과 같은 판정(공개 켠 칸만)
  const ownContactIcons = asVisitor ? [] : contactIcons((await visibleContactFor(params.username, params.username))?.contact);
  const ownEven = evenRowStyle(Object.values(socialLinks).filter(Boolean).length + ownContactIcons.length, 44, 0);
  if (asVisitor) {
    // 연락 정보: 공개를 켠 칸만, 차단 관계면 없음. '손님으로 보기'는 로그인 안 한 손님 기준.
    const contact = (await visibleContactFor(params.username, guestPreview ? null : (session?.username ?? null)))?.contact ?? null;
    return (
      <>
        <JsonLd data={[personSchema, breadcrumbSchema]} />
        {guestPreview ? (
          <div className="mb-3 flex items-center justify-between rounded-xl bg-navy-500/10 px-4 py-2 text-sm text-navy-600 dark:text-navy-300" data-testid="guestPreviewHint">
            손님에게 이렇게 보여요
            <Link href={`/${params.username}`} className="min-h-9 py-2 font-semibold">
              돌아가기
            </Link>
          </div>
        ) : (
          /* 방문 흐름 ① 링크(프로필) 페이지 열람 — 본인 제외, 횟수만 (개선-32) */
          <FunnelBeacon step="profile_view" hostUsername={params.username} />
        )}
        <PublicLinkProfile
          username={params.username}
          displayName={profile.display_name || profile.username}
          avatarUrl={(profile.avatar_url as string | null) ?? null}
          bio={(profile.bio as string | null) ?? null}
          interests={interests}
          socialLinks={socialLinks}
          slots={slots.map((s) => ({
            slug: s.slug,
            title: s.title,
            description: s.description,
            duration_min: s.duration_min,
            price_cents: s.price_cents,
            pricing_model: s.pricing_model,
            current_high_bid_cents: s.current_high_bid_cents ?? null,
            reserve_price_cents: s.reserve_price_cents ?? null,
          }))}
          hasPublicCalendar={hasPublicCalendar}
          // 글·사진 칸이 보이면 '모두 보기'가 같은 곳(/blog)으로 가므로 따로 카드를 두지 않는다
          hasPosts={hasWebPosts && photoPosts.length === 0}
          postsLabel={postsUnified ? "글·사진" : "블로그"}
          photoPosts={photoPosts.map(toGridPost)}
          loggedIn={guestPreview ? false : !!session}
          viewerFollowing={guestPreview ? false : viewerFollowing}
          rating={hostRating}
          totalBookings={value?.total_bookings ?? 0}
          themeKey={(profile.link_theme as string | null) ?? null}
          canvas={guestPreview}
          contact={contact}
          customLinks={displayCustomLinks((profile as { custom_links?: unknown }).custom_links)}
        />
      </>
    );
  }

  // PC(xl=1280 이상) 주인 프로필은 2단(11/21 묶음 바): 왼쪽 핵심(이름·소개·탭·카드) · 오른쪽 보조(내 캘린더·이번 주·다가오는 일정).
  // 순서는 휴대폰과 같게 두고 새 기능은 없다. 오른쪽 세 장은 xl 에서만 오른쪽으로(1024 에선 왼쪽이 370px 로 좁아 1단), 그 아래 폭에선 '홈' 탭 안 그대로.
  const sideCards = (narrow: boolean) => (
    <>
      <ProfileCalendarCards username={params.username} isOwner narrow={narrow} />
      {weekInsights && <InsightsCard username={params.username} insights={weekInsights} />}
      {upcomingEvents.length > 0 && (
        <ComingUpCard username={params.username} events={upcomingEvents} nowIso={now.toISOString()} />
      )}
    </>
  );
  return (
    <div className={isOwner ? "xl:grid xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start xl:gap-6" : ""}>
    <div className="min-w-0 space-y-6">
      {isOwner && profile.is_private && (
        <p className="rounded-lg border border-charcoal-800/60 bg-charcoal-900/40 px-4 py-2.5 text-sm text-charcoal-300" data-testid="privateOwnerNote">
          지금 비공개라 다른 사람에게는 안 보여요. 직접 공유한 예약 링크는 계속 동작해요.
        </p>
      )}
      <JsonLd data={[personSchema, breadcrumbSchema]} />
      {/* 휴대폰(주인): iOS 처럼 머리 카드 안에 이름·소개·태그·팔로잉/팔로워 */}
      <div className="space-y-6 max-md:space-y-3 max-md:rounded-2xl max-md:bg-[rgb(var(--bg-surface))] max-md:p-4">
      {/* Identity block: avatar + name/handle/stats, actions on their own row */}
      <header className="space-y-4">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <ProfileAvatar
            url={(profile.avatar_url as string | null) ?? null}
            name={profile.display_name || profile.username}
            size={64}
            editable={isOwner}
          />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold leading-tight text-charcoal-100 sm:text-2xl md:text-[28px]">
              {profile.display_name || profile.username}
            </h1>
            <p className="truncate text-sm text-charcoal-500">
              @{profile.username}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-charcoal-400">
              <Link
                href={`/${params.username}/followers`}
                className="hover:text-charcoal-200"
              >
                <strong className="text-charcoal-100">{stats.followers}</strong>{" "}
                <span className="text-charcoal-500">팔로워</span>
              </Link>
              <Link
                href={`/${params.username}/following`}
                className="hover:text-charcoal-200"
              >
                <strong className="text-charcoal-100">{stats.following}</strong>{" "}
                <span className="text-charcoal-500">팔로잉</span>
              </Link>
              {totalSlotWindows > 0 && (
                <span>
                  <strong className="text-navy-600 dark:text-navy-300">{totalSlotWindows}</strong>{" "}
                  <span className="text-charcoal-500">예약가능</span>
                </span>
              )}
              {hostRating && (
                <span>
                  <span className="text-amber-400">★</span>{" "}
                  <strong className="text-charcoal-100">
                    {hostRating.average.toFixed(1)}
                  </strong>{" "}
                  <span className="text-charcoal-500">
                    후기 {hostRating.count}
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className={`flex flex-wrap items-center gap-2 ${isOwner ? "max-md:hidden" : ""}`}>
          {!isOwner && (
            <>
              <FollowButton
                targetUsername={params.username}
                initiallyFollowing={viewerFollowing}
                loggedIn={!!session}
              />
              {dmState && (
                <MessageButton
                  targetUsername={params.username}
                  loggedIn={!!session}
                  state={dmState}
                />
              )}
              <TimeRequestButton
                targetUsername={params.username}
                loggedIn={!!session}
              />
            </>
          )}
          {isOwner && (
            <Link href={`/${params.username}/edit`} className={`${buttonClasses({ variant: "secondary" })} max-md:hidden`} data-testid="profileEditPc">
              프로필 편집
            </Link>
          )}
          {isOwner ? (
            <ProfileShareSheet
              url={profileUrl}
              title={`${profile.display_name || profile.username} (@${profile.username}) | Orbit42`}
              text={profile.bio || `${profile.display_name || profile.username}님의 시간을 Orbit42에서 예약해보세요`}
              username={profile.username}
              isPrivate={!!profile.is_private}
              qrOpen={contactOpenFor(authorId)}
            />
          ) : (
            <ShareMenu
              url={profileUrl}
              title={`${profile.display_name || profile.username} (@${profile.username}) | Orbit42`}
              text={profile.bio || `${profile.display_name || profile.username}님의 시간을 Orbit42에서 예약해보세요`}
              compact
            />
          )}
          {!isOwner && session && (
            <BlockMenu
              targetUsername={params.username}
              initiallyBlocked={viewerBlocked}
            />
          )}
        </div>
      </header>

      {(profile.bio ||
        interests.length > 0 ||
        Object.values(socialLinks).some(Boolean) ||
        ownContactIcons.length > 0) && (
        <section className="space-y-3">
          {profile.bio && (
            <p className="max-w-2xl text-sm leading-relaxed text-charcoal-300">
              {profile.bio}
            </p>
          )}
          {interests.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {interests.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-navy-400/15 px-2.5 py-0.5 text-xs font-medium text-navy-700 ring-1 ring-navy-400/30 dark:text-navy-200 dark:ring-0"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
          {/* iOS 프로필 소셜 줄과 같게: 단색 아이콘, 34px 동그라미(은은한 채움), 누르는 영역 44px(11/21 Leo) */}
          {(Object.values(socialLinks).some(Boolean) || ownContactIcons.length > 0) && (
            <div className={`-ml-[5px] flex flex-wrap items-center ${ownEven.className}`} style={ownEven.style} data-testid="profileSocials">
              {Object.entries(socialLinks)
                .filter(([, v]) => !!v)
                .map(([k, v]) => {
                  const { label, icon } = socialIconFor(k, v as string);
                  return (
                    <a
                      key={k}
                      href={v as string}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={label}
                      title={label}
                      className="group flex h-11 w-11 items-center justify-center"
                    >
                      <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-black/[0.08] text-navy-500 transition-colors group-hover:bg-black/[0.14] dark:bg-white/[0.08] dark:text-navy-300 dark:group-hover:bg-white/[0.14] [&>svg]:h-[18px] [&>svg]:w-[18px]">
                        {icon}
                      </span>
                    </a>
                  );
                })}
              {ownContactIcons.map((c) => (
                <a
                  key={c.key}
                  href={c.href}
                  {...(c.external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
                  aria-label={c.label}
                  title={c.label}
                  data-testid={`contactIcon-${c.key}`}
                  className="group flex h-11 w-11 items-center justify-center"
                >
                  <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-black/[0.08] text-navy-500 transition-colors group-hover:bg-black/[0.14] dark:bg-white/[0.08] dark:text-navy-300 dark:group-hover:bg-white/[0.14] [&>svg]:h-[18px] [&>svg]:w-[18px]">
                    {c.icon}
                  </span>
                </a>
              ))}
            </div>
          )}
        </section>
      )}

      </div>

      {/* 휴대폰(주인) — iOS 1.10.0 프로필 순서: [프로필 편집][프로필 공유] → 내 공개 페이지 보기 → 타임라인 → 글·사진 → 내 캘린더 → 내 예약 링크.
          탐색·서비스 메뉴·로그아웃은 설정 목록으로 옮겼다(PO 11/21). 아래 홈/예약 링크/포스트 탭은 휴대폰에서 숨김. */}
      {isOwner && (
        <div className="space-y-3 md:hidden" data-testid="phoneProfile">
          <div className="grid grid-cols-2 gap-2">
            <Link
              href={`/${params.username}/edit`}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-charcoal-800/50 text-sm font-medium text-charcoal-100"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" />
              </svg>
              프로필 편집
            </Link>
            <ProfileShareSheet
              url={profileUrl}
              title={`${profile.display_name || profile.username} (@${profile.username}) | Orbit42`}
              text={profile.bio || `${profile.display_name || profile.username}님의 시간을 Orbit42에서 예약해보세요`}
              username={profile.username}
              isPrivate={!!profile.is_private}
              qrOpen={contactOpenFor(authorId)}
              wide
            />
          </div>
          {[
            { href: `/${params.username}?view=guest`, icon: "eye", label: "내 공개 페이지 보기", sub: "링크를 받은 사람에게 보이는 화면" },
            { href: `/${params.username}/timeline`, icon: "stack", label: "타임라인", sub: "완료한 일정과 팔로잉의 기록" },
            ...(postsUnified
              ? [{ href: `/${params.username}/blog`, icon: "photo", label: "글·사진", sub: "작업 사진과 소식을 올려요" }]
              : []),
          ].map((r) => (
            <Link key={r.href} href={r.href} className="flex min-h-14 items-center gap-3 rounded-2xl bg-[rgb(var(--bg-surface))] px-4 py-3">
              {/* iOS 프로필 행처럼 SF 심볼 뜻의 선 아이콘(eye·square.stack·photo), accent 색, 26px 칸(11/21 Leo '심플한 아이콘') */}
              <span aria-hidden className="flex w-[26px] shrink-0 justify-center text-navy-500 dark:text-navy-300">
                <ProfileRowIcon name={r.icon} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-charcoal-100">{r.label}</span>
                <span className="block truncate text-xs text-charcoal-500">{r.sub}</span>
              </span>
              <span aria-hidden className="text-charcoal-500">›</span>
            </Link>
          ))}
          {/* '내 캘린더 · 관리' 머리는 ProfileCalendarCards 가 그린다 */}
          <div className="pt-2">
            <ProfileCalendarCards username={params.username} isOwner />
          </div>
          <h2 className="pt-2 text-sm font-semibold text-charcoal-400">내 예약 링크</h2>
          {slots.length === 0 ? (
            <Link href={`/${params.username}/slots`} className="block rounded-2xl bg-[rgb(var(--bg-surface))] px-4 py-6 text-center text-sm text-charcoal-500">
              아직 열어 둔 시간이 없어요 · 예약 링크 만들기
            </Link>
          ) : (
            <ul className="divide-y divide-charcoal-800/40 overflow-hidden rounded-2xl bg-[rgb(var(--bg-surface))]">
              {slots.map((sl) => (
                <li key={sl.slug}>
                  <Link href={`/${params.username}/slots`} className="flex min-h-14 items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-charcoal-100">{sl.title}</span>
                      <span className="block text-xs text-charcoal-500">
                        {sl.duration_min}분 · {sl.price_cents > 0 ? `₩${Math.round(sl.price_cents / 100).toLocaleString("ko-KR")}` : "무료"}
                      </span>
                    </span>
                    <span aria-hidden className="text-charcoal-500">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {isOwner ? (
        <div className="max-md:hidden">
        <ProfileTabs
          tabs={[
            { key: "overview", label: "홈" },
            { key: "slots", label: "예약 링크", count: slots.length },
            { key: "posts", label: "포스트", count: myFeedPosts.length + ownAppPosts.length },
          ]}
          overview={
            <div className="space-y-4">
              {/* 2단(xl)에서 왼쪽이 좁은 폭(W1280 등)은 3열×2줄, 넉넉하면(1400px~) 6열 한 줄 */}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 xl:grid-cols-3 min-[1400px]:grid-cols-6">
                <ActionTile href={`/${params.username}/slots`} label="예약 링크 만들기" highlight />
                <ActionTile href="/feed" label="소식 공유" />
                <ActionTile href={`/${params.username}/calendar`} label="일정 추가" />
                <ActionTile href={`/${params.username}/bookings`} label="예약 관리" />
                <ActionTile href={`/${params.username}/insights`} label="인사이트" />
                <ActionTile href={`/${params.username}/settings`} label="설정" />
              </div>

              {(value.total_bookings > 0 || value.total_revenue_cents > 0) && (
                <div className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-4">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
                      시간 자산
                    </h2>
                    <Link
                      href={`/${params.username}/insights`}
                      className="text-2xs text-navy-400 hover:text-navy-300"
                    >
                      자세히 →
                    </Link>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                    <ValueStat
                      label="거래"
                      value={`${value.total_bookings + (value.highest_bid_cents ? 1 : 0)}건`}
                    />
                    {value.total_revenue_cents > 0 && (
                      <ValueStat
                        label="누적 가치"
                        value={`₩${(value.total_revenue_cents / 100).toLocaleString("ko-KR")}`}
                        accent
                      />
                    )}
                    {value.hourly_rate_cents != null && (
                      <ValueStat
                        label="시간당"
                        value={`₩${(value.hourly_rate_cents / 100).toLocaleString("ko-KR")}`}
                      />
                    )}
                    {value.highest_bid_cents != null && (
                      <ValueStat
                        label="최고 낙찰"
                        value={`₩${(value.highest_bid_cents / 100).toLocaleString("ko-KR")}`}
                      />
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-4 xl:hidden">{sideCards(false)}</div>
            </div>
          }
          slots={
            slots.length > 0 ? (
              <SlotPanelProvider username={params.username}>
                <section className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-lg font-semibold text-charcoal-100">
                      모든 예약 링크
                    </h2>
                    <span className="text-xs text-charcoal-500">
                      {slots.length}개
                    </span>
                  </div>
                  <AllSlotsGrid
                    username={params.username}
                    slots={slots.map((s) => ({
                      id: s.id,
                      slug: s.slug,
                      title: s.title,
                      price_cents: s.price_cents,
                      duration_min: s.duration_min,
                      slot_type: s.slot_type,
                      location_detail: s.location_detail,
                      description: s.description,
                      pricing_model: s.pricing_model,
                      reserve_price_cents: s.reserve_price_cents,
                      current_high_bid_cents: s.current_high_bid_cents,
                      auction_ends_at: s.auction_ends_at,
                    }))}
                    reactionsBySlot={Array.from(slotReactions.entries())}
                    loggedIn={!!session}
                  />
                </section>
              </SlotPanelProvider>
            ) : (
              <p className="rounded-xl border border-dashed border-charcoal-800/60 bg-charcoal-900/20 px-6 py-12 text-center text-sm text-charcoal-500">
                아직 만든 예약 링크가 없어요.{" "}
                <Link
                  href={`/${params.username}/slots`}
                  className="text-navy-400 hover:underline"
                >
                  첫 예약 링크 만들기 →
                </Link>
              </p>
            )
          }
          posts={
            myFeedPosts.length > 0 || ownAppPosts.length > 0 ? (
              <div className="space-y-6">
                {ownAppPosts.length > 0 && (
                  <section className="space-y-3" data-testid="ownAppPosts">
                    <div className="flex items-baseline justify-between">
                      <h2 className="text-lg font-semibold text-charcoal-100">글·사진</h2>
                      <Link href={`/${params.username}/blog`} className="text-xs text-navy-400 hover:underline">
                        모두 보기 →
                      </Link>
                    </div>
                    <PhotoPostGrid username={params.username} posts={ownAppPosts.map(toGridPost)} owner />
                  </section>
                )}
                {myFeedPosts.length > 0 && (
                  <PostsList
                    posts={myFeedPosts}
                    username={params.username}
                    isOwner={isOwner}
                    session={session}
                    feedPostReactions={feedPostReactions}
                  />
                )}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-charcoal-800/60 bg-charcoal-900/20 px-6 py-12 text-center text-sm text-charcoal-500">
                아직 쓴 글이 없어요.{" "}
                <Link href="/feed" className="text-navy-400 hover:underline">
                  피드에서 한 마디 남겨보기 →
                </Link>
              </p>
            )
          }
        />
        </div>
      ) : (
        <>
          {slots.length > 0 && (
            <SlotPanelProvider username={params.username}>
              <section className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-lg font-semibold text-charcoal-100">
                    예약 링크
                  </h2>
                  <span className="text-xs text-charcoal-500">
                    {slots.length}개
                  </span>
                </div>
                <AllSlotsGrid
                  username={params.username}
                  slots={slots.map((s) => ({
                    id: s.id,
                    slug: s.slug,
                    title: s.title,
                    price_cents: s.price_cents,
                    duration_min: s.duration_min,
                    slot_type: s.slot_type,
                    location_detail: s.location_detail,
                    description: s.description,
                    pricing_model: s.pricing_model,
                    reserve_price_cents: s.reserve_price_cents,
                    current_high_bid_cents: s.current_high_bid_cents,
                    auction_ends_at: s.auction_ends_at,
                  }))}
                  reactionsBySlot={Array.from(slotReactions.entries())}
                  loggedIn={!!session}
                />
              </section>
            </SlotPanelProvider>
          )}

          {myFeedPosts.length > 0 && (
            <PostsList
              posts={myFeedPosts}
              username={params.username}
              isOwner={isOwner}
              session={session}
              feedPostReactions={feedPostReactions}
            />
          )}
        </>
      )}

      <div className={`grid gap-3 ${isOwner ? "max-md:hidden md:grid-cols-3" : "md:grid-cols-2"}`}>
        <Link
          href={`/${params.username}/c`}
          className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-5 hover:border-charcoal-700"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
            캘린더
          </p>
          <p className="mt-1 text-sm text-charcoal-200">월별 캘린더 보기 →</p>
        </Link>
        <Link
          href={`/${params.username}/blog`}
          className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-5 hover:border-charcoal-700"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
            {postsUnified ? "글·사진" : "긴 글"}
          </p>
          <p className="mt-1 text-sm text-charcoal-200">{postsUnified ? "글·사진 둘러보기 →" : "블로그 둘러보기 →"}</p>
        </Link>
        {/* 타임라인 — 휴대폰은 프로필 목록 줄, PC 는 여기(왼쪽 메뉴 '둘러보기'를 없애며 옮김, 11/21 묶음 라). 본인만 */}
        {isOwner && (
          <Link
            href={`/${params.username}/timeline`}
            className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-5 hover:border-charcoal-700"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">타임라인</p>
            <p className="mt-1 text-sm text-charcoal-200">완료한 일정과 팔로잉의 기록 →</p>
          </Link>
        )}
      </div>

      {experience.length > 0 && (
        <section className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 max-md:hidden">
          <div className="border-b border-charcoal-800/40 px-5 py-3">
            <h2 className="text-sm font-semibold text-charcoal-200">경력</h2>
          </div>
          <div className="space-y-3 p-5">
            {experience.map((exp, i) => (
              <div key={i} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-charcoal-800/50 text-charcoal-400">
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      strokeWidth={1.5}
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M20.25 14.15v4.25c0 1.094-.787 2.036-1.872 2.18-2.087.277-4.216.42-6.378.42s-4.291-.143-6.378-.42c-1.085-.144-1.872-1.086-1.872-2.18v-4.25m16.5 0a2.18 2.18 0 0 0 .75-1.661V8.706c0-1.081-.768-2.015-1.837-2.175a48.114 48.114 0 0 0-3.413-.387m4.5 8.006c-.194.165-.42.295-.673.38A23.978 23.978 0 0 1 12 15.75c-2.648 0-5.195-.429-7.577-1.22a2.016 2.016 0 0 1-.673-.38m0 0A2.18 2.18 0 0 1 3 12.489V8.706c0-1.081.768-2.015 1.837-2.175a48.111 48.111 0 0 1 3.413-.387m7.5 0V5.25A2.25 2.25 0 0 0 13.5 3h-3a2.25 2.25 0 0 0-2.25 2.25v.894m7.5 0a48.667 48.667 0 0 0-7.5 0M12 12.75h.008v.008H12v-.008Z"
                      />
                    </svg>
                  </div>
                  {i < experience.length - 1 && (
                    <div className="mt-1 flex-1 border-l border-charcoal-800/40" />
                  )}
                </div>
                <div className="pb-2">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <p className="font-medium text-charcoal-100">{exp.company}</p>
                    {exp.current && (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-2xs font-semibold text-emerald-700 ring-1 ring-emerald-500/40 dark:text-emerald-200 dark:ring-0">
                        재직 중
                      </span>
                    )}
                  </div>
                  {exp.role && (
                    <p className="mt-0.5 text-sm text-charcoal-400">{exp.role}</p>
                  )}
                  {(exp.startYear || exp.endYear) && (
                    <p className="mt-0.5 text-xs text-charcoal-600">
                      {exp.startYear || "?"} — {exp.current ? "현재" : exp.endYear || "?"}
                    </p>
                  )}
                  {exp.description && (
                    <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-charcoal-400">
                      {exp.description}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {education.length > 0 && (
        <section className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 max-md:hidden">
          <div className="border-b border-charcoal-800/40 px-5 py-3">
            <h2 className="text-sm font-semibold text-charcoal-200">학력</h2>
          </div>
          <div className="space-y-3 p-5">
            {education.map((edu, i) => (
              <div key={i} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-charcoal-800/50 text-charcoal-400">
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.438 60.438 0 0 0-.491 6.347A48.62 48.62 0 0 1 12 20.904a48.62 48.62 0 0 1 8.232-4.41 60.46 60.46 0 0 0-.491-6.347m-15.482 0a50.636 50.636 0 0 0-2.658-.813A59.906 59.906 0 0 1 12 3.493a59.903 59.903 0 0 1 10.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.717 50.717 0 0 1 12 13.489a50.702 50.702 0 0 1 7.74-3.342" />
                    </svg>
                  </div>
                  {i < education.length - 1 && (
                    <div className="mt-1 flex-1 border-l border-charcoal-800/40" />
                  )}
                </div>
                <div className="pb-2">
                  <p className="font-medium text-charcoal-100">{edu.school}</p>
                  {(edu.degree || edu.field) && (
                    <p className="mt-0.5 text-sm text-charcoal-400">
                      {[edu.degree, edu.field].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {(edu.startYear || edu.endYear) && (
                    <p className="mt-0.5 text-xs text-charcoal-600">
                      {edu.startYear || "?"} — {edu.endYear || "현재"}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

    </div>
    {isOwner && (
      <aside className="hidden space-y-4 xl:block" data-testid="profileSide">
        {sideCards(true)}
      </aside>
    )}
    </div>
  );
}

type FeedPostItem = {
  id: string;
  body: string | null;
  image_urls: string[];
  location_label: string | null;
  created_at: string;
};

function PostsList({
  posts,
  isOwner,
  session,
  feedPostReactions,
}: {
  posts: FeedPostItem[];
  username: string;
  isOwner: boolean;
  session: { username: string } | null;
  feedPostReactions: Map<string, unknown>;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold text-charcoal-100">내가 쓴 글</h2>
        <span className="text-xs text-charcoal-500">{posts.length}</span>
      </div>
      <ul className="space-y-2.5">
        {posts.map((p) => (
          <li
            key={p.id}
            className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <time className="text-2xs font-medium text-charcoal-500">
                {new Date(p.created_at).toLocaleString("ko-KR", {
                  timeZone: "Asia/Seoul",
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
              {isOwner && <DeleteFeedPostButton id={p.id} />}
            </div>
            {p.body && (
              <Markdown
                body={p.body}
                className="mt-2 break-words text-sm leading-relaxed text-charcoal-100"
              />
            )}
            {p.image_urls.length > 0 && (
              <div
                className={`mt-3 grid gap-2 ${
                  p.image_urls.length === 1
                    ? "grid-cols-1"
                    : p.image_urls.length === 2
                      ? "grid-cols-2"
                      : "grid-cols-2 sm:grid-cols-3"
                }`}
              >
                {p.image_urls.map((url) => (
                  <div
                    key={url}
                    className="relative aspect-video overflow-hidden rounded-lg bg-charcoal-800/40"
                  >
                    <Image
                      src={url}
                      alt=""
                      fill
                      sizes="(max-width: 768px) 50vw, 300px"
                      className="object-cover"
                      unoptimized
                    />
                  </div>
                ))}
              </div>
            )}
            {p.location_label && (
              <p className="mt-2 text-xs text-charcoal-500">
                <LineIcon name="mapPin" /> {p.location_label}
              </p>
            )}
            <div className="mt-3">
              <ReactionStrip
                target_type="feed_post"
                target_id={p.id}
                initial={
                  (feedPostReactions.get(p.id) as Parameters<
                    typeof ReactionStrip
                  >[0]["initial"]) ?? []
                }
                loggedIn={!!session}
                size="sm"
              />
            </div>
            <CommentSection
              targetType="feed_post"
              targetId={p.id}
              loggedIn={!!session}
              viewerId={null}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ValueStat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-2xs font-medium text-charcoal-500">{label}</p>
      <p
        className={`truncate text-sm font-bold ${
          accent ? "text-navy-600 dark:text-navy-300" : "text-charcoal-100"
        }`}
        title={value}
      >
        {value}
      </p>
    </div>
  );
}

function ActionTile({
  href,
  label,
  highlight,
}: {
  href: string;
  label: string;
  highlight?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center justify-center rounded-lg border px-2 py-2.5 text-center text-xs font-medium transition-colors ${
        highlight
          ? "border-navy-400/40 bg-navy-400/10 text-navy-600 hover:bg-navy-400/20 dark:text-navy-300"
          : "border-charcoal-800/60 bg-charcoal-900/30 text-charcoal-300 hover:border-charcoal-700 hover:text-charcoal-100"
      }`}
    >
      {label}
    </Link>
  );
}

/** 프로필 행 선 아이콘 — 프로필 공유 아이콘과 같은 굵기(1.6) */
function ProfileRowIcon({ name }: { name: string }) {
  const d: Record<string, string[]> = {
    eye: [
      "M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z",
      "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    ],
    stack: [
      "M16.5 8.25V6a2.25 2.25 0 0 0-2.25-2.25H6A2.25 2.25 0 0 0 3.75 6v8.25A2.25 2.25 0 0 0 6 16.5h2.25m8.25-8.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-7.5A2.25 2.25 0 0 1 8.25 18v-1.5m8.25-8.25h-6a2.25 2.25 0 0 0-2.25 2.25v6",
    ],
    photo: [
      "m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z",
    ],
  };
  return (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor">
      {(d[name] ?? []).map((p) => (
        <path key={p} strokeLinecap="round" strokeLinejoin="round" d={p} />
      ))}
    </svg>
  );
}
