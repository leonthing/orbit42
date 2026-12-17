"use client";

import { useState } from "react";
import { CONTACT_KEYS, CONTACT_LABEL, contactHref, type ContactKey, type PublicContact } from "@/lib/contact-info";
import type { LinkTheme } from "@/lib/link-themes";

const ACTION: Record<ContactKey, string> = { website: "열기", phone: "전화", email: "메일", address: "복사" };

/** 공개 프로필의 연락 정보 칸 — 서버가 걸러 준(공개 켜진) 값만 받는다. */
export function ProfileContact({ username, contact, theme }: { username: string; contact: PublicContact; theme: LinkTheme }) {
  const [copied, setCopied] = useState(false);
  const card = { backgroundColor: theme.surface, borderColor: theme.border };
  const copy = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt("주소를 복사해 주세요", v);
    }
  };
  return (
    <section className="mt-8 text-left" aria-labelledby="link-contact" data-testid="profileContact">
      <h2 id="link-contact" className="mb-2 text-sm font-semibold">연락 정보</h2>
      <ul className="overflow-hidden rounded-xl border" style={card}>
        {CONTACT_KEYS.filter((k) => contact[k]).map((k, i) => {
          const v = contact[k]!;
          const href = contactHref(k, v);
          const inner = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-2xs" style={{ color: theme.muted }}>{CONTACT_LABEL[k]}</span>
                <span className="block break-words text-sm font-medium [overflow-wrap:anywhere]">
                  {k === "website" ? v.replace(/^https?:\/\//, "").replace(/\/$/, "") : v}
                </span>
              </span>
              <span className="shrink-0 text-xs font-semibold" style={{ color: theme.accent }}>
                {k === "address" && copied ? "복사했어요" : ACTION[k]}
              </span>
            </>
          );
          const cls = "flex min-h-14 w-full items-center gap-3 px-5 py-2.5 text-left";
          return (
            <li key={k} className={i > 0 ? "border-t" : undefined} style={{ borderColor: theme.border }}>
              {href ? (
                <a href={href} className={cls} {...(k === "website" ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}>
                  {inner}
                </a>
              ) : (
                <button type="button" onClick={() => copy(v)} className={cls}>{inner}</button>
              )}
            </li>
          );
        })}
      </ul>
      <a
        href={`/api/contact-card/${encodeURIComponent(username)}`}
        download
        className="mt-2 flex min-h-11 items-center justify-center rounded-xl border px-5 text-sm font-semibold"
        style={card}
        data-testid="saveContact"
      >
        연락처에 저장
      </a>
    </section>
  );
}
