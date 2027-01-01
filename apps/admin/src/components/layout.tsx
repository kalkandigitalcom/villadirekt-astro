import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useCan, useLogout, useMe } from "../lib/auth.ts";
import { useThemeUser } from "../lib/theme.ts";
import { BrandMark } from "./brand-mark.tsx";
import { NavIcon } from "./nav-icons.tsx";
import { ThemeSwitcher } from "./theme-switcher.tsx";
import { Icon } from "./icon.tsx";
import { NotificationBell } from "../features/notifications/bell.tsx";
import { MENU_COUNTS, useNotifications } from "../features/notifications/data.ts";
import "../notifications.css";

/** Menü: her öğe bir izne bağlı; izni olmayan kullanıcı öğeyi görmez (API yine de reddeder). */
export const NAV: {
  group: string;
  /** Başlığa tıklanınca açılır/kapanır (durum tarayıcıda hatırlanır; içindeki sayfadayken hep açık). */
  collapsible?: boolean;
  items: {
    to: string;
    label: string;
    perms: string[];
    /** Ücretli özellik: kilitliyken de görünür, yanındaki kilit durumunu gösterir. */
    paid?: "whatsappCalendar";
  }[];
}[] = [
  {
    group: "Operasyon",
    items: [
      { to: "/", label: "Panel", perms: ["dashboard.view"] },
      { to: "/mesajlar", label: "Mesajlar", perms: ["inquiries.view"] },
    ],
  },
  {
    group: "Satış",
    collapsible: true,
    items: [
      { to: "/rezervasyonlar", label: "Rezervasyonlar", perms: ["reservations.view"] },
      { to: "/takvim", label: "Uygunluk Takvimi", perms: ["availability.view"] },
      { to: "/takvim-kapatma", label: "Takvim Kapatma Listesi", perms: ["availability.view"] },
      {
        to: "/whatsapp-kapatmalari",
        label: "WhatsApp Kapatmaları",
        perms: ["availability.view"],
        paid: "whatsappCalendar",
      },
      { to: "/ical-kayitlari", label: "iCal Kayıtları", perms: ["availability.view"] },
      { to: "/teklif-talepleri", label: "Teklif Talepleri", perms: ["inquiries.view"] },
    ],
  },
  {
    group: "Portföy",
    collapsible: true,
    items: [
      { to: "/villalar", label: "Villalar", perms: ["villas.view"] },
      { to: "/ana-sayfa-villalari", label: "Ana sayfa villaları", perms: ["content.view"] },
      { to: "/bolgeler", label: "Bölgeler", perms: ["regions.view"] },
      { to: "/katalog", label: "Katalog", perms: ["catalog.view"] },
      { to: "/sahipler", label: "Mülk sahipleri", perms: ["owners.view"] },
      { to: "/paylasim-listeleri", label: "Paylaşım listeleri", perms: ["villas.view"] },
      { to: "/yorumlar", label: "Misafir yorumları", perms: ["reviews.view"] },
    ],
  },
  {
    group: "İçerik",
    items: [
      { to: "/icerik/sayfalar", label: "Sayfalar", perms: ["content.view"] },
      { to: "/icerik/blog", label: "Blog yazıları", perms: ["content.view"] },
      { to: "/icerik/blog-kategorileri", label: "Blog kategorileri", perms: ["content.view"] },
      { to: "/icerik/sss", label: "SSS", perms: ["content.view"] },
      { to: "/icerik/menu", label: "Menü", perms: ["content.view"] },
    ],
  },
  {
    group: "Finans",
    items: [{ to: "/finans", label: "Finans ve komisyon", perms: ["finance.view"] }],
  },
  {
    group: "Yönetim",
    items: [
      { to: "/kullanicilar", label: "Kullanıcılar", perms: ["users.view"] },
      { to: "/roller", label: "Roller ve izinler", perms: ["roles.view"] },
      { to: "/denetim", label: "İşlem geçmişi", perms: ["audit.view"] },
      { to: "/ayarlar", label: "Ayarlar", perms: ["settings.view", "payments.view"] },
      { to: "/sistem", label: "Otomatik işler", perms: ["system.view"] },
      { to: "/entegrasyonlar", label: "Turizm belgeleri", perms: ["integrations.view"] },
    ],
  },
];

/** Adrese karşılık gelen menü öğesi (en uzun eşleşme; "/" yalnız tam eşleşmede). Üst çubuk konumu için. */
export function findActive(pathname: string) {
  let best: { group: string; label: string; to: string } | null = null;
  for (const g of NAV)
    for (const i of g.items) {
      const hit =
        i.to === "/" ? pathname === "/" : pathname === i.to || pathname.startsWith(`${i.to}/`);
      if (hit && (!best || i.to.length > best.to.length))
        best = { group: g.group, label: i.label, to: i.to };
    }
  return best;
}

