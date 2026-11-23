import Link from "next/link";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { AuthCard } from "@/components/AuthCard";
import { JsonLd } from "@/components/JsonLd";
import { SITE } from "@/lib/constants";

export default async function LandingPage({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const session = await getSession();
  if (session) {
    // 이미 로그인한 사람이 /login?next=… 로 오면 그 주소로(검사 통과 시, ⑦)
    const next = typeof searchParams?.next === "string" ? safeNext(searchParams.next) : null;
    redirect(next ?? "/calendar");
  }

  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE.title,
    url: SITE.url,
    description: SITE.description,
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE.url}/search?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
  const orgSchema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE.title,
    url: SITE.url,
    logo: `${SITE.url}/icon-512.png`,
    sameAs: [] as string[],
  };

  return (
    <div className="min-h-screen bg-[rgb(var(--bg-base))]">
      <JsonLd data={[websiteSchema, orgSchema]} />
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6 md:px-10 md:py-5">
        <Link href="/" className="inline-flex min-h-11 items-center text-base font-semibold tracking-tight text-charcoal-100">
          Orbit42
        </Link>
        <span />
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 md:px-10 md:pt-16 lg:pt-20">
        {/* Hero */}
        <section className="flex flex-col gap-8 md:grid md:grid-cols-2 md:items-start md:gap-12">
          <div className="order-1 min-w-0 md:col-start-1 md:row-start-1">
            <p className="text-2xs font-semibold uppercase tracking-[0.22em] text-navy-600 dark:text-navy-400">
              DM 대신, 예약 링크
            </p>
            <h1 className="mt-3 text-3xl font-bold leading-[1.15] tracking-tight text-charcoal-100 sm:text-4xl md:text-5xl lg:text-[56px]">
              1:1 세션 예약,
              <br />
              <span className="bg-gradient-to-r from-navy-500 to-navy-400 bg-clip-text text-transparent">
                링크 하나로
              </span>{" "}
              끝내세요
            </h1>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-charcoal-400 sm:text-base">
              카톡·구글폼·계좌이체로 오가던 일정 조율을 한 페이지로.
              <br />
              코치·컨설턴트·튜터·크리에이터를 위한 예약 링크예요.
            </p>

            <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row md:justify-start">
              <a
                href="#auth"
                className="group inline-flex w-full items-center justify-center gap-2 rounded-full bg-navy-500 px-6 py-3.5 text-base font-semibold text-white shadow-lg shadow-navy-400/20 transition-all hover:bg-navy-400 sm:w-auto md:py-3 md:text-sm"
              >
                내 예약 링크 만들기 — 무료
                <span className="transition-transform group-hover:translate-x-0.5">→</span>
              </a>
              {/* 예약하러 온 사람의 입구 — 가입 버튼보다 한 단계 낮은 보조 버튼 (개선-53) */}
              <Link
                href="/explore"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-navy-400/40 bg-navy-500/5 px-6 py-3 text-sm font-semibold text-navy-600 transition-colors hover:border-navy-400/70 hover:bg-navy-500/10 dark:text-navy-300 sm:w-auto"
              >
                예약할 수 있는 사람 둘러보기
              </Link>
            </div>

            {/* 처음 보는 서비스에서 가장 먼저 걸리는 건 '내 정보가 어디까지 보이나'다 */}
            <ul className="mt-6 space-y-1.5 text-xs text-charcoal-500">
              {[
                "게스트는 가입 없이 이름·이메일만으로 예약",
                "캘린더는 기본 비공개 — 남에게는 빈 시간만 보여요",
                "유료 세션은 계좌이체 안내 → 입금 확인 후 확정",
              ].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <svg className="h-3.5 w-3.5 shrink-0 text-emerald-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                  </svg>
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative order-2 min-w-0 md:col-start-2 md:row-span-2 md:row-start-1">
            <AuthCard initialMode="signup" />
            <div className="pointer-events-none absolute -inset-4 -z-10 rounded-xl bg-gradient-to-br from-navy-400/10 via-transparent to-navy-500/20 blur-3xl" />
          </div>
        </section>

        {/* Feature 1: Easy meeting booking */}
        <section className="mt-20 md:mt-28">
          <FeatureHeader
            eyebrow="예약 링크"
            title="링크를 보내면 상대가 시간을 골라요"
            body="예약 링크를 만들어 보내면, 상대는 이름과 이메일만 남기고 바로 예약 완료. 가입도, 로그인도 필요 없어요."
          />
          <div className="mt-8 grid gap-6 md:grid-cols-2 md:items-start">
            <div className="space-y-3">
              <Step
                n={1}
                title="예약 링크 만들기"
                body="요일 · 시간대 · 가격을 정해 예약 링크를 만들어요. 30초면 충분해요."
              />
              <Step
                n={2}
                title="링크 공유"
                body="예약 페이지 URL을 카톡/이메일로 전송. 미리보기까지 예쁘게 떠요."
              />
              <Step
                n={3}
                title="확정까지 자동"
                body="상대가 시간을 고르면 양쪽에 알림 + 캘린더에 등록. 유료 세션은 입금 안내가 자동으로 가고, 입금을 확인하면 확정돼요."
              />
            </div>
            <DemoBookingPage />
          </div>
        </section>

        {/* Feature 2: Calendar + Todo */}
        <section className="mt-20 md:mt-28">
          <FeatureHeader
            eyebrow="쓴 시간 기록"
            title="지나간 시간이 기록으로 남아요"
            body="일정 옆 체크박스를 탭하면 실제로 쓴 시간이 됩니다. 기록이 쌓여야 어디에 얼마를 썼는지 값을 매길 수 있어요."
          />
          <div className="mt-8 grid gap-6 md:grid-cols-2 md:items-start">
            <div className="space-y-4">
              <ValueCard
                title="캘린더가 곧 할 일 목록"
                body="별도 할 일 앱 안 열어도 돼요. 예정된 일정이 체크 가능한 할 일로 바로 바뀌어요."
                icon={
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 0 1-1.043 3.296 3.745 3.745 0 0 1-3.296 1.043A3.745 3.745 0 0 1 12 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 0 1-3.296-1.043 3.745 3.745 0 0 1-1.043-3.296A3.745 3.745 0 0 1 3 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 0 1 1.043-3.296 3.746 3.746 0 0 1 3.296-1.043A3.746 3.746 0 0 1 12 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 0 1 3.296 1.043 3.746 3.746 0 0 1 1.043 3.296A3.745 3.745 0 0 1 21 12Z" />
                  </svg>
                }
              />
              <ValueCard
                title="되돌아보기 쉬움"
                body="완료 표시된 일정은 반투명 처리. 지난 한 주에 뭘 실제로 해냈는지 스크롤만 내려도 보여요."
                icon={
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z" />
                  </svg>
                }
              />
            </div>
            <DemoTodoDay />
          </div>
        </section>

        {/* Feature 3: Monetize free time */}
        <section className="mt-20 md:mt-28">
          <FeatureHeader
            eyebrow="Google Calendar 연동"
            title="빈 시간은 캘린더가 찾아줘요"
            body="구글 캘린더의 빈 시간을 자동으로 읽어서, 그 안에서만 예약 가능하게 만들어줘요. 이미 일정 있는 시간은 자동으로 제외."
          />
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <ValueCard
              title="자동 가용시간"
              body="매주 열어둘 시간만 정하면 Google Calendar를 보고 알아서 빈 시간을 뽑아줘요. 하나씩 직접 열 필요 없어요."
              icon={
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />
                </svg>
              }
            />
            <ValueCard
              title="무료부터 경매까지"
              body="0원 커피챗, 5만원 멘토링, 그리고 경매로 열리는 프리미엄 저녁. 같은 캘린더 안에서 자유롭게."
              icon={
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18.75a60.07 60.07 0 0 1 15.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 0 1 3 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 0 0-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 0 1-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 0 0 3 15h-.75M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm3 0h.008v.008H18V10.5Zm-12 0h.008v.008H6V10.5Z" />
                </svg>
              }
            />
          </div>
          <DemoCalendar />
        </section>

        {/* Feature 4: Orbits (community) */}
        <section className="mt-20 md:mt-28">
          <FeatureHeader
            eyebrow="오르빗"
            title="다양한 궤도의 사람들과 만나요"
            body="내 주변을 도는 사람들 — 창업가, 디자이너, 개발자, 크리에이터 — 서로 다른 궤도가 교차할 때 재밌는 일이 생겨요."
          />
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            <ValueCard
              title="둘러보기"
              body="지금 활동 중인 사람들을 둘러보고, 관심 있는 사람의 시간을 예약해요."
            />
            <ValueCard
              title="피드"
              body="내가 팔로우하는 사람들이 오늘 무엇을 하는지 타임라인으로 흐르듯 보여요."
            />
            <ValueCard
              title="메시지"
              body="예약 전에 1:1로 가볍게 이야기를 먼저 나눠볼 수 있어요."
            />
          </div>
        </section>

        {/* CTA bottom */}
        <section className="mt-20 overflow-hidden rounded-xl border border-charcoal-800/60 bg-gradient-to-br from-navy-500/15 via-charcoal-900/60 to-charcoal-900/30 p-6 text-center sm:p-8 md:mt-28 md:p-12">
          <h2 className="text-xl font-bold leading-tight text-charcoal-100 sm:text-2xl md:text-3xl">
            시간은 가장 중요한 자산입니다
          </h2>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-charcoal-400">
            누구나 바로 가입할 수 있어요. 지인의 추천 코드를 쓰면 가입 즉시
            자동으로 연결돼 첫 궤도가 생깁니다.
          </p>
          <Link
            href="/explore"
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-navy-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-400"
          >
            먼저 구경해볼게요
            <span>→</span>
          </Link>
        </section>
      </main>

      <footer className="border-t border-charcoal-800/40 px-4 py-6 text-center text-xs text-charcoal-500 sm:px-6">
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <span>© {new Date().getFullYear()} Orbit42</span>
          <span className="hidden text-charcoal-700 sm:inline">·</span>
          <Link href="/terms" className="inline-flex min-h-11 items-center px-1 hover:text-charcoal-300">
            이용약관
          </Link>
          <span className="text-charcoal-700">·</span>
          <Link href="/privacy" className="inline-flex min-h-11 items-center px-1 hover:text-charcoal-300">
            개인정보처리방침
          </Link>
        </div>
      </footer>
    </div>
  );
}

