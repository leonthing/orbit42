import { cache } from "react";
import { getAdminClient } from "@/lib/supabase";
import { getSession, getProfile } from "@/lib/auth";
import { listFollowing } from "@/lib/follows";
import { isGoogleCalendarConnected } from "@/app/[username]/calendar/actions";
import { OnboardingChecklist } from "@/components/OnboardingChecklist";

/**
 * "시작하기" 체크리스트를 스스로 조회해 그리는 서버 컴포넌트.
 *
 * 원래 피드 페이지의 데이터 페칭에 얽혀 있었는데, 홈이 캘린더로 옮겨가면서
 * 어느 화면에서든 붙일 수 있도록 분리했다. 모든 단계가 끝나면 컴포넌트가
 * 스스로 사라지므로(내부 OnboardingChecklist) 호출부는 조건을 몰라도 된다.
 */
export async function OnboardingSection({ thin = false }: { thin?: boolean } = {}) {
  const steps = await loadSteps();
  if (!steps) return null;
  return <OnboardingChecklist steps={steps} thin={thin} />;
}

// 캘린더 페이지는 보통 줄 + 휴대폰 하루 보기용 얇은 줄 두 군데에 붙인다 — 한 요청에서 조회는 한 번만(11/22)
const loadSteps = cache(async () => {
  const session = await getSession();
  if (!session) return null;

  const [following, viewerProfile, googleConnected] = await Promise.all([
    listFollowing(session.username),
    getProfile(session.username),
    isGoogleCalendarConnected().catch(() => false),
  ]);

  const db = getAdminClient();
  const { data: viewerRow } = await db
    .from("users")
    .select("id")
    .eq("username", session.username)
    .single();
  const viewerId = viewerRow?.id as string | undefined;

  // 가벼운 head-count 만 — 카드는 다 끝나면 스스로 숨는다.
  const [slotCountRes, blogCountRes, feedPostCountRes] = viewerId
    ? await Promise.all([
        db
          .from("time_slots")
          .select("id", { count: "exact", head: true })
          .eq("host_id", viewerId),
        db
          .from("blog_posts")
          .select("id", { count: "exact", head: true })
          .eq("user_id", viewerId),
        db
          .from("feed_posts")
          .select("id", { count: "exact", head: true })
          .eq("user_id", viewerId),
      ])
    : [null, null, null];

  // 사진과 소개는 설정에서 서로 다른 자리에 있다(사진=프로필 섹션,
  // 소개=계정 섹션의 폼). 무엇이 비었는지에 따라 라벨과 이동 위치를 바꿔야
  // 눌렀을 때 뭘 해야 하는지 알 수 있다.
  const hasAvatar = !!viewerProfile?.avatar_url;
  const hasBio = !!(viewerProfile?.bio as string | null)?.trim();
  const profileStep = !hasAvatar && !hasBio
    ? { label: "프로필 사진과 소개 채우기", hash: "#profile" }
    : !hasAvatar
      ? { label: "프로필 사진 올리기", hash: "#profile" }
      : { label: "한 줄 소개 쓰기", hash: "#bio" };

  const steps = [
    {
      key: "profile",
      label: profileStep.label,
      href: `/${session.username}/edit${profileStep.hash === "#bio" ? "#bio" : "#profile"}`,
      done: hasAvatar && hasBio,
    },
    {
      key: "google",
      label: "구글 캘린더 연결하기",
      href: `/${session.username}/settings#google`,
      done: googleConnected,
    },
    {
      key: "slot",
      label: "첫 예약 링크 만들기",
      href: `/${session.username}/slots`,
      done: (slotCountRes?.count ?? 0) > 0,
    },
    {
      key: "follow",
      label: "관심 있는 사람 팔로우하기",
      href: "/explore",
      done: following.length > 0,
    },
    {
      key: "write",
      label: "첫 소식이나 글 남기기",
      href: `/${session.username}/blog`,
      done:
        (blogCountRes?.count ?? 0) > 0 || (feedPostCountRes?.count ?? 0) > 0,
    },
  ];

  return steps;
});
