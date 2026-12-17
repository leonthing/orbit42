"use client";

import { useEffect, useState } from "react";
import { buttonClasses } from "@/components/PendingButton";

/** 내 프로필 QR — 담는 것은 프로필 주소뿐(연락 정보는 굽지 않는다). 카메라가 읽도록 라이트·다크 모두 흰 바탕에 검정. */
export function ProfileQrButton({
  url,
  name,
  username,
  isPrivate,
  wide,
}: {
  url: string;
  name: string;
  username: string;
  isPrivate: boolean;
  wide?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [png, setPng] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    import("qrcode").then((QR) =>
      QR.toDataURL(url, { width: 960, margin: 4, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } }),
    ).then((d) => alive && setPng(d));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, url]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt("링크를 복사해 주세요", url);
    }
  };

  // 이미지 저장: QR 아래에 이름과 주소를 함께 그린 PNG 한 장
  const save = () => {
    if (!png) return;
    const img = new window.Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = 1080;
      c.height = 1260;
      const g = c.getContext("2d");
      if (!g) return;
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 60, 40, 960, 960);
      g.textAlign = "center";
      g.fillStyle = "#111111";
      g.font = "600 56px system-ui, sans-serif";
      g.fillText(name, 540, 1090, 960);
      g.fillStyle = "#555555";
      g.font = "400 38px system-ui, sans-serif";
      g.fillText(url.replace(/^https?:\/\//, ""), 540, 1160, 960);
      const a = document.createElement("a");
      a.href = c.toDataURL("image/png");
      a.download = `orbit42-${username}-qr.png`;
      a.click();
    };
    img.src = png;
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid={wide ? "profileQrWide" : "profileQr"}
        className={
          wide
            ? "flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-charcoal-800/50 text-sm font-medium text-charcoal-100"
            : buttonClasses({ size: "sm", variant: "secondary" })
        }
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5z" />
        </svg>
        QR
      </button>
      {open && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={() => setOpen(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label="내 프로필 QR"
              data-testid="profileQrDialog"
              onClick={(e) => e.stopPropagation()}
              className="max-h-full w-full max-w-sm overflow-y-auto rounded-2xl bg-[rgb(var(--bg-surface))] p-5 text-center"
            >
              <div className="mx-auto aspect-square w-full max-w-[320px] overflow-hidden rounded-xl bg-white">
                {png && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={png} alt={`${url} QR 코드`} className="h-full w-full" data-testid="profileQrImage" />
                )}
              </div>
              <p className="mt-4 text-lg font-semibold text-charcoal-100">{name}</p>
              <p className="mt-0.5 break-all text-xs text-charcoal-500">{url.replace(/^https?:\/\//, "")}</p>
              {isPrivate && (
                <p className="mt-3 text-xs text-amber-600 dark:text-amber-300">
                  지금 프로필이 비공개라, 찍은 분에게는 &lsquo;비공개 프로필&rsquo;로 보여요.
                </p>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button type="button" onClick={copy} className="min-h-11 rounded-full bg-charcoal-800/50 text-sm font-medium text-charcoal-100">
                  {copied ? "복사했어요" : "링크 복사"}
                </button>
                <button type="button" onClick={save} disabled={!png} className="min-h-11 rounded-full bg-charcoal-800/50 text-sm font-medium text-charcoal-100 disabled:opacity-40">
                  이미지 저장
                </button>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="mt-2 min-h-11 w-full text-sm text-charcoal-400">
                닫기
              </button>
            </div>
          </div>
      )}
    </>
  );
}
