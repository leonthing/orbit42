"use client";

// 휴대폰 설정 — iOS 처럼 목록 → 하위 화면(?tab=…). 웹에만 있던 탐색·서비스 메뉴·로그아웃도 여기로(PO 11/21).
// 화면 모드(시스템·라이트·다크)는 iOS 처럼 '알림·화면' 묶음에(묶음 5).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { logout } from "@/lib/auth-actions";

type Row = { label: string; href: string; sub?: string; external?: boolean; danger?: boolean };

export function SettingsPhoneList({ username, cardsOpen }: { username: string; cardsOpen: boolean }) {
  const router = useRouter();
  const t = (tab: string) => `/${username}/settings?tab=${tab}`;
  const groups: Array<{ title: string; rows: Row[] }> = [
    {
      title: "계정",
      rows: [
        { label: "계정", href: t("account"), sub: "아이디 · 로그인 이메일 · 가입일 · 생년월일 · 비밀번호" },
        { label: "개인정보·안전", href: t("privacy"), sub: "프로필 비공개 · 차단 관리" },
      ],
    },
    {
      title: "캘린더",
      rows: [
        { label: "내 캘린더", href: t("calendars"), sub: "캘린더 · 주 시작 요일" },
        { label: "Google 캘린더", href: t("google") },
        { label: "근무시간", href: t("work-hours") },
        { label: "이동시간 버퍼", href: t("locations") },
        { label: "캘린더에서 사람 찾기", href: `/${username}/people`, sub: "오르빗에서 켜고 꺼요" },
      ],
    },
    {
      title: "예약 받기",
      rows: [
        { label: "결제 안내 (계좌이체)", href: t("payment") },
        { label: "서비스 메뉴", href: `/${username}/services`, sub: "예약에 붙이는 추가 메뉴" },
      ],
    },
    {
      title: "알림·화면",
      rows: [
        { label: "알림 설정", href: t("notifications") },
        { label: "화면 모드", href: t("theme"), sub: "시스템 설정 따름 · 라이트 · 다크" },
      ],
    },
    {
      title: "연결",
      rows: [
        ...(cardsOpen ? [{ label: "명함 → 구글 연락처 (시험)", href: `/${username}/cards` }] : []),
        { label: "연동 토큰", href: t("integrations"), sub: "CEO 세션 등 다른 도구 연결" },
        { label: "친구 초대", href: t("referral") },
      ],
    },
    {
      title: "정보·지원",
      rows: [
        { label: "탐색", href: "/explore", sub: "다른 사람들의 열린 시간" },
        { label: "이용약관", href: "/terms", external: true },
        { label: "개인정보처리방침", href: "/privacy", external: true },
        { label: "계정 삭제", href: t("danger"), danger: true },
      ],
    },
  ];
  return (
    <div className="space-y-5 md:hidden" data-testid="settingsPhoneList">
      <Link href={`/${username}/edit`} className="flex min-h-12 items-center gap-3 rounded-2xl bg-navy-500/10 px-4 py-2.5" data-testid="settingsProfileEditLink">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-navy-600 dark:text-navy-300">프로필 편집</span>
          <span className="block truncate text-xs text-charcoal-500">사진·소개·소셜 링크·연락 정보·공개 링크 테마는 여기서</span>
        </span>
        <span aria-hidden className="text-charcoal-500">›</span>
      </Link>
      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="mb-1.5 px-1 text-xs font-semibold text-charcoal-500">{g.title}</h2>
          <ul className="divide-y divide-charcoal-800/40 overflow-hidden rounded-2xl bg-[rgb(var(--bg-surface))]">
            {g.rows.map((r) => (
              <li key={r.label}>
                <Link href={r.href} className="flex min-h-12 items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm ${r.danger ? "text-red-500" : "text-charcoal-100"}`}>{r.label}</span>
                    {r.sub && <span className="block truncate text-xs text-charcoal-500">{r.sub}</span>}
                  </span>
                  <span aria-hidden className="text-charcoal-500">{r.external ? "↗" : "›"}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <button
        type="button"
        onClick={async () => {
          await logout();
          router.push("/");
        }}
        className="min-h-12 w-full rounded-2xl bg-[rgb(var(--bg-surface))] px-4 text-sm font-medium text-red-500"
      >
        로그아웃
      </button>
    </div>
  );
}
