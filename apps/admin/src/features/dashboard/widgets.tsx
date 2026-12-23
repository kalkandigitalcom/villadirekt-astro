import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../components/icon.tsx";

/* Panel yapı taşları: KPI kartı, sayı animasyonu, halka gösterge, bölüm kartı, boş durum. */

const reduceMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sayıyı 0'dan hedefe kısa sürede sayar (yalnız ilk gösterimde; "hareketi azalt"ta doğrudan değer). */
export function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(() => (reduceMotion() ? target : 0));
  const from = useRef(0);
  useEffect(() => {
    if (reduceMotion() || typeof requestAnimationFrame !== "function") {
      setV(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const e = 1 - (1 - p) ** 3;
      setV(Math.round(a + (target - a) * e));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export function CountUp({ value, format }: { value: number; format?: (n: number) => string }) {
  const v = useCountUp(value);
  return (
    <>
      <span aria-hidden>{format ? format(v) : v.toLocaleString("tr-TR")}</span>
      <span className="sr-only">{format ? format(value) : value.toLocaleString("tr-TR")}</span>
    </>
  );
}

export type Accent = "blue" | "teal" | "orange" | "violet";

export function Kpi({
  label,
  value,
  format,
  sub,
  to,
  search,
  accent,
  icon,
  alert,
  action,
  delay = 0,
}: {
  label: string;
  value: number;
  format?: (n: number) => string;
  sub?: ReactNode;
  to?: string;
  search?: Record<string, string>;
  accent: Accent;
  icon: ReactNode;
  alert?: { tone: "warn" | "danger"; text: string } | null;
  /** Kart bağlantı değilken sağ üstte gösterilen bağlantı (iç içe bağlantı olmasın diye). */
  action?: ReactNode;
  delay?: number;
}) {
  const body = (
    <>
      <div className="kpi-top">
        <span className={`kpi-icon kpi-${accent}`} aria-hidden>
          {icon}
        </span>
        <span className="kpi-label">{label}</span>
        {action && !to ? <span className="kpi-action">{action}</span> : null}
      </div>
      <div className="kpi-value">
        <CountUp value={value} {...(format ? { format } : {})} />
      </div>
      {sub ? <div className="kpi-sub">{sub}</div> : null}
      {alert ? <span className={`kpi-alert kpi-alert-${alert.tone}`}>{alert.text}</span> : null}
      <span className={`kpi-glow kpi-${accent}`} aria-hidden />
    </>
  );
  const style = { animationDelay: `${delay}ms` };
  return to ? (
    <Link to={to as "/"} search={search as never} className="kpi dash-in" style={style}>
      {body}
    </Link>
  ) : (
    <div className="kpi dash-in" style={style}>
      {body}
    </div>
  );
}

/** Halka gösterge (0–1). Değer yoksa yalnız iz. */
export function Ring({
  value,
  size = 132,
  label,
  children,
}: {
  value: number | null;
  size?: number;
  label: string;
  children?: ReactNode;
}) {
  const r = (size - 14) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <defs>
          <linearGradient id="kd-ring" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="var(--kd-series-1)" />
            <stop offset="1" stopColor="var(--kd-series-2)" />
          </linearGradient>
        </defs>
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} />
        {value !== null ? (
          <circle
            className="ring-value"
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke="url(#kd-ring)"
            strokeDasharray={`${c} ${c}`}
            style={{
              ["--ring-off" as string]: `${c * (1 - value)}`,
              ["--ring-c" as string]: `${c}`,
            }}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  );
}

export function Panel({
  title,
  sub,
  action,
  children,
  className,
  delay = 0,
}: {
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <section
      className={`card dash-panel dash-in ${className ?? ""}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <header className="dash-panel-head">
        <div>
          <h2>{title}</h2>
          {sub ? <p className="dash-panel-sub">{sub}</p> : null}
        </div>
        {action ? <div className="dash-panel-action">{action}</div> : null}
      </header>
      <div className="dash-panel-body">{children}</div>
    </section>
  );
}

/** Panel içi boş durum: simge + başlık + açıklama (sahte veri yerine). */
export function DashEmpty({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="dash-empty">
      <span className="dash-empty-icon" aria-hidden>
        {icon}
      </span>
      <p className="dash-empty-title">{title}</p>
      {children ? <p className="dash-empty-text">{children}</p> : null}
    </div>
  );
}

export function MoreLink({
  to,
  search,
  children,
}: {
  to: string;
  search?: Record<string, string>;
  children: ReactNode;
}) {
  return (
    <Link to={to as "/"} search={search as never} className="dash-more">
      {children} <Icon name="arrow-right" size={14} />
    </Link>
  );
}

/* Küçük çizgi simgeler (kütüphane yok) */
const I = (d: string) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
    focusable={false}
  >
    <path d={d} />
  </svg>
);
export const Icons = {
  calendar: I(
    "M7 2v4M17 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  ),
  money: I("M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"),
  villa: I("M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6"),
  inbox: I("M4 4h16v12H8l-4 4zM8 9h8M8 12h5"),
  arrival: I("M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"),
  departure: I("M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"),
  clock: I("M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2"),
  chart: I("M3 3v18h18M7 15l4-4 3 3 6-6"),
  activity: I("M3 12h4l3-8 4 16 3-8h4"),
  pulse: I("M22 12h-4l-3 9L9 3l-3 9H2"),
  mail: I("M3 6l9 6 9-6M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"),
  job: I("M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01"),
  shield: I("M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4"),
  plus: I("M12 5v14M5 12h14"),
  list: I("M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"),
};
