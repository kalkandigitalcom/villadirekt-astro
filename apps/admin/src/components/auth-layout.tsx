import { useCallback, useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { useTheme } from "../lib/theme.ts";
import type { Coast } from "./auth-coast.ts";
import { BrandMark } from "./brand-mark.tsx";
import { ThemeSwitcher } from "./theme-switcher.tsx";
import "../auth.css";

/** Açık olan sahne (en çok bir oturum dışı ekran vardır). */
let activeCoast: Coast | null = null;
/** Giriş başarılı: kamera villalara yaklaşır, sonra panel açılır. Sahne yoksa beklemez. */
export function playEntrance(): Promise<void> {
  if (!activeCoast) return Promise.resolve();
  document.querySelector(".auth-scene")?.classList.add("is-entering");
  return activeCoast.enter();
}

const prefersStill = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Oturum dışı ekranların ortak sahnesi (giriş, davet, şifremi unuttum, şifre yenileme): tam ekran Kalkan koyu,
 * solda form. Sahne ayrı parçada iner (form onu beklemez) ve dekoratiftir. `progress` villalarda yanan ışık
 * oranıdır: form ilerledikçe koy aydınlanır.
 */
export function AuthLayout({
  title,
  lead,
  step,
  progress = 0.55,
  children,
}: {
  title: string;
  lead?: ReactNode;
  /** Çok adımlı akışlarda (giriş → doğrulama) konum göstergesi. */
  step?: { current: number; labels: string[] } | undefined;
  progress?: number;
  children: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const coast = useRef<Coast | null>(null);
  const day = useTheme().resolved === "light" ? 1 : 0;
  const latest = useRef({ day, progress });
  latest.current = { day, progress };

  useEffect(() => {
    let gone = false;
    const el = host.current;
    if (!el || typeof WebGL2RenderingContext === "undefined") return;
    const canvas = document.createElement("canvas");
    void import("./auth-coast.ts").then(({ mountCoast }) => {
      if (gone) return;
      el.append(canvas);
      const c = mountCoast(canvas, {
        day: latest.current.day,
        lights: latest.current.progress,
        still: prefersStill(),
      });
      if (!c) return canvas.remove();
      coast.current = activeCoast = c;
      requestAnimationFrame(() => el.classList.add("is-ready"));
    });
    return () => {
      gone = true;
      coast.current?.destroy();
      coast.current = activeCoast = null;
      canvas.remove();
    };
  }, []);
  useEffect(() => coast.current?.setDay(day), [day]);
  useEffect(() => coast.current?.setLights(progress), [progress]);

  const onPointerMove = useCallback((e: PointerEvent) => {
    if (e.pointerType === "mouse")
      coast.current?.setPointer(
        (e.clientX / window.innerWidth) * 2 - 1,
        1 - (e.clientY / window.innerHeight) * 2,
      );
  }, []);

  return (
    <div className="auth-scene" onPointerMove={onPointerMove}>
      <div className="auth-bg" ref={host} aria-hidden />

      <header className="auth-top">
        <span className="auth-brand">
          <BrandMark />
        </span>
        <ThemeSwitcher />
      </header>

      <main className="auth-main" id="main">
        <div className="auth-panel">
          {step ? (
            <ol className="auth-steps" aria-label="Giriş adımları">
              {step.labels.map((l, i) => (
                <li
                  key={l}
                  className={i < step.current ? "done" : i === step.current ? "now" : ""}
                  aria-current={i === step.current ? "step" : undefined}
                >
                  {l}
                </li>
              ))}
            </ol>
          ) : null}
          <div className="auth-head">
            <h1>{title}</h1>
            {lead ? <p className="auth-sub">{lead}</p> : null}
          </div>
          {children}
        </div>
      </main>

      <footer className="auth-foot">
        <span>Kıyıdaki her villa, tek bir ekranda.</span>
        <a href="https://kalkandigital.com" target="_blank" rel="noopener">
          kalkandigital.com
        </a>
      </footer>
    </div>
  );
}

/** Kilit simgeli bilgi notu (ör. iki adımlı doğrulama hatırlatması). */
export function AuthNote({ children }: { children: ReactNode }) {
  return (
    <div className="auth-note">
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden
        focusable={false}
      >
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </svg>
      <span>{children}</span>
    </div>
  );
}
