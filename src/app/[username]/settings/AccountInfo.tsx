"use client";

import { useState, useTransition } from "react";
import { buttonClasses } from "@/components/PendingButton";
import { useToast } from "@/components/Toast";
import { saveBirthDate } from "../edit/edit-actions";

/** 설정 › 계정 — 아이디·로그인 이메일·가입일(보기) + 생년월일(남에게 안 보임, Life Calendar 용). 12/17 프로필 편집에서 옮김 */
export function AccountInfo({ username, email, emailVerified, createdAt, birthDate }: { username: string; email: string | null; emailVerified: boolean; createdAt: string; birthDate: string }) {
  const toast = useToast();
  const [birth, setBirth] = useState(birthDate);
  const [pending, start] = useTransition();
  const row = "flex min-h-11 items-center justify-between gap-3 py-2";
  return (
    <section className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/40" data-testid="accountInfo">
      <div className="border-b border-charcoal-800/40 px-5 py-3">
        <h2 className="text-sm font-semibold text-charcoal-200">계정 정보</h2>
      </div>
      <div className="divide-y divide-charcoal-800/40 px-5">
        <div className={row}><span className="text-xs text-charcoal-400">아이디</span><span className="text-sm text-charcoal-200">{username}</span></div>
        <div className={row}>
          <span className="text-xs text-charcoal-400">로그인 이메일</span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm text-charcoal-200">{email || "등록된 이메일이 없어요"}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-2xs font-semibold ${emailVerified ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200" : "bg-amber-500/15 text-amber-800 dark:text-amber-200"}`}>
              {emailVerified ? "확인됨" : "확인 필요"}
            </span>
          </span>
        </div>
        <div className={row}>
          <span className="text-xs text-charcoal-400">가입일</span>
          <span className="text-sm text-charcoal-200">{new Date(createdAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric" })}</span>
        </div>
        <form
          id="birth"
          className={`${row} scroll-mt-16`}
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await saveBirthDate(birth || null);
              if ("error" in r) toast.error(r.error);
              else toast.success("생년월일을 저장했어요");
            });
          }}
        >
          <label htmlFor="birth-date" className="text-xs text-charcoal-400">
            생년월일 <span className="text-charcoal-600">· 남에게 안 보여요</span>
          </label>
          <span className="flex items-center gap-2">
            <input id="birth-date" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} className="min-h-11 rounded-lg border border-charcoal-700 bg-charcoal-800/50 px-3 text-sm text-charcoal-100" />
            <button type="submit" disabled={pending || birth === birthDate} className={buttonClasses({ size: "sm" })}>저장</button>
          </span>
        </form>
      </div>
    </section>
  );
}
