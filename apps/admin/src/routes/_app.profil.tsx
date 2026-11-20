import type { Me, SessionInfo } from "@villa/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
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
    onSuccess: (m) => qc.setQueryData(ME_KEY, m),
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
      <PageHeader title="Profilim" />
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
            <DataTable
              rows={rows}
              rowKey={(s) => s.id}
              columns={[
                {
                  key: "ua",
                  header: "Cihaz",
                  render: (s) => (
                    <span>
                      {s.userAgent?.slice(0, 60) ?? "—"}{" "}
                      {s.current ? <Badge tone="success">Bu oturum</Badge> : null}
                    </span>
                  ),
                },
                { key: "ip", header: "IP", render: (s) => s.ip ?? "—", hideOnMobile: true },
                {
                  key: "last",
                  header: "Son kullanım",
                  render: (s) => formatDateTime(s.lastUsedAt),
                },
                {
                  key: "act",
                  header: "",
                  render: (s) =>
                    s.current ? null : (
                      <Button
                        size="sm"
                        variant="ghost"
                        busy={revoke.isPending}
                        onClick={() => revoke.mutate(s.id)}
                      >
                        Kapat
                      </Button>
                    ),
                },
              ]}
            />
          )}
        </QueryView>
      </Card>
      <Card title="Kurtarma kodları">
        {codes ? (
          <div className="stack">
            <div className="alert alert-warning">
              Yeni kodları kaydedin; eski kodlar geçersiz oldu. Bu liste yalnız şimdi gösterilir.
            </div>
            <ul className="code" style={{ columns: 2, padding: "12px 24px" }}>
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        ) : (
          <form className="row" onSubmit={(e) => (e.preventDefault(), regen.mutate(undefined))}>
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
