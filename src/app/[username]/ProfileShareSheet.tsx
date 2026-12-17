"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AppPortalScope } from "@/components/AppPortalScope";
import { buttonClasses } from "@/components/PendingButton";
import { useToast } from "@/components/Toast";
import { STORY_TEMPLATES } from "@/lib/story-templates";

type View = "home" | "link" | "story" | "qr";

type Props = {
  url: string;
  title: string;
  /** Instagram(문구 복사)에 붙는 문장 */
  text: string;
  username: string;
  isPrivate: boolean;
  /** 연락 정보+QR 이 이 계정에 열렸는지 */
  qrOpen: boolean;
  wide?: boolean;
};

/** '프로필 공유' 하나 — 프로필 카드 한 장 + 링크 공유 · 인스타 스토리 · QR */
export function ProfileShareSheet(props: Props) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid={props.wide ? "profileShareWide" : "profileShare"}
        className={
          props.wide
            ? "flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-navy-500/15 text-sm font-medium text-navy-600 dark:text-navy-300"
            : buttonClasses({ variant: "secondary" })
        }
      >
        <Glyph d={SHARE} />
        프로필 공유
      </button>
      {open &&
        createPortal(
          <AppPortalScope>
            <Sheet {...props} onClose={close} />
          </AppPortalScope>,
          document.body,
        )}
    </>
  );
}

const SHARE = "M9 8.25H7.5a2.25 2.25 0 0 0-2.25 2.25v9a2.25 2.25 0 0 0 2.25 2.25h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25H15m0-3-3-3m0 0-3 3m3-3V15";
const LINK = "M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244";
const STORY = "M7.5 3h9A4.5 4.5 0 0 1 21 7.500v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.500v-9A4.5 4.5 0 0 1 7.500 3ZM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM17.500 6.500h.01";
const QR = "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5z";

