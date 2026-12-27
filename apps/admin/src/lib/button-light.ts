/**
 * Düğme ışığı (buttons.css): imlecin düğmedeki yeri `--mx/--my` ile ışığa verilir; basınca dokunulan noktadan ışık
 * yayılır. Tek dinleyici bütün `.btn` öğelerine yeter (düğme ve düğme görünümlü bağlantı). Klavyede ortadan yayılır.
 */
const target = (e: Event) =>
  (e.target as Element | null)?.closest?.<HTMLElement>(".btn:not(:disabled)") ?? null;

export function initButtonLight(doc: Document = document) {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let frame = 0;
  doc.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse" || frame) return;
      const el = target(e);
      if (!el) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${Math.round(e.clientX - box.left)}px`);
        el.style.setProperty("--my", `${Math.round(e.clientY - box.top)}px`);
      });
    },
    { passive: true },
  );
  const spread = (el: HTMLElement, x: number, y: number) => {
    if (still?.matches || typeof el.animate !== "function") return;
    const { width, height } = el.getBoundingClientRect();
    el.style.setProperty("--px", `${Math.round(x)}px`);
    el.style.setProperty("--py", `${Math.round(y)}px`);
    // Daire (20 px) en uzak köşeyi geçecek kadar büyür.
    const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) / 10;
    el.animate(
      [
        { transform: "scale(0)", opacity: 1 },
        { transform: `scale(${reach.toFixed(2)})`, opacity: 0 },
      ],
      { duration: 620, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", pseudoElement: "::after" },
    );
  };
  doc.addEventListener(
    "pointerdown",
    (e) => {
      const el = target(e);
      if (!el) return;
      const box = el.getBoundingClientRect();
      spread(el, e.clientX - box.left, e.clientY - box.top);
    },
    { passive: true },
  );
  doc.addEventListener("keydown", (e) => {
    const el = target(e);
    if (!el || e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
    spread(el, el.offsetWidth / 2, el.offsetHeight / 2);
  });
}