function FeatureHeader({
  eyebrow,
  title,
  body,
}: {
  eyebrow: string;
  title: string;
  body: string;
}) {
  return (
    <div className="max-w-2xl">
      <p className="text-2xs font-semibold uppercase tracking-[0.2em] text-navy-600 dark:text-navy-400">
        {eyebrow}
      </p>
      <h2 className="mt-2 text-2xl font-bold text-charcoal-100 sm:text-3xl">
        {title}
      </h2>
      <p className="mt-3 text-sm leading-relaxed text-charcoal-400 sm:text-base">
        {body}
      </p>
    </div>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <div className="relative rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-5">
      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-navy-500 text-xs font-bold text-white">
        {n}
      </div>
      <p className="mt-3 text-sm font-semibold text-charcoal-100">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-charcoal-400">{body}</p>
    </div>
  );
}

function ValueCard({
  title,
  body,
  icon,
}: {
  title: string;
  body: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-5">
      {icon && (
        <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-navy-500/15 text-navy-400">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-charcoal-100">{title}</p>
      <p className="mt-2 text-sm leading-relaxed text-charcoal-400">{body}</p>
    </div>
  );
}

type DemoItem =
  | { kind: "event"; title: string; time: string; color: string }
  | { kind: "slot"; title: string; time: string; price: string; auction?: boolean };

const DEMO_ITEMS: DemoItem[] = [
  { kind: "event", title: "팀 스탠드업 (Google Calendar)", time: "월 10:00", color: "#60a5fa" },
  { kind: "slot", title: "프로덕트 멘토링", time: "화 14:00", price: "₩50,000" },
  { kind: "slot", title: "1:1 커피챗", time: "금 11:00", price: "무료" },
  { kind: "slot", title: "주말 점심식사", time: "토 12:00", price: "₩32,000", auction: true },
  { kind: "event", title: "디자인 싱크 (Google Calendar)", time: "목 14:00", color: "#a78bfa" },
];

function DemoBookingPage() {
  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
  // Hardcoded demo: April 2026 starts on a Wednesday.
  const firstDow = 3;
  const daysInMonth = 30;
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const bookable = new Set([16, 17, 20, 21, 22, 23, 24, 27, 28, 29, 30]);
  const today = 17;
  const selected = 21;
  const times = ["10:00", "11:00", "14:00", "15:00", "16:00", "17:00"];

  return (
    <div className="overflow-hidden rounded-xl border border-charcoal-800/60 bg-charcoal-900/40 shadow-2xl">
      <div className="border-b border-charcoal-800/50 p-5">
        <p className="text-2xs font-semibold uppercase tracking-[0.18em] text-charcoal-500">
          예약 페이지 예시
        </p>
        <div className="mt-2 flex items-baseline gap-2">
          <h3 className="text-base font-bold text-charcoal-100">
            프로덕트 멘토링
          </h3>
          <span className="rounded-full bg-navy-400/15 px-2 py-0.5 text-2xs font-bold text-navy-400">
            ₩50,000
          </span>
        </div>
        <p className="mt-1 text-xs text-charcoal-500">
          60분 · @harindesign
        </p>
      </div>

      <div className="p-5">
        <p className="mb-3 text-xs font-semibold text-charcoal-200">
          예약 가능한 시간
        </p>

        {/* Mini calendar */}
        <div className="mb-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-charcoal-300">2026년 4월</p>
            <div className="flex gap-1">
              <span className="flex h-5 w-5 items-center justify-center rounded text-2xs text-charcoal-500">‹</span>
              <span className="flex h-5 w-5 items-center justify-center rounded text-2xs text-charcoal-500">›</span>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-3xs font-semibold uppercase tracking-wider text-charcoal-500">
            {weekdays.map((w, i) => (
              <span
                key={w}
                className={i === 0 ? "text-navy-400/70" : i === 6 ? "text-blue-400/70" : ""}
              >
                {w}
              </span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((d, i) => {
              if (d === null) return <span key={i} />;
              const has = bookable.has(d);
              const isSelected = d === selected;
              const isToday = d === today;
              return (
                <div
                  key={i}
                  className={`flex aspect-square items-center justify-center rounded-lg text-xs ${
                    isSelected
                      ? "bg-navy-500 font-bold text-white"
                      : isToday
                        ? "ring-1 ring-navy-400/60 text-charcoal-200"
                        : has
                          ? "text-charcoal-100"
                          : "text-charcoal-600"
                  }`}
                >
                  <div className="flex flex-col items-center">
                    <span>{d}</span>
                    {has && !isSelected && (
                      <span className="mt-0.5 h-1 w-1 rounded-full bg-navy-400" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Time pills */}
        <p className="mb-2 text-2xs font-medium text-charcoal-500">오전 · 오후</p>
        <div className="grid grid-cols-3 gap-1.5">
          {times.map((t, i) => (
            <div
              key={t}
              className={`rounded-lg border px-2 py-1.5 text-center text-xs tabular-nums ${
                i === 2
                  ? "border-navy-400 bg-navy-500/15 font-semibold text-charcoal-100"
                  : "border-charcoal-800/60 bg-charcoal-800/20 text-charcoal-200"
              }`}
            >
              {t}
            </div>
          ))}
        </div>

        <button
          type="button"
          disabled
          className="mt-4 min-h-11 w-full rounded-lg bg-navy-500 py-2.5 text-sm font-semibold text-white"
        >
          ₩50,000 · 예약 진행
        </button>
      </div>
    </div>
  );
}

function DemoTodoDay() {
  const items = [
    { time: "09:30", title: "팀 스탠드업", done: true },
    { time: "11:00", title: "프로덕트 멘토링 · YJ", done: true },
    { time: "13:00", title: "점심 — 박 대표", done: true },
    { time: "15:00", title: "디자인 싱크", done: false, now: true },
    { time: "17:00", title: "IR 피드백 정리", done: false },
    { time: "19:30", title: "저녁 — 오렌지플래닛", done: false },
  ];
  const doneCount = items.filter((i) => i.done).length;
  return (
    <div className="overflow-hidden rounded-xl border border-charcoal-800/60 bg-charcoal-900/40 shadow-2xl">
      <div className="flex items-center justify-between border-b border-charcoal-800/50 px-5 py-3">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[0.18em] text-charcoal-500">
            오늘
          </p>
          <p className="mt-0.5 text-sm font-semibold text-charcoal-200">
            오늘의 일정 (예시)
          </p>
        </div>
        <span className="text-2xs text-charcoal-500">
          <span className="font-semibold text-emerald-400">{doneCount}</span>
          <span className="text-charcoal-600">/{items.length} 완료</span>
        </span>
      </div>
      <ul className="divide-y divide-charcoal-800/40">
        {items.map((it, i) => (
          <li
            key={i}
            className={`flex items-center gap-3 px-5 py-3 transition-opacity ${
              it.done ? "opacity-50" : ""
            }`}
          >
            <span
              aria-hidden
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                it.done
                  ? "border-navy-400 bg-navy-400 text-white"
                  : "border-charcoal-600 bg-charcoal-900"
              }`}
            >
              {it.done && (
                <svg
                  className="h-2.5 w-2.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={4}
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                </svg>
              )}
            </span>
            <span className="w-14 shrink-0 font-mono text-2xs tabular-nums text-charcoal-500">
              {it.time}
            </span>
            <span
              className={`min-w-0 flex-1 truncate text-sm ${
                it.done ? "text-charcoal-400 line-through" : "text-charcoal-100"
              }`}
            >
              {it.title}
            </span>
            {it.now && (
              <span className="shrink-0 rounded-full bg-navy-400/15 px-2 py-0.5 text-2xs font-semibold text-navy-400">
                지금
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="border-t border-charcoal-800/40 bg-charcoal-900/50 px-5 py-2.5 text-2xs text-charcoal-500">
        체크박스를 탭해서 완료 표시 — 하루 끝에 한눈에 확인돼요
      </div>
    </div>
  );
}

function DemoCalendar() {
  return (
    <div className="mt-6 overflow-hidden rounded-xl border border-charcoal-800/60 bg-charcoal-900/40 shadow-2xl">
      <div className="flex items-center justify-between border-b border-charcoal-800/50 px-4 py-3 sm:px-5">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[0.18em] text-charcoal-500">
            이번 주
          </p>
          <p className="mt-0.5 text-sm font-semibold text-charcoal-200">
            내 캘린더 (예시)
          </p>
        </div>
        <div className="flex items-center gap-2.5 text-2xs text-charcoal-500 sm:gap-3 sm:text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-charcoal-500" />
            일정 2
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-navy-400" />
            예약가능 3
          </span>
        </div>
      </div>

      <ul className="divide-y divide-charcoal-800/40">
        {DEMO_ITEMS.map((item, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            {item.kind === "event" ? (
              <span
                aria-hidden
                className="h-8 w-1 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
              />
            ) : (
              <span
                aria-hidden
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-2xs font-bold ${
                  item.auction
                    ? "bg-amber-500/15 text-amber-800 ring-1 ring-amber-500/40 dark:text-amber-200 dark:ring-0"
                    : "bg-navy-400/15 text-navy-700 ring-1 ring-navy-400/30 dark:text-navy-200 dark:ring-0"
                }`}
              >
                {item.auction ? "경매" : "예약 링크"}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-charcoal-100">
                {item.title}
              </p>
              <p className="text-2xs text-charcoal-500">{item.time}</p>
            </div>
            {item.kind === "slot" && (
              <span
                className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold ${
                  item.auction
                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                    : "bg-navy-400/15 text-navy-700 dark:text-navy-200"
                }`}
              >
                {item.price}
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="border-t border-charcoal-800/40 bg-charcoal-900/50 px-4 py-2.5 text-2xs text-charcoal-500 sm:px-5">
        Google 일정은 자동으로 읽어와 예약 가능 시간에서 제외돼요
      </div>
    </div>
  );
}