function Glyph({ d, size = "h-4 w-4" }: { d: string; size?: string }) {
  return (
    <svg className={size} fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

function Sheet({ url, title, text, username, isPrivate, qrOpen, onClose }: Props & { onClose: () => void }) {
  const toast = useToast();
  const [view, setView] = useState<View>("home");
  const [tpl, setTpl] = useState(STORY_TEMPLATES[0].key);
  const [busy, setBusy] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    setCanShare(typeof navigator.share === "function");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = async (value: string, done: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(done);
    } catch {
      prompt("링크를 복사해 주세요", value);
    }
  };
  const open = (href: string) => window.open(href, "_blank", "noopener,noreferrer");
  const e = encodeURIComponent;

  const deliver = async (src: string, name: string, story: boolean) => {
    setBusy(true);
    try {
      if (story) await navigator.clipboard.writeText(url).catch(() => {});
      const res = await fetch(src);
      if (!res.ok) throw new Error(String(res.status));
      const file = new File([await res.blob()], name, { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files: [file] }) && (story || /iPhone|iPad|Android/.test(navigator.userAgent))) {
        await nav.share({ files: [file] });
        if (story) toast.success("링크를 복사했어요", "인스타 스토리에서 링크 스티커에 붙여넣으세요.");
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(file);
        a.download = name;
        a.click();
        URL.revokeObjectURL(a.href);
        if (story) toast.success("이미지를 저장했어요", "링크도 복사해 뒀어요 — 스토리의 링크 스티커에 붙여넣으세요.");
        else toast.success("이미지를 저장했어요");
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") toast.error("이미지를 만들지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const card = `/api/share-card/${username}${view === "qr" ? "?qr=1" : ""}`;
  const storySrc = `/api/story/${username}?t=${tpl}`;
  const options: { key: View; label: string; d: string }[] = [
    { key: "link", label: "링크 공유", d: LINK },
    { key: "story", label: "인스타 스토리", d: STORY },
    ...(qrOpen ? [{ key: "qr" as View, label: "QR", d: QR }] : []),
  ];
  const row = "flex min-h-11 w-full items-center rounded-xl bg-charcoal-800/50 px-4 text-sm font-medium text-charcoal-100";

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="프로필 공유"
        data-testid="profileShareSheet"
        onClick={(ev) => ev.stopPropagation()}
        className="max-h-[94dvh] w-full max-w-sm overflow-y-auto rounded-t-3xl bg-[rgb(var(--bg-surface))] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
      >
        <div className="relative flex h-8 items-center justify-center">
          <p className="text-sm font-semibold text-charcoal-100">프로필 공유</p>
          <button type="button" onClick={onClose} className="absolute right-0 min-h-11 px-2 text-sm text-charcoal-400">
            닫기
          </button>
        </div>

        {view === "story" ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={storySrc} src={storySrc} alt="스토리 이미지 미리보기" className="mx-auto mt-3 aspect-[9/16] w-full max-w-[210px] rounded-2xl bg-charcoal-800/40 object-cover shadow-lg" />
            <div className="mt-3 flex justify-center gap-1">
              {STORY_TEMPLATES.map((t) => (
                <button key={t.key} type="button" onClick={() => setTpl(t.key)} aria-label={t.label} title={t.label} className="flex h-11 w-11 items-center justify-center">
                  <span className={`h-8 w-8 rounded-full ring-offset-2 ring-offset-[rgb(var(--bg-surface))] ${tpl === t.key ? "ring-2 ring-navy-500" : ""}`} style={{ background: `linear-gradient(180deg, ${t.from}, ${t.to})` }} />
                </button>
              ))}
            </div>
          </>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={card} src={card} alt="프로필 카드" data-testid="shareCardImage" className={`mx-auto mt-3 aspect-[4/5] w-full rounded-2xl bg-[#312e81] shadow-lg ${view === "link" ? "max-w-[190px]" : "max-w-[300px]"}`} />
        )}

        <div className={`mt-4 grid gap-2 ${options.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {options.map((o) => (
            <button
              key={o.key}
              type="button"
              aria-pressed={view === o.key}
              data-testid={`shareOption-${o.key}`}
              onClick={() => setView(o.key)}
              className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-2xl text-xs font-medium ${view === o.key ? "bg-navy-500 text-white" : "bg-navy-500/10 text-navy-600 dark:text-navy-300"}`}
            >
              <Glyph d={o.d} size="h-6 w-6" />
              {o.label}
            </button>
          ))}
        </div>

        {view === "link" && (
          <div className="mt-3 space-y-2" data-testid="shareLinkActions">
            <button type="button" className={row} onClick={() => copy(url, "링크를 복사했어요")}>링크 복사</button>
            {canShare && <button type="button" className={row} onClick={() => navigator.share({ url, title }).catch(() => {})}>다른 앱으로 공유</button>}
            <button type="button" className={row} onClick={() => open(`https://x.com/intent/post?text=${e(text)}&url=${e(url)}`)}>X (트위터)</button>
            <button type="button" className={row} onClick={() => open(`https://www.facebook.com/sharer/sharer.php?u=${e(url)}`)}>Facebook</button>
            <button type="button" className={row} onClick={() => open(`https://www.linkedin.com/sharing/share-offsite/?url=${e(url)}`)}>LinkedIn</button>
            <button type="button" className={row} onClick={() => copy(`${text}\n${url}`, "문구와 링크를 복사했어요")}>Instagram (문구와 링크 복사)</button>
          </div>
        )}
        {view === "story" && (
          <>
            <button type="button" disabled={busy || isPrivate} onClick={() => deliver(storySrc, `orbit42-${username}-${tpl}.png`, true)} className={`${buttonClasses({ size: "lg" })} mt-3 w-full`}>
              {busy ? "만드는 중…" : "스토리에 올리기 / 저장"}
            </button>
            <p className="mt-2 text-center text-2xs leading-relaxed text-charcoal-500">
              {isPrivate ? "프로필이 비공개일 때는 스토리 이미지를 만들 수 없어요." : "공유 창에서 Instagram → 스토리를 고르세요. 링크는 자동으로 복사돼요."}
            </p>
          </>
        )}
        {view === "qr" && (
          <>
            {isPrivate && <p className="mt-3 text-center text-xs text-amber-600 dark:text-amber-300">지금 프로필이 비공개라, 찍은 분에게는 &lsquo;비공개 프로필&rsquo;로 보여요.</p>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className={`${row} justify-center`} onClick={() => copy(url, "링크를 복사했어요")}>링크 복사</button>
              <button type="button" className={`${row} justify-center`} disabled={busy} data-testid="shareSaveImage" onClick={() => deliver(card, `orbit42-${username}-qr.png`, false)}>이미지 저장</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
