import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useCan, useLogout, useMe } from "../lib/auth.ts";

/** Menü: her öğe bir izne bağlı; izni olmayan kullanıcı öğeyi görmez (API yine de reddeder). */
export const NAV: { group: string; items: { to: string; label: string; perms: string[] }[] }[] = [
  {
    group: "Operasyon",
    items: [
      { to: "/", label: "Panel", perms: ["dashboard.view"] },
      { to: "/rezervasyonlar", label: "Rezervasyonlar", perms: ["reservations.view"] },
      { to: "/takvim", label: "Takvim", perms: ["availability.view"] },
      { to: "/teklif-talepleri", label: "Teklif talepleri", perms: ["inquiries.view"] },
      { to: "/mesajlar", label: "Mesajlar", perms: ["inquiries.view"] },
    ],
  },
  {
    group: "Portföy",
    items: [
      { to: "/villalar", label: "Villalar", perms: ["villas.view"] },
      { to: "/bolgeler", label: "Bölgeler", perms: ["regions.view"] },
      { to: "/katalog", label: "Katalog", perms: ["catalog.view"] },
      { to: "/sahipler", label: "Mülk sahipleri", perms: ["owners.view"] },
      { to: "/paylasim-listeleri", label: "Paylaşım listeleri", perms: ["villas.view"] },
    ],
  },
  {
    group: "İçerik",
    items: [
      { to: "/icerik/sayfalar", label: "Sayfalar", perms: ["content.view"] },
      { to: "/icerik/blog", label: "Blog yazıları", perms: ["content.view"] },
      { to: "/icerik/blog-kategorileri", label: "Blog kategorileri", perms: ["content.view"] },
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
      { to: "/denetim", label: "Denetim kaydı", perms: ["audit.view"] },
      { to: "/ayarlar", label: "Ayarlar", perms: ["settings.view", "payments.view"] },
      { to: "/sistem", label: "Görevler ve e-posta", perms: ["system.view"] },
      { to: "/entegrasyonlar", label: "Entegrasyonlar", perms: ["integrations.view"] },
    ],
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const can = useCan();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => setOpen(false), [pathname]);
  return (
    <div className={`shell ${open ? "nav-open" : ""}`}>
      <header className="topbar">
        <button
          type="button"
          className="icon-btn menu-btn"
          aria-label="Menüyü aç"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          ☰
        </button>
        <Link to="/" className="brand">
          Villa Yönetim
        </Link>
        <div className="topbar-user">
          <Link to="/profil" className="user-link">
            {me?.user.fullName}
          </Link>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void logout()}>
            Çıkış
          </button>
        </div>
      </header>
      <nav className="sidebar" aria-label="Ana menü">
        {NAV.map((g) => {
          const items = g.items.filter((i) => can(...i.perms));
          if (!items.length) return null;
          return (
            <div key={g.group} className="nav-group">
              <p className="nav-title">{g.group}</p>
              {items.map((i) => (
                <Link
                  key={i.to}
                  to={i.to as "/"}
                  className="nav-link"
                  activeOptions={{ exact: i.to === "/" }}
                  activeProps={{ className: "nav-link active", "aria-current": "page" }}
                >
                  {i.label}
                </Link>
              ))}
            </div>
          );
        })}
      </nav>
      {open ? <div className="backdrop" onClick={() => setOpen(false)} aria-hidden /> : null}
      <main className="content" id="main">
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
            ‹ {back.label}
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
