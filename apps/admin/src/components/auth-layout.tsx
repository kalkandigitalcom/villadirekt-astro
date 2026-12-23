import type { ReactNode } from "react";
import { BrandMark } from "./brand-mark.tsx";
import { ThemeSwitcher } from "./theme-switcher.tsx";

/**
 * Oturum dışı ekranların ortak sahnesi (giriş, davet, şifremi unuttum, şifre yenileme) — T0'da onaylanan
 * Kalkan Digital düzeni: solda tanıtım, sağda cam form kartı; dar ekranda yalnız kart.
 *
 * Performans: arka plan "aurora"ları filtre/karışım modu kullanmayan yumuşak radyal gradyanlardır ve yalnız
 * `transform` ile hareket eder (GPU katmanı, yeniden boyama yok). Kontur çizgileri tek SVG'dedir. Tümü
 * dekoratiftir (aria-hidden) ve "hareketi azalt" ayarında durur.
 */
export function AuthLayout({
  title,
  lead,
  step,
  children,
}: {
  title: string;
  lead?: ReactNode;
  /** Çok adımlı akışlarda (giriş → doğrulama) konum göstergesi. */
  step?: { current: number; labels: string[] } | undefined;
  children: ReactNode;
}) {
  return (
    <div className="auth-scene">
      <div className="auth-bg" aria-hidden>
        <span className="aur aur-1" />
        <span className="aur aur-2" />
        <span className="aur aur-3" />
        <svg className="auth-contour" viewBox="0 0 1440 900" preserveAspectRatio="none">
          <defs>
            <linearGradient id="kd-contour" x1="0" x2="1">
              <stop offset="0" stopColor="#2F6BFF" />
              <stop offset=".6" stopColor="#14C8C1" />
              <stop offset="1" stopColor="#FF7A1A" stopOpacity=".6" />
            </linearGradient>
          </defs>
          <path d="M-20 640 C 180 600 300 700 520 660 S 900 560 1120 620 S 1380 700 1460 660" />
          <path d="M-20 690 C 200 650 320 750 540 712 S 920 612 1140 672 S 1400 752 1460 712" />
          <path d="M-20 742 C 220 702 340 802 560 764 S 940 664 1160 724 S 1420 804 1460 764" />
          <path d="M-20 796 C 240 756 360 856 580 818 S 960 718 1180 778 S 1440 858 1460 818" />
        </svg>
        <span className="auth-grain" />
      </div>

      <header className="auth-top">
        <span className="auth-brand rise">
          <BrandMark />
        </span>
        <div className="rise">
          <ThemeSwitcher />
        </div>
      </header>

      <main className="auth-main" id="main">
        <section className="auth-hero">
          <span className="auth-chip rise d1">
            <span className="dot pulse" />
            Kalkan · Kaş · Üzümlü — yönetim merkezi
          </span>
          <p className="auth-headline rise d2">
            Kıyıdaki her villa,
            <br />
            <span className="auth-gradient">tek bir ekranda.</span>
          </p>
          <p className="auth-lead rise d3">
            Rezervasyonlar, takvimler, fiyatlar ve misafir talepleri — Kalkan Digital&apos;in
            yönetim panelinde, gece ya da gündüz.
          </p>
          <div className="auth-chips rise d4">
            <span className="auth-chip">
              <span className="dot dot-blue" />
              Rezervasyon akışı
            </span>
            <span className="auth-chip">
              <span className="dot dot-teal" />
              Takvim senkronu
            </span>
            <span className="auth-chip">
              <span className="dot dot-orange" />
              Finans ve komisyon
            </span>
          </div>
        </section>

        <div className="auth-panel rise d2">
          {step ? (
            <ol className="auth-steps" aria-label="Giriş adımları">
              {step.labels.map((l, i) => (
                <li
                  key={l}
                  className={i < step.current ? "done" : i === step.current ? "now" : ""}
                  aria-current={i === step.current ? "step" : undefined}
                >
                  <span className="auth-step-n">{i + 1}</span>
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

      <footer className="auth-foot">© Kalkan Digital · Kaş / Antalya</footer>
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
