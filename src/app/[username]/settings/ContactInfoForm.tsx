"use client";

import { useState, useTransition } from "react";
import { buttonClasses } from "@/components/PendingButton";
import { useToast } from "@/components/Toast";
import { CONTACT_KEYS, CONTACT_LABEL, type ContactForm, type ContactKey } from "@/lib/contact-info";
import { saveMyContactInfo } from "./contact-actions";

const INPUT: Record<ContactKey, { type: string; placeholder: string; max: number }> = {
  website: { type: "text", placeholder: "https://example.com", max: 300 },
  phone: { type: "tel", placeholder: "010-0000-0000", max: 40 },
  email: { type: "email", placeholder: "hello@example.com", max: 254 },
  address: { type: "text", placeholder: "서울시 …", max: 300 },
};

export function ContactInfoForm({ initial }: { initial: ContactForm }) {
  const toast = useToast();
  const [form, setForm] = useState(initial);
  const [pending, start] = useTransition();
  /** 저장이 거절된 칸과 이유 — 그 칸 바로 밑에 보인다 */
  const [bad, setBad] = useState<{ key: ContactKey; msg: string } | null>(null);
  const set = (k: ContactKey, patch: Partial<ContactForm[ContactKey]>) =>
    setForm((f) => ({ ...f, [k]: { ...f[k], ...patch } }));
  return (
    <form
      className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/30 p-5"
      data-testid="contactInfoForm"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveMyContactInfo(form);
          if ("error" in r) {
            if ("field" in r && r.field) {
              setBad({ key: r.field, msg: r.error ?? "" });
              document.getElementById(`contact-${r.field}`)?.focus();
            }
            return void toast.error(r.error ?? "저장에 실패했어요.");
          }
          setBad(null);
          setForm(
            Object.fromEntries(
              CONTACT_KEYS.map((k) => [k, { value: r.row[k] ?? "", show: r.row[`show_${k}`] }]),
            ) as ContactForm,
          );
          toast.success("연락 정보를 저장했어요");
        });
      }}
    >
      <h2 className="text-sm font-semibold text-charcoal-200">연락 정보</h2>
      <p className="mt-1 text-xs leading-relaxed text-charcoal-500">
        &lsquo;프로필에 공개&rsquo;를 켠 칸만 내 공개 프로필에 보이고, 로그아웃한 사람 누구나 볼 수 있어요(차단한 사람 포함). 로그인 이메일과는 별개예요.
      </p>
      <div className="mt-2 space-y-2">
        {CONTACT_KEYS.map((k) => (
          <div key={k}>
            <div className="flex min-h-11 items-center justify-between">
              <label htmlFor={`contact-${k}`} className="text-xs font-medium text-charcoal-400">
                {CONTACT_LABEL[k]}
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-charcoal-400">
                프로필에 공개
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={`${CONTACT_LABEL[k]} 프로필에 공개`}
                  checked={form[k].show}
                  disabled={!form[k].value.trim()}
                  onChange={(e) => set(k, { show: e.target.checked })}
                  className="relative h-6 w-10 cursor-pointer appearance-none rounded-full bg-charcoal-700/60 transition-colors before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-navy-500 checked:before:translate-x-4 disabled:cursor-default disabled:opacity-40"
                />
              </label>
            </div>
            <input
              id={`contact-${k}`}
              type={INPUT[k].type}
              value={form[k].value}
              maxLength={INPUT[k].max}
              placeholder={INPUT[k].placeholder}
              autoComplete="off"
              aria-invalid={bad?.key === k || undefined}
              aria-describedby={bad?.key === k ? `contact-${k}-error` : undefined}
              onChange={(e) => {
                if (bad?.key === k) setBad(null);
                set(k, e.target.value.trim() ? { value: e.target.value } : { value: e.target.value, show: false });
              }}
              className="w-full min-h-11 rounded-lg border border-charcoal-800/70 bg-[rgb(var(--bg-base))] px-3 py-2 text-base text-charcoal-100 placeholder:text-charcoal-600 focus:border-navy-400 focus:outline-none md:text-sm"
            />
            {bad?.key === k && (
              <p id={`contact-${k}-error`} role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400" data-testid={`contactError-${k}`}>
                {bad.msg}
              </p>
            )}
            {form[k].show && (
              <p className="mt-1 text-xs text-charcoal-500">로그아웃한 사람 누구나 볼 수 있어요(차단한 사람 포함)</p>
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <button type="submit" disabled={pending} className={buttonClasses({ size: "sm" })}>
          저장
        </button>
      </div>
    </form>
  );
}
