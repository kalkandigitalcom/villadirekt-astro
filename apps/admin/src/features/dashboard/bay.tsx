import { useEffect, useRef } from "react";
import type { Coast } from "../../components/auth-coast.ts";
import { useTheme } from "../../lib/theme.ts";

const prefersStill = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Giriş ekranındaki koyun devamı. Burada ışık veridir: `occupied` kadar villa yanar (bu gece konaklayan onaylı
 * rezervasyonlar). Dekoratiftir; sayı yanında yazıyla da verilir. Tüm gün açık kalan ekranda 30 kare/sn yeter.
 */
export function Bay({ occupied }: { occupied: number | null }) {
  const host = useRef<HTMLDivElement>(null);
  const coast = useRef<{ c: Coast; lightsFor: (n: number) => number } | null>(null);
  const day = useTheme().resolved === "light" ? 1 : 0;
  const latest = useRef({ day, occupied });
  latest.current = { day, occupied };

  useEffect(() => {
    const el = host.current;
    if (!el || typeof WebGL2RenderingContext === "undefined") return;
    let gone = false;
    const canvas = document.createElement("canvas");
    void import("../../components/auth-coast.ts").then(({ mountCoast, lightsFor }) => {
      if (gone) return;
      el.append(canvas);
      const c = mountCoast(canvas, {
        day: latest.current.day,
        lights: lightsFor(latest.current.occupied ?? 0),
        still: prefersStill(),
        fps: 30,
      });
      if (!c) return canvas.remove();
      coast.current = { c, lightsFor };
      requestAnimationFrame(() => el.classList.add("is-ready"));
    });
    return () => {
      gone = true;
      coast.current?.c.destroy();
      coast.current = null;
      canvas.remove();
    };
  }, []);
  useEffect(() => coast.current?.c.setDay(day), [day]);
  useEffect(() => {
    const s = coast.current;
    s?.c.setLights(s.lightsFor(occupied ?? 0));
  }, [occupied]);

  return <div className="dh-bay" ref={host} aria-hidden />;
}
