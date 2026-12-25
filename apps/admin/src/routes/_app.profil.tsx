import type { Me, SessionInfo } from "@villa/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { initials } from "../features/inquiries.tsx";
import { Badge, Button, Card, KeyValue, TextField } from "../components/ui.tsx";
import { del, get, patch, post } from "../lib/api.ts";
import { ME_KEY, useMe } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/profil")({ component: ProfilePage });

function ProfilePage() {
  const me = useMe();
  const qc = useQueryClient();
  const [name, setName] = useState(me.data?.user.fullName ?? "");
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const saveName = useAction(() => patch<Me>("/me", { fullName: name }), {
    success: "Adınız güncellendi.",
    // Yanıtta yalnız GET /me'de gelen alanlar yok; eskileri korunur.
    onSuccess: (m) => qc.setQueryData<Me | null>(ME_KEY, (old) => ({ ...old, ...m })),
  });
  const changePw = useAction(() => post("/me/password", pw), {
    success: "Şifre değiştirildi; diğer oturumlar kapatıldı.",
    onSuccess: () => setPw({ currentPassword: "", newPassword: "" }),
  });
  const regen = useAction(() => post<{ recoveryCodes: string[] }>("/me/recovery-codes", { code }), {
    success: "Yeni kurtarma kodları oluşturuldu.",
    onSuccess: (r) => (setCodes(r.recoveryCodes), setCode("")),
  });
  const sessions = useQuery({
    queryKey: ["me", "sessions"],
    queryFn: () => get<SessionInfo[]>("/me/sessions"),
  });
  const revoke = useAction((id: string) => del(`/me/sessions/${id}`), {
    success: "Oturum kapatıldı.",
    invalidate: [["me", "sessions"]],
  });
  return (
    <div className="stack">
      <PageHeader
        title="Profilim"
        subtitle="Hesap bilgileriniz, şifreniz ve oturum güvenliğiniz."
      />
      <section className="card profile-hero" aria-label="Hesap özeti">
        <span className="avatar avatar-xl" aria-hidden>
          {initials(me.data?.user.fullName ?? "?")}
        </span>
        <span className="profile-id">
          <strong>{me.data?.user.fullName}</strong>
          <span className="muted">{me.data?.user.email}</span>
        </span>
        <ul className="profile-badges">
          <li>
            {me.data?.isSuperAdmin ? (
              <Badge tone="info">Super Admin</Badge>
            ) : (
              <Badge>{me.data?.permissions.length ?? 0} izin</Badge>
            )}
          </li>
          <li>
            <Badge tone={(sessions.data?.length ?? 0) > 1 ? "warning" : "success"}>
              {sessions.data ? `${sessions.data.length} açık oturum` : "Oturumlar yükleniyor"}
            </Badge>
          </li>
        </ul>
      </section>
      <div className="grid grid-2">
        <Card title="Bilgiler">
          <KeyValue
            items={[
              ["E-posta", me.data?.user.email ?? ""],
              [
                "Rol",
                me.data?.isSuperAdmin ? "Super Admin" : `${me.data?.permissions.length ?? 0} izin`,
              ],
            ]}
          />
          <form
            className="stack"
            style={{ marginTop: 12 }}
            onSubmit={(e) => (e.preventDefault(), saveName.mutate(undefined))}
          >
            <TextField
              label="Ad soyad"
              value={name}
              error={saveName.fieldErrors["fullName"]}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="form-actions">
              <Button type="submit" busy={saveName.isPending}>
                Kaydet
              </Button>
            </div>
          </form>
        </Card>
        <Card title="Şifre değiştir">
          <form
            className="stack"
            onSubmit={(e) => (e.preventDefault(), changePw.mutate(undefined))}
          >
            <TextField
              label="Mevcut şifre"
              type="password"
              autoComplete="current-password"
              value={pw.currentPassword}
              error={changePw.fieldErrors["currentPassword"]}
              onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })}
            />
            <TextField
              label="Yeni şifre"
              type="password"
              autoComplete="new-password"
              hint="En az 12 karakter."
              value={pw.newPassword}
              error={changePw.fieldErrors["newPassword"]}
              onChange={(e) => setPw({ ...pw, newPassword: e.target.value })}
            />
            {pw.newPassword ? (
              <div
                className={`pw-meter ${pw.newPassword.length >= 12 ? "is-ok" : ""}`}
                aria-live="polite"
              >
                <span className="pw-bar" aria-hidden>
                  <span
                    style={{ width: `${Math.min(100, (pw.newPassword.length / 12) * 100)}%` }}
                  />
                </span>
                <span className="muted">
                  {pw.newPassword.length >= 12
                    ? "Uzunluk yeterli"
                    : `${12 - pw.newPassword.length} karakter daha`}
                </span>
              </div>
            ) : null}
            <div className="form-actions">
              <Button type="submit" variant="primary" busy={changePw.isPending}>
                Şifreyi değiştir
              </Button>
            </div>
          </form>
        </Card>
      </div>
      <Card title="Açık oturumlar">
        <QueryView query={sessions}>
          {(rows) => (
            <ul className="session-list">
              {rows.map((x) => (
                <li key={x.id} className={`session-row ${x.current ? "is-current" : ""}`}>
                  <span className="session-icon" aria-hidden>
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path
                        d={
                          /Mobile|Android|iPhone/i.test(x.userAgent ?? "")
                            ? "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2"
                            : "M3 5h18v11H3zM8 20h8M12 16v4"
                        }
                      />
                    </svg>
                  </span>
                  <span className="session-main">
                    <strong>
                      {device(x.userAgent)}{" "}
                      {x.current ? <Badge tone="success">Bu oturum</Badge> : null}
                    </strong>
                    <span className="muted session-ua" title={x.userAgent ?? undefined}>
                      {x.userAgent?.slice(0, 60) ?? "—"}
                    </span>
                    <span className="session-meta">
                      <span>IP {x.ip ?? "—"}</span>
                      <span>Son kullanım {formatDateTime(x.lastUsedAt)}</span>
                    </span>
                  </span>
                  {x.current ? null : (
                    <Button
                      size="sm"
                      variant="ghost"
                      busy={revoke.isPending}
                      onClick={() => revoke.mutate(x.id)}
                    >
                      Kapat
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </Card>
      <Card title="Kurtarma kodları">
        {codes ? (
          <div className="stack">
            <div className="alert alert-warning">
              Yeni kodları kaydedin; eski kodlar geçersiz oldu. Bu liste yalnız şimdi gösterilir.
            </div>
            <ul className="code profile-codes">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        ) : (
          <form
            className="row recovery-form"
            onSubmit={(e) => (e.preventDefault(), regen.mutate(undefined))}
          >
            <p className="muted">
              Doğrulayıcı uygulamanıza erişemezseniz kurtarma kodlarıyla giriş yaparsınız. Yeni kod
              oluşturmak eski kodları geçersiz kılar.
            </p>
            <TextField
              label="Doğrulama kodu (6 hane)"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <Button type="submit" busy={regen.isPending}>
              Yeni kodlar oluştur
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}

/** Tarayıcı ve işletim sistemi için kaba, yalnız görüntü amaçlı ad. */
function device(ua: string | null) {
  if (!ua) return "Bilinmeyen cihaz";
  const b = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Tarayıcı";
  const o = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return o ? `${b} · ${o}` : b;
}