/**
 * Açılır menü grubu: başlık düğmesi (aria-expanded) altındaki bağlantıları gösterir/gizler. Açık/kapalı durumu
 * tarayıcıda hatırlanır (localStorage; erişilemezse varsayılan açık). Gruptaki bir sayfaya geçilince açılır.
 */
function CollapsibleGroup({
  title,
  current,
  waiting,
  children,
}: {
  title: string;
  current: boolean;
  /** Gruptaki bekleyen iş toplamı: yalnız grup kapalıyken başlıkta görünür. */
  waiting: number;
  children: ReactNode;
}) {
  const key = `nav-group:${title}`;
  const [open, setOpen] = useState(() => {
    if (current) return true;
    try {
      return localStorage.getItem(key) !== "closed";
    } catch {
      return true;
    }
  });
  // Gruptaki bir sayfaya geçilince aç.
  useEffect(() => {
    if (current) setOpen(true);
  }, [current]);
  const shown = open;
  const id = `nav-group-${title.toLocaleLowerCase("tr").replace(/\W+/g, "-")}`;
  const toggle = () => {
    const next = !shown;
    setOpen(next);
    try {
      localStorage.setItem(key, next ? "open" : "closed");
    } catch {
      /* depolama yoksa yalnız bu oturumda */
    }
  };
  return (
    <div className="nav-group">
      <button
        type="button"
        className="nav-title nav-toggle"
        aria-expanded={shown}
        aria-controls={id}
        onClick={toggle}
      >
        <span>{title}</span>
        {!shown && waiting ? <NavBadge n={waiting} label="bekleyen" /> : null}
        <svg className="nav-chevron" viewBox="0 0 16 16" aria-hidden>
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      <div id={id} hidden={!shown}>
        {children}
      </div>
    </div>
  );
}

/** Ücretli özelliğin durumu: kilitliyken yanıp sönen sarı kilit, açılınca sabit yeşil açık kilit. */
function PaidLock({ enabled, allowed }: { enabled?: boolean; allowed?: boolean }) {
  return (
    <span className={enabled ? "nav-lock is-open" : "nav-lock"}>
      <Icon name={enabled ? "unlock" : "lock"} size={13} strokeWidth={2.4} />
      {enabled ? null : (
        <span className="sr-only">
          {allowed ? "müşterilere kilitli" : "kilitli, ücretli özellik"}
        </span>
      )}
    </span>
  );
}

function NavBadge({ n, label }: { n: number; label: string }) {
  return (
    <span className="nav-badge">
      {n > 99 ? "99+" : n}
      <span className="sr-only"> {label}</span>
    </span>
  );
}

const initials = (name: string | undefined) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase("tr"))
    .join("");

const DESKTOP = "(min-width: 961px)";

