"use client";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { activePromo, type PromoTheme } from "@/lib/promo";

/**
 * Promo Popup: the small first-visit sale card (campaigns live in lib/promo.ts).
 *
 * Who it is for is decided by the caller (components/PromoSale.tsx) from its own auth:
 * "show" = signed out or on the Free plan, "hide" = paying (or we can't tell),
 * "pending" = still loading. It only opens on "show", so a paid user never sees it,
 * and it disappears if the answer flips to "hide" (e.g. a Pro user signs in).
 */
export type SaleAudience = "pending" | "show" | "hide";

const OPEN_DELAY_MS = 1200;
// Once per browser per campaign: a greeting, not a nag. A new campaign id shows again.
const seenKey = (id: string) => `promo-popup-seen:${id}`;

function readSeen(id: string): boolean {
  try {
    return window.localStorage.getItem(seenKey(id)) === "1";
  } catch {
    return false;
  }
}
function markSeen(id: string) {
  try {
    window.localStorage.setItem(seenKey(id), "1");
  } catch {
    /* private mode: it may show again next visit, which is harmless */
  }
}

function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
const pad = (n: number) => String(n).padStart(2, "0");

// Falling snow / twinkling sparkles; fixed positions so server and client agree.
const DECO: Partial<Record<PromoTheme, string>> = { christmas: "❄", "new-year": "✦" };
const DECO_SPOTS = [
  [6, 0, 11], [18, 2.4, 9], [31, 1.1, 13], [44, 3.2, 8], [57, 0.6, 12],
  [69, 2.0, 10], [80, 3.8, 14], [91, 1.5, 9], [25, 4.4, 10], [63, 4.9, 11],
] as const;

