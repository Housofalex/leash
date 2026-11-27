"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Leash3D, { loadLeashCanvas, usePrefersReducedMotion } from "../Leash3D";
import type { LeashEvent } from "../LeashVisual";
import { CHAPTERS, PAY_CHAPTER, SNAP_CHAPTER } from "./chapters";
import Loader from "./Loader";

const N = CHAPTERS.length;
const LAST = N - 1;
const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/**
 * Scroll-driven film. A tall track scrolls behind a sticky 3D stage; each viewport
 * height of scrolling is one chapter. Autoplay is programmatic scrolling over the same
 * track, so manual scrolling and autoplay always agree on the current chapter.
 */
export default function IntroExperience() {
  const reduced = usePrefersReducedMotion();
  const track = useRef<HTMLElement>(null);
  const [loadTarget, setLoadTarget] = useState(8);
  const [loaderGone, setLoaderGone] = useState(false);
  const [chapter, setChapter] = useState(0);
  const [autoplay, setAutoplay] = useState(false);
  const [started, setStarted] = useState(false);
  const [event, setEvent] = useState<LeashEvent | null>(null);
  const [paid, setPaid] = useState(0);
  const auto = useRef({ on: false, raf: 0, timer: 0 as ReturnType<typeof setTimeout> | 0, ignoreUntil: 0, touchY: 0 });

  useEffect(() => {
    loadLeashCanvas().then(() => setLoadTarget((t) => Math.max(t, 72))).catch(() => setLoadTarget(100));
    // Finish loading after 8 s regardless, so slow devices are not left waiting.
    const cap = setTimeout(() => setLoadTarget(100), 8000);
    return () => clearTimeout(cap);
  }, []);

  const unit = () => (track.current ? track.current.offsetHeight / N : window.innerHeight);
  const chapterTop = (i: number) => (track.current ? track.current.offsetTop : 0) + i * unit();

  useEffect(() => {
    const onScroll = () => {
      if (!track.current) return;
      const p = (window.scrollY - track.current.offsetTop) / unit();
      setChapter(Math.max(0, Math.min(LAST, Math.round(p))));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); };
  }, []);

  // Story beats tied to chapters: payments, then the snap.
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (chapter === PAY_CHAPTER) {
      timers.push(setTimeout(() => setPaid(0), 0));
      [700, 2300, 3900].forEach((ms, i) => timers.push(setTimeout(() => {
        setPaid(i + 1);
        setEvent({ id: Date.now(), kind: "pay" });
      }, ms)));
    }
    if (chapter > PAY_CHAPTER) timers.push(setTimeout(() => setPaid(3), 0));
    if (chapter === SNAP_CHAPTER) timers.push(setTimeout(() => setEvent({ id: Date.now(), kind: "block" }), 350));
    return () => timers.forEach(clearTimeout);
  }, [chapter]);

  const stop = useCallback(() => {
    const a = auto.current;
    a.on = false;
    cancelAnimationFrame(a.raf);
    if (a.timer) clearTimeout(a.timer);
    setAutoplay(false);
  }, []);

  const scrollToY = (y: number, ms: number) => new Promise<boolean>((resolve) => {
    const from = window.scrollY;
    const t0 = performance.now();
    const step = (now: number) => {
      if (!auto.current.on) return resolve(false);
      const u = Math.min(1, (now - t0) / ms);
      window.scrollTo(0, from + (y - from) * easeInOut(u));
      if (u < 1) auto.current.raf = requestAnimationFrame(step);
      else resolve(true);
    };
    auto.current.raf = requestAnimationFrame(step);
  });

  const wait = (ms: number) => new Promise<boolean>((resolve) => {
    auto.current.timer = setTimeout(() => resolve(auto.current.on), ms);
  });

  const play = useCallback(async () => {
    setStarted(true);
    if (reduced) {
      window.scrollTo(0, chapterTop(1));
      return;
    }
    const a = auto.current;
    if (a.on) return;
    a.on = true;
    a.ignoreUntil = performance.now() + 450;
    setAutoplay(true);
    const from = track.current ? Math.round((window.scrollY - track.current.offsetTop) / unit()) : 0;
    for (let i = Math.max(1, from + 1); i <= LAST; i++) {
      if (!(await scrollToY(chapterTop(i), 1700))) return;
      if (i === LAST) break;
      if (!(await wait(CHAPTERS[i].hold))) return;
    }
    stop();
  }, [reduced, stop]); // eslint-disable-line react-hooks/exhaustive-deps

  const skip = () => {
    stop();
    setStarted(true);
    window.scrollTo(0, chapterTop(LAST));
  };

  // Input handling: scrolling down at the start begins the film; any click, key,
  // touch or scroll-up during autoplay hands control back to the visitor.
  useEffect(() => {
    const atStart = () => track.current && window.scrollY < chapterTop(0) + unit() * 0.4;
    const onWheel = (e: WheelEvent) => {
      if (auto.current.on) {
        if (e.deltaY < 0) stop();
        else e.preventDefault();
        return;
      }
      if (!started && !reduced && e.deltaY > 0 && atStart()) {
        e.preventDefault();
        play();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (auto.current.on) { stop(); return; }
      if (!started && atStart() && [" ", "ArrowDown", "PageDown"].includes(e.key) && document.activeElement === document.body) {
        e.preventDefault();
        play();
      }
    };
    const onPointer = () => {
      if (auto.current.on && performance.now() > auto.current.ignoreUntil) stop();
    };
    const onTouchStart = (e: TouchEvent) => {
      auto.current.touchY = e.touches[0]?.clientY ?? 0;
      if (auto.current.on && performance.now() > auto.current.ignoreUntil) stop();
    };
    const onTouchEnd = (e: TouchEvent) => {
      const dy = auto.current.touchY - (e.changedTouches[0]?.clientY ?? 0);
      if (!started && !reduced && dy > 30 && atStart()) play();
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [started, reduced, play, stop]); // eslint-disable-line react-hooks/exhaustive-deps

  const c = CHAPTERS[chapter];
  const tension = chapter < PAY_CHAPTER ? 0 : chapter === PAY_CHAPTER ? paid * 0.27 : 0.81;
  const snapped = chapter === SNAP_CHAPTER;

  return (
    <>
      {!loaderGone && <Loader target={loadTarget} onDone={() => setLoaderGone(true)} />}

      <section ref={track} style={{ height: `${N * 100}vh` }} className="relative" aria-label="Leash intro">
        <div className="sticky top-0 h-[100svh] overflow-hidden">
          <div className="aurora grid-texture pointer-events-none absolute inset-0" />
          {snapped && <div className="pointer-events-none absolute inset-0 animate-[pulse_1.2s_ease-out_1] bg-[radial-gradient(60%_60%_at_50%_50%,transparent,rgb(255_77_106/0.22))]" />}

          <Leash3D
            className="absolute inset-0"
            label={`Intro scene: ${c.title}`}
            tension={tension}
            event={event}
            attached={c.attached}
            rules={c.rules}
            checker={c.checker}
            drift={c.drift}
            alarm={c.alarm}
            shot={c.shot}
            onReady={() => setLoadTarget(100)}
          />

          {/* Story text */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-night via-night/70 to-transparent px-5 pb-24 pt-32 sm:px-10 sm:pb-16">
            <div key={chapter} className="mx-auto max-w-7xl" aria-live="polite">
              <p className="rise-in tabular font-mono text-xs text-muted">{String(chapter + 1).padStart(2, "0")} / {String(N).padStart(2, "0")}</p>
              <h1 className={`rise-in mt-3 max-w-4xl text-[2.15rem] font-semibold leading-[1.04] tracking-tight sm:text-6xl lg:text-7xl ${snapped ? "text-danger" : "text-fg"}`}
                style={{ animationDelay: "80ms" }}>
                {chapter === 0 ? <>Your wallet.<br /><span className="text-gradient">On a leash.</span></> : c.title}
              </h1>
              {c.sub && <p className="rise-in mt-4 max-w-2xl text-base text-muted sm:text-xl" style={{ animationDelay: "260ms" }}>{c.sub}</p>}

              {chapter === PAY_CHAPTER && (
                <p className="rise-in tabular mt-5 font-mono text-sm text-green" style={{ animationDelay: "400ms" }}>
                  {(paid * 0.0267).toFixed(2)} of 0.10 SOL spent in the last 24 hours
                </p>
              )}

              {chapter === 0 && (
                <div className="rise-in pointer-events-auto mt-8 flex flex-wrap items-center gap-4" style={{ animationDelay: "420ms" }}>
                  <button onClick={play} className="h-12 rounded-full bg-gradient-sol px-7 font-medium text-night transition-transform hover:scale-[1.03]">
                    Start
                  </button>
                  <span className="text-sm text-muted">{reduced ? "or scroll through it at your own pace" : "or just scroll"}</span>
                </div>
              )}

              {chapter === LAST && (
                <div className="rise-in pointer-events-auto mt-8 flex flex-wrap items-center gap-3" style={{ animationDelay: "420ms" }}>
                  <Link href="/app" className="inline-flex h-12 items-center rounded-full bg-gradient-sol px-7 font-medium text-night">Open the app</Link>
                  <Link href="/how-to-use" className="inline-flex h-12 items-center rounded-full border border-line bg-night/40 px-6 text-fg backdrop-blur hover:border-muted">How to use</Link>
                </div>
              )}
            </div>
          </div>

          {/* Progress + controls */}
          <ol className="absolute right-4 top-1/2 hidden -translate-y-1/2 flex-col gap-2 sm:flex" aria-hidden="true">
            {CHAPTERS.map((_, i) => (
              <li key={i} className={`h-6 w-0.5 rounded-full transition-colors ${i <= chapter ? "bg-gradient-sol" : "bg-line"}`} />
            ))}
          </ol>
          <div className="absolute bottom-5 right-4 flex items-center gap-3 sm:bottom-6 sm:right-8">
            {autoplay && <span className="hidden text-xs text-muted sm:inline">Playing. Scroll up, click or press any key to take over.</span>}
            {chapter < LAST && (
              <button onClick={skip} className="h-10 rounded-full border border-line bg-night/60 px-4 text-sm text-fg backdrop-blur hover:border-muted">
                Skip intro
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