export function AppShell({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const can = useCan();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  useThemeUser(me?.user.id);
  const notifications = useNotifications(!!me).data;
  const waiting = (to: string) => {
    const m = MENU_COUNTS[to];
    return (m && notifications?.counts?.[m.key]) || 0;
  };
  useEffect(() => setOpen(false), [pathname]);

  // Mobil çekmece: açıkken sayfa kaydırılmaz, odak menüye taşınır ve içeride kalır, Esc kapatır ve odağı
  // menü düğmesine geri verir. Geniş ekrana geçilirse çekmece kapanır.
  useEffect(() => {
    if (!open) return;
    const nav = navRef.current;
    const root = document.documentElement;
    root.classList.add("nav-locked");
    (
      nav?.querySelector<HTMLElement>(".nav-link.active") ??
      nav?.querySelector<HTMLElement>(".nav-link")
    )?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        toggleRef.current?.focus();
        return;
      }
      if (e.key !== "Tab" || !nav) return;
      const items = [
        ...nav.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]):not([tabindex="-1"])',
        ),
      ].filter((el) => {
        // Gizli kapsayıcıdaki (ör. geniş çekmecede saklanan tema seçici) öğeler atlanır.
        const box = el.closest<HTMLElement>(".sidebar-theme");
        return !box || getComputedStyle(box).display !== "none";
      });
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const mq = typeof window.matchMedia === "function" ? window.matchMedia(DESKTOP) : null;
    const onWide = () => mq?.matches && setOpen(false);
    document.addEventListener("keydown", onKey);
    mq?.addEventListener("change", onWide);
    return () => {
      root.classList.remove("nav-locked");
      document.removeEventListener("keydown", onKey);
      mq?.removeEventListener("change", onWide);
    };
  }, [open]);

  const active = findActive(pathname);
  const close = () => {
    setOpen(false);
    toggleRef.current?.focus();
  };

  return (
    <div className={`shell ${open ? "nav-open" : ""}`}>
      <a href="#main" className="skip-link">
        İçeriğe geç
      </a>
      <nav className="sidebar" id="ana-menu" aria-label="Ana menü" ref={navRef}>
        <div className="sidebar-head">
          <Link to="/" className="brand">
            <BrandMark />
          </Link>
          <button
            type="button"
            className="icon-btn sidebar-close"
            aria-label="Menüyü kapat"
            onClick={close}
          >
            <NavIcon name="close" />
          </button>
        </div>
        <div className="sidebar-scroll">
          {NAV.map((g) => {
            const items = g.items.filter((i) => can(...i.perms) && (!i.paid || me?.[i.paid]));
            if (!items.length) return null;
            const links = items.map((i) => (
              <Link
                key={i.to}
                to={i.to as "/"}
                className="nav-link"
                activeOptions={{ exact: i.to === "/" }}
                activeProps={{ className: "nav-link active", "aria-current": "page" }}
              >
                <NavIcon name={i.to} />
                <span>{i.label}</span>
                {i.paid ? <PaidLock {...me?.[i.paid]} /> : null}
                {waiting(i.to) ? (
                  <NavBadge n={waiting(i.to)} label={MENU_COUNTS[i.to]?.label ?? ""} />
                ) : null}
              </Link>
            ));
            if (g.collapsible)
              return (
                <CollapsibleGroup
                  key={g.group}
                  title={g.group}
                  current={active?.group === g.group}
                  waiting={items.reduce((sum, i) => sum + waiting(i.to), 0)}
                >
                  {links}
                </CollapsibleGroup>
              );
            return (
              <div key={g.group} className="nav-group">
                <p className="nav-title">{g.group}</p>
                {links}
              </div>
            );
          })}
        </div>
        <div className="sidebar-foot">
          <div className="sidebar-theme">
            <ThemeSwitcher />
          </div>
          <span>Yönetim Paneli</span>
        </div>
      </nav>
      {open ? <div className="backdrop" onClick={close} aria-hidden /> : null}
      <header className="topbar">
        <button
          ref={toggleRef}
          type="button"
          className="icon-btn menu-btn"
          aria-label="Menüyü aç"
          aria-expanded={open}
          aria-controls="ana-menu"
          onClick={() => setOpen((v) => !v)}
        >
          <NavIcon name="menu" size={20} />
        </button>
        <Link to="/" className="brand topbar-brand">
          <BrandMark />
        </Link>
        {active ? (
          <p className="crumbs">
            <span className="crumb-group">{active.group}</span>
            <NavIcon name="chevron" size={14} />
            <span className="crumb-page">{active.label}</span>
          </p>
        ) : null}
        <div className="topbar-user">
          {me?.siteUrl ? (
            <a
              href={me.siteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm site-link"
              title="Siteyi yeni sekmede aç"
            >
              <NavIcon name="external" size={16} />
              <span className="site-link-label">Siteyi görüntüle</span>
              <span className="sr-only"> (yeni sekmede açılır)</span>
            </a>
          ) : null}
          <NotificationBell data={notifications} />
          <div className="topbar-theme">
            <ThemeSwitcher compact />
          </div>
          <span className="topbar-sep" aria-hidden />
          <Link to="/profil" className="user-link" title="Profil">
            <span className="avatar" aria-hidden>
              {initials(me?.user.fullName)}
            </span>
            <span className="user-name">{me?.user.fullName}</span>
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-sm logout-btn"
            onClick={() => void logout()}
          >
            <NavIcon name="logout" size={16} />
            <span className="logout-label">Çıkış</span>
          </button>
        </div>
      </header>
      <main className="content" id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: ReactNode;
  subtitle?: ReactNode | undefined;
  actions?: ReactNode | undefined;
  back?: { to: string; label: string } | undefined;
}) {
  return (
    <div className="page-header">
      <div>
        {back ? (
          <Link to={back.to as "/"} className="back-link">
            <Icon name="chevron-left" size={15} /> {back.label}
          </Link>
        ) : null}
        <h1>{title}</h1>
        {subtitle ? <p className="subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

/** Sayfa düzeyinde izin koruması: izni yoksa içerik yerine "yetkiniz yok". */
export function RequirePermission({ perms, children }: { perms: string[]; children: ReactNode }) {
  const can = useCan();
  if (!can(...perms))
    return (
      <div className="state state-forbidden" role="alert">
        <p className="state-title">Bu bölüm için yetkiniz yok</p>
        <p>Erişim gerekiyorsa yöneticinizden ilgili izni isteyin.</p>
      </div>
    );
  return <>{children}</>;
}

/**
 * Sayfa bileşenini izin korumasıyla sarar: izin yoksa sayfanın sorguları hiç çalışmaz (gereksiz 403 isteği
 * ve hata gürültüsü olmaz). Rota tanımında `component: guarded([...], Page)` olarak kullanılır.
 */
export function guarded(perms: string[], Page: ComponentType) {
  function GuardedPage() {
    return (
      <RequirePermission perms={perms}>
        <Page />
      </RequirePermission>
    );
  }
  GuardedPage.displayName = `Guarded(${Page.name})`;
  return GuardedPage;
}