export function PromoPopup({ audience, pricingPath, productName }: { audience: SaleAudience; pricingPath: string; productName: string }) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [promoId, setPromoId] = useState<string | null>(null);

  // Open once, a moment after the page settles, only for eligible first-time visitors.
  useEffect(() => {
    const promo = activePromo();
    if (audience !== "show" || open || !promo || readSeen(promo.id)) return;
    const t = window.setTimeout(() => {
      markSeen(promo.id);
      setPromoId(promo.id);
      setOpen(true);
    }, OPEN_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [audience, open]);

  const close = useCallback(() => {
    setLeaving(true);
    window.setTimeout(() => {
      setOpen(false);
      setLeaving(false);
    }, 220);
  }, []);

  useEffect(() => {
    if (!open) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  const promo = activePromo(now);
  // A paid user who signs in while it is open must not keep seeing it; nor once the sale ends.
  if (!open || audience === "hide" || !promo || promo.id !== promoId) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(promo.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the code is still on screen and applied by the button */
    }
  };

  const left = countdown(promo.endsAt - now);
  const href = `${pricingPath}${pricingPath.includes("?") ? "&" : "?"}discount=${encodeURIComponent(promo.code)}`;
  const deco = DECO[promo.theme];

  return (
    <div className={`pp-root${leaving ? " pp-leave" : ""}`} data-theme={promo.theme} role="dialog" aria-modal="false" aria-labelledby="pp-title" aria-describedby="pp-desc">
      <style>{CSS}</style>
      <div className="pp-glow" aria-hidden />
      {deco && (
        <div className="pp-deco" aria-hidden>
          {DECO_SPOTS.map(([x, delay, size], i) => (
            <span key={i} style={{ left: `${x}%`, animationDelay: `${delay}s`, fontSize: size } as CSSProperties}>
              {deco}
            </span>
          ))}
        </div>
      )}
      <button type="button" className="pp-x" onClick={close} aria-label={`Close ${promo.eyebrow} offer`}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
          <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>

      <div className="pp-top">
        <span className="pp-eyebrow">
          <span className="pp-dot" aria-hidden />
          {promo.eyebrow}
        </span>
        <span className="pp-product">{productName}</span>
      </div>
      <h2 id="pp-title" className="pp-title">
        <span className="pp-big">{promo.percentOff}%</span>
        <span className="pp-off">off Pro</span>
      </h2>
      <p id="pp-desc" className="pp-desc">
        {promo.description}
      </p>

      <div className="pp-ticket">
        <div className="pp-ticket-l">
          <span className="pp-ticket-label">Coupon code</span>
          <span className="pp-code">{promo.code}</span>
        </div>
        <button type="button" className="pp-copy" onClick={copy} aria-live="polite">
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>

      <div className="pp-timer" aria-label={`Ends in ${left.d} days ${left.h} hours ${left.m} minutes`}>
        <span className="pp-timer-label">Ends in</span>
        {left.d > 0 && (
          <span className="pp-unit">
            <b>{left.d}</b>d
          </span>
        )}
        <span className="pp-unit">
          <b>{pad(left.h)}</b>h
        </span>
        <span className="pp-unit">
          <b>{pad(left.m)}</b>m
        </span>
        <span className="pp-unit">
          <b>{pad(left.s)}</b>s
        </span>
      </div>

      <a className="pp-cta" href={href}>
        Claim {promo.percentOff}% off
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
          <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </a>
      <p className="pp-fine">Code applied automatically at checkout</p>
    </div>
  );
}

// Plain scoped CSS (pp- prefix) so the popup looks the same on every site, whatever its theme or
// Tailwind setup. Each campaign theme only swaps the colour variables (and adds snow / sparkles).
const CSS = `
.pp-root{
  --pp-bg:radial-gradient(120% 90% at 100% 0%,#2a2111 0%,#121212 46%,#0a0a0a 100%);
  --pp-border:rgba(255,214,120,.22);--pp-glow:rgba(255,190,70,.28);
  --pp-accent:linear-gradient(180deg,#fff3c4 0%,#ffcf5a 45%,#f29b20 100%);
  --pp-eyebrow-bg:rgba(255,207,90,.12);--pp-eyebrow-fg:#ffd77a;--pp-dot:#ffcf5a;--pp-dot-ring:rgba(255,207,90,.6);
  --pp-ticket-border:rgba(255,207,90,.5);--pp-ticket-bg:rgba(255,207,90,.06);
  --pp-cta:linear-gradient(180deg,#ffd76e,#f5a524);--pp-cta-fg:#1a1205;--pp-cta-shadow:rgba(245,165,36,.75);--pp-focus:#ffcf5a;
  position:fixed;z-index:2147483000;right:20px;bottom:20px;width:340px;max-width:calc(100vw - 32px);box-sizing:border-box;
  padding:22px 22px 16px;border-radius:20px;overflow:hidden;color:#f5f3ee;font-family:inherit;line-height:1.4;text-align:left;
  background:var(--pp-bg);border:1px solid var(--pp-border);
  box-shadow:0 1px 0 rgba(255,255,255,.06) inset,0 24px 60px -18px rgba(0,0,0,.65),0 0 0 1px rgba(0,0,0,.4);
  animation:pp-in .42s cubic-bezier(.2,.9,.25,1.15) both}
.pp-root[data-theme="christmas"]{
  --pp-bg:radial-gradient(120% 90% at 100% 0%,#5a1220 0%,#1f0d12 45%,#0b1f16 100%);
  --pp-border:rgba(255,255,255,.18);--pp-glow:rgba(255,90,110,.3);
  --pp-accent:linear-gradient(180deg,#ffffff 0%,#ffd0d6 40%,#ff4d6a 100%);
  --pp-eyebrow-bg:rgba(255,90,110,.16);--pp-eyebrow-fg:#ffc2cb;--pp-dot:#4ade80;--pp-dot-ring:rgba(74,222,128,.6);
  --pp-ticket-border:rgba(255,255,255,.45);--pp-ticket-bg:rgba(255,255,255,.05);
  --pp-cta:linear-gradient(180deg,#f43f5e,#be123c);--pp-cta-fg:#fff;--pp-cta-shadow:rgba(225,29,72,.7);--pp-focus:#4ade80}
.pp-root[data-theme="new-year"]{
  --pp-bg:radial-gradient(120% 90% at 100% 0%,#2b1d5c 0%,#111432 48%,#070914 100%);
  --pp-border:rgba(255,221,140,.25);--pp-glow:rgba(170,130,255,.32);
  --pp-accent:linear-gradient(180deg,#fff7d6 0%,#ffd36e 45%,#ff9ad5 100%);
  --pp-eyebrow-bg:rgba(170,130,255,.16);--pp-eyebrow-fg:#d9c8ff;--pp-dot:#ffd36e;--pp-dot-ring:rgba(255,211,110,.6);
  --pp-ticket-border:rgba(255,211,110,.5);--pp-ticket-bg:rgba(255,211,110,.06);
  --pp-cta:linear-gradient(180deg,#ffe08a,#f2b33d);--pp-cta-fg:#1b1405;--pp-cta-shadow:rgba(242,179,61,.7);--pp-focus:#ffd36e}
.pp-root[data-theme="default"]{
  --pp-bg:radial-gradient(120% 90% at 100% 0%,#2a2a6b 0%,#14142b 48%,#0a0a16 100%);
  --pp-border:rgba(165,180,252,.25);--pp-glow:rgba(129,140,248,.32);
  --pp-accent:linear-gradient(180deg,#eef2ff 0%,#a5b4fc 50%,#818cf8 100%);
  --pp-eyebrow-bg:rgba(129,140,248,.16);--pp-eyebrow-fg:#c7d2fe;--pp-dot:#a5b4fc;--pp-dot-ring:rgba(165,180,252,.6);
  --pp-ticket-border:rgba(165,180,252,.5);--pp-ticket-bg:rgba(165,180,252,.06);
  --pp-cta:linear-gradient(180deg,#818cf8,#4f46e5);--pp-cta-fg:#fff;--pp-cta-shadow:rgba(79,70,229,.7);--pp-focus:#a5b4fc}
.pp-root *{box-sizing:border-box}
.pp-leave{animation:pp-out .22s ease-in both}
.pp-glow{position:absolute;inset:-40% -30% auto auto;width:260px;height:260px;pointer-events:none;background:radial-gradient(circle,var(--pp-glow),transparent 65%);filter:blur(6px)}
.pp-deco{position:absolute;inset:0;pointer-events:none;overflow:hidden;opacity:.55}
.pp-deco span{position:absolute;top:-16px;color:rgba(255,255,255,.55);animation:pp-fall 7s linear infinite}
.pp-root[data-theme="new-year"] .pp-deco span{top:auto;animation:pp-twinkle 2.6s ease-in-out infinite;color:#ffe3a1}
.pp-root[data-theme="new-year"] .pp-deco span:nth-child(odd){top:1%}
.pp-root[data-theme="new-year"] .pp-deco span:nth-child(even){bottom:1%}
.pp-root[data-theme="new-year"] .pp-deco span:nth-child(even):nth-child(n+6){top:16%;bottom:auto}
.pp-x{position:absolute;z-index:1;top:12px;right:12px;display:grid;place-items:center;width:30px;height:30px;border-radius:999px;border:0;background:rgba(255,255,255,.08);color:#cfcabf;cursor:pointer;transition:background .15s,color .15s}
.pp-x:hover{background:rgba(255,255,255,.16);color:#fff}
.pp-x:focus-visible,.pp-copy:focus-visible,.pp-cta:focus-visible{outline:2px solid var(--pp-focus);outline-offset:2px}
.pp-top{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:7px 10px;padding-right:30px}
.pp-product{color:#c4bfb5;font-size:12px;font-weight:700;letter-spacing:.04em}
.pp-eyebrow{display:inline-flex;align-items:center;gap:8px;padding:5px 10px;border-radius:999px;background:var(--pp-eyebrow-bg);color:var(--pp-eyebrow-fg);font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}
.pp-dot{width:7px;height:7px;border-radius:999px;background:var(--pp-dot);animation:pp-pulse 1.8s infinite}
.pp-title{position:relative;margin:14px 0 4px;display:flex;align-items:baseline;gap:10px;font-weight:800;letter-spacing:-.03em}
.pp-big{font-size:56px;line-height:.95;background:var(--pp-accent);-webkit-background-clip:text;background-clip:text;color:transparent}
.pp-off{font-size:22px;color:#fff}
.pp-desc{position:relative;margin:0 0 14px;font-size:13.5px;color:#c4bfb5}
.pp-ticket{position:relative;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 10px 10px 14px;border-radius:12px;border:1.5px dashed var(--pp-ticket-border);background:var(--pp-ticket-bg)}
.pp-ticket-l{display:flex;flex-direction:column;gap:1px}
.pp-ticket-label{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:#a29d92}
.pp-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:20px;font-weight:800;letter-spacing:.14em;color:#fff}
.pp-copy{flex:none;padding:8px 14px;border-radius:9px;border:0;background:rgba(255,255,255,.1);color:#fff;font:inherit;font-size:13px;font-weight:700;cursor:pointer;transition:background .15s}
.pp-copy:hover{background:rgba(255,255,255,.18)}
.pp-timer{position:relative;display:flex;align-items:center;gap:6px;margin:12px 0 14px;font-size:12px;color:#a29d92}
.pp-timer-label{margin-right:2px}
.pp-unit{padding:3px 7px;border-radius:7px;background:rgba(255,255,255,.07);color:#d9d4c9}
.pp-unit b{font-variant-numeric:tabular-nums;color:#fff;font-weight:700;margin-right:1px}
.pp-cta{position:relative;display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:13px 16px;border-radius:12px;background:var(--pp-cta);color:var(--pp-cta-fg) !important;font-size:15px;font-weight:800;text-decoration:none !important;box-shadow:0 10px 24px -10px var(--pp-cta-shadow),0 1px 0 rgba(255,255,255,.4) inset;transition:transform .15s,filter .15s}
.pp-cta:hover{filter:brightness(1.06);transform:translateY(-1px)}
.pp-cta:active{transform:translateY(0)}
.pp-fine{position:relative;margin:10px 0 0;text-align:center;font-size:11px;color:#8a857b}
@keyframes pp-in{from{opacity:0;transform:translateY(24px) scale(.96)}to{opacity:1;transform:none}}
@keyframes pp-out{to{opacity:0;transform:translateY(16px) scale(.98)}}
@keyframes pp-pulse{0%{box-shadow:0 0 0 0 var(--pp-dot-ring)}70%{box-shadow:0 0 0 8px transparent}100%{box-shadow:0 0 0 0 transparent}}
@keyframes pp-fall{0%{transform:translateY(0) rotate(0);opacity:0}10%{opacity:1}100%{transform:translateY(440px) rotate(160deg);opacity:0}}
@keyframes pp-twinkle{0%,100%{opacity:0;transform:scale(.6)}50%{opacity:.8;transform:scale(1.1)}}
@media (max-width:480px){.pp-root{left:16px;right:16px;bottom:16px;width:auto;max-width:none;padding:20px 18px 14px}.pp-big{font-size:48px}}
@media (prefers-reduced-motion:reduce){.pp-root,.pp-leave,.pp-dot,.pp-deco span{animation:none}.pp-deco{display:none}}
`;
