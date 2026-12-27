import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { NavIcon } from "../../components/nav-icons.tsx";
import { post } from "../../lib/api.ts";
import { timeAgo } from "../dashboard/data.ts";
import {
  chime,
  describe,
  NOTIFICATIONS_KEY,
  setSound,
  soundOn,
  type NotificationItem,
  type Notifications,
} from "./data.ts";

const short = (n: number) => (n > 99 ? "99+" : String(n));
const CARD_MS = 12_000;

/**
 * Üst çubuktaki zil: son zil açılışından sonraki bildirim sayısı, açılınca liste. Yeni kayıt gelince köşede tıklanabilir
 * kutu ve (kapatılmadıysa) kısa ses çıkar; sekme başlığında da sayı görünür.
 */
export function NotificationBell({ data }: { data: Notifications | undefined }) {
  const qc = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const [sound, setSoundState] = useState(soundOn);
  /** Açılış anındaki görülme zamanı: açıkken yeniler işaretli kalır. */
  const [mark, setMark] = useState("");
  const [cards, setCards] = useState<NotificationItem[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const known = useRef<Set<string> | null>(null);
  const id = useId();
  const items = data?.items ?? [];
  const unseen = data?.unseen ?? 0;

  // Sayfa değişince menü sayıları tazelenir (ör. mesaj okundu) ve liste kapanır.
  useEffect(() => {
    setOpen(false);
    void qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
  }, [pathname, qc]);

  // Yeni gelenler: ilk yüklemedekiler sayılmaz.
  useEffect(() => {
    if (!data) return;
    const before = known.current;
    known.current = new Set([...(before ?? []), ...data.items.map((x) => x.id)]);
    if (!before) return;
    const fresh = data.items.filter((x) => !before.has(x.id) && x.at > data.seenAt);
    if (!fresh.length) return;
    setCards((c) => [...fresh.slice(0, 3), ...c].slice(0, 3));
    if (soundOn()) chime();
    // Açık listeler yeni kaydı göstersin.
    for (const key of ["reservations", "inquiries", "reviews", "dashboard"])
      void qc.invalidateQueries({ queryKey: [key] });
  }, [data, qc]);
  useEffect(() => {
    if (!cards.length) return;
    const timer = setTimeout(() => setCards((c) => c.slice(0, -1)), CARD_MS);
    return () => clearTimeout(timer);
  }, [cards]);

  // Sekme başlığı: "(3) Yönetim Paneli"
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\) /, "");
    document.title = unseen ? `(${short(unseen)}) ${base}` : base;
  }, [unseen, pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    if (open) return setOpen(false);
    setMark(data?.seenAt ?? "");
    setOpen(true);
    setCards([]);
    if (!data || !unseen) return;
    // Yoldaki yoklama eski sayıyı geri yazmasın: önce o durur.
    void qc
      .cancelQueries({ queryKey: NOTIFICATIONS_KEY })
      .then(() =>
        qc.setQueryData<Notifications>(
          NOTIFICATIONS_KEY,
          (d) => d && { ...d, unseen: 0, seenAt: data.asOf },
        ),
      );
    // Yazılamazsa sonraki yoklamada sayı geri gelir.
    void post("/notifications/seen", { until: data.asOf }).catch(() => undefined);
  };

  const row = (x: NotificationItem) => {
    const d = describe(x);
    return (
      <>
        <span className={`nt-icon nt-${x.kind}`} aria-hidden>
          <NavIcon name={d.icon} size={18} />
        </span>
        <span className="nt-text">
          <strong>{d.title}</strong>
          {d.detail ? <span>{d.detail}</span> : null}
          <time dateTime={x.at}>{timeAgo(x.at)}</time>
        </span>
      </>
    );
  };

  return (
    <div className="nt" ref={root}>
      <button
        ref={button}
        type="button"
        className={`icon-btn nt-bell ${unseen ? "has-new" : ""}`}
        aria-label={unseen ? `Bildirimler, ${unseen} yeni` : "Bildirimler"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={toggle}
      >
        <NavIcon name="bell" size={20} />
        {unseen ? (
          <span className="nt-count" key={unseen} aria-hidden>
            {short(unseen)}
          </span>
        ) : null}
      </button>
      {open ? (
        <section className="nt-pop" id={id} aria-label="Bildirimler">
          <header>
            <h2>Bildirimler</h2>
            <button
              type="button"
              className="nt-sound"
              aria-pressed={sound}
              onClick={() => {
                setSound(!sound);
                setSoundState(!sound);
                if (!sound) chime();
              }}
            >
              <NavIcon name={sound ? "sound" : "mute"} size={16} />
              {sound ? "Ses açık" : "Ses kapalı"}
            </button>
          </header>
          {items.length ? (
            <ul>
              {items.map((x) => (
                <li key={x.id} className={x.at > mark ? "is-new" : undefined}>
                  <Link to={describe(x).to as "/"} onClick={() => setOpen(false)}>
                    {row(x)}
                    {x.at > mark ? <span className="sr-only"> (yeni)</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="nt-empty">
              Son 30 günde bildirim yok. Yeni talep, mesaj veya yorum gelince burada görünür.
            </p>
          )}
        </section>
      ) : null}
      <div className="nt-cards" role="status">
        {cards.map((x) => (
          <div key={x.id} className="nt-card">
            <Link
              to={describe(x).to as "/"}
              onClick={() => setCards((c) => c.filter((y) => y.id !== x.id))}
            >
              {row(x)}
            </Link>
            <button
              type="button"
              aria-label="Kapat"
              onClick={() => setCards((c) => c.filter((y) => y.id !== x.id))}
            >
              <NavIcon name="close" size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
