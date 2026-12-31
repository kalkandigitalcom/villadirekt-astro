import type { Me, SessionInfo } from "@villa/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ConfirmDialog } from "../components/confirm.tsx";
import { Icon } from "../components/icon.tsx";
import { PageHeader } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Checkbox, TextField } from "../components/ui.tsx";
import { initials } from "../features/inquiries.tsx";
import { Box } from "../features/settings/shared.tsx";
import { del, get, patch, post } from "../lib/api.ts";
import { ME_KEY, useMe } from "../lib/auth.ts";
import { waited } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import "../profile.css";

export const Route = createFileRoute("/_app/profil")({ component: ProfilePage });

function ProfilePage() {
  const me = useMe().data;
  return (
    <>
      <PageHeader title="Profilim" subtitle="Adınız, şifreniz ve panele girdiğiniz cihazlar." />
      <div className="pf">
        <section className="pf-hero" aria-label="Hesap özeti">
          <span aria-hidden>{initials(me?.user.fullName ?? "?")}</span>
          <div>
            <h2>{me?.user.fullName}</h2>
            <p>{me?.user.email}</p>
            <p>
              {me?.isSuperAdmin
                ? "Super Admin, panelin her bölümünü açabilir"
                : "Açabildiğiniz bölümleri yöneticiniz belirler"}
            </p>
          </div>
        </section>
        <div className="pf-cols">
          <div>
            <NameBox me={me} />
            <PasswordBox email={me?.user.email ?? ""} />
          </div>
          <div>
            <DevicesBox />
            <RecoveryBox />
          </div>
        </div>
      </div>
    </>
  );
}

function NameBox({ me }: { me: Me | null | undefined }) {
  const qc = useQueryClient();
  const saved = me?.user.fullName ?? "";
  const [name, setName] = useState(saved);
  const save = useAction(() => patch<Me>("/me", { fullName: name.trim() }), {
    success: "Adınız güncellendi.",
    // Yanıtta yalnız GET /me'de gelen alanlar yok; eskileri korunur.
    onSuccess: (m) => qc.setQueryData<Me | null>(ME_KEY, (old) => ({ ...old, ...m })),
  });
  return (
    <Box icon="edit" title="Adınız" text="Panelde yaptığınız işlemlerin yanında bu ad görünür.">
      <form
        className="pf-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <TextField
          label="Ad soyad"
          autoComplete="name"
          value={name}
          error={save.fieldErrors["fullName"]}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          type="submit"
          variant="primary"
          busy={save.isPending}
          disabled={!name.trim() || name.trim() === saved}
        >
          Adı kaydet
        </Button>
      </form>
    </Box>
  );
}

const MIN = 12;
function PasswordBox({ email }: { email: string }) {
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [show, setShow] = useState(false);
  const save = useAction(() => post("/me/password", pw), {
    success: "Şifreniz değişti, diğer cihazlardan çıkış yapıldı.",
    invalidate: [["me", "sessions"]],
    onSuccess: () => {
      setPw({ currentPassword: "", newPassword: "" });
      setShow(false);
    },
  });
  const left = MIN - pw.newPassword.length;
  return (
    <Box
      icon="lock"
      title="Şifre değiştir"
      text="Değiştirince bu cihaz dışındaki bütün cihazlardan çıkış yapılır."
    >
      <form
        className="pf-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        {/* Şifre yöneticisi hangi hesabın değiştiğini bilsin. */}
        <input type="text" autoComplete="username" value={email} readOnly hidden />
        <TextField
          label="Şimdiki şifreniz"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          value={pw.currentPassword}
          error={save.fieldErrors["currentPassword"]}
          onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })}
        />
        <div className="pf-new">
          <TextField
            label="Yeni şifre"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={pw.newPassword}
            error={save.fieldErrors["newPassword"]}
            onChange={(e) => setPw({ ...pw, newPassword: e.target.value })}
          />
          <div className={`pf-meter ${left <= 0 ? "is-ok" : ""}`} aria-live="polite">
            <i aria-hidden>
              <b style={{ width: `${Math.min(100, (pw.newPassword.length / MIN) * 100)}%` }} />
            </i>
            {!pw.newPassword
              ? `En az ${MIN} karakter`
              : left > 0
                ? `${left} karakter daha`
                : "Uzunluk yeterli"}
          </div>
        </div>
        <Checkbox label="Şifreleri göster" checked={show} onChange={setShow} />
        <Button
          type="submit"
          variant="primary"
          busy={save.isPending}
          disabled={!pw.currentPassword || left > 0}
        >
          Şifreyi değiştir
        </Button>
      </form>
    </Box>
  );
}

function DevicesBox() {
  const q = useQuery({
    queryKey: ["me", "sessions"],
    queryFn: () => get<SessionInfo[]>("/me/sessions"),
  });
  const [asking, setAsking] = useState<SessionInfo[] | null>(null);
  const close = useAction(
    async (rows: SessionInfo[]) => {
      for (const r of rows) await del(`/me/sessions/${r.id}`);
    },
    {
      success: "Çıkış yapıldı.",
      invalidate: [["me", "sessions"]],
      onSuccess: () => setAsking(null),
    },
  );
  const others = q.data?.filter((x) => !x.current) ?? [];
  return (
    <Box
      icon="screen"
      title="Girdiğiniz cihazlar"
      text="Tanımadığınız bir cihaz görürseniz çıkış yaptırın ve şifrenizi değiştirin."
    >
      <QueryView query={q}>
        {(rows) => (
          <ul className="pf-devices">
            {[...rows]
              .sort((a, b) => Number(b.current) - Number(a.current))
              .map((x) => {
                const d = device(x.userAgent);
                return (
                  <li key={x.id} className={x.current ? "is-current" : ""}>
                    <span aria-hidden>
                      <Icon name={d.mobile ? "mobile" : "screen"} size={22} />
                    </span>
                    <div>
                      <strong>{d.name}</strong>
                      <p>
                        {x.current
                          ? "Şu an bu cihazdasınız"
                          : `${waited(x.lastUsedAt)} önce kullanıldı`}
                      </p>
                      {x.ip ? <small>İnternet adresi {x.ip}</small> : null}
                    </div>
                    {x.current ? null : (
                      <button
                        type="button"
                        className="pf-out"
                        aria-label={`${d.name}: çıkış yaptır`}
                        onClick={() => setAsking([x])}
                      >
                        Çıkış yaptır
                      </button>
                    )}
                  </li>
                );
              })}
          </ul>
        )}
      </QueryView>
      {others.length > 1 ? (
        <button type="button" className="pf-out" onClick={() => setAsking(others)}>
          Diğer {others.length} cihazdan çıkış yap
        </button>
      ) : null}
      {asking ? (
        <ConfirmDialog
          title={
            asking.length > 1
              ? `${asking.length} cihazdan çıkış yapılsın mı?`
              : `${device(asking[0]?.userAgent ?? null).name} cihazından çıkış yapılsın mı?`
          }
          action="Çıkış yaptır"
          danger
          busy={close.isPending}
          onConfirm={() => close.mutate(asking)}
          onClose={() => setAsking(null)}
        >
          <p>Orada panele girmek için şifre ve telefon kodu yeniden istenir.</p>
        </ConfirmDialog>
      ) : null}
    </Box>
  );
}

function RecoveryBox() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const regen = useAction(() => post<{ recoveryCodes: string[] }>("/me/recovery-codes", { code }), {
    success: "Yeni kurtarma kodları hazır.",
    onSuccess: (r) => {
      setCodes(r.recoveryCodes);
      setCode("");
      setOpen(false);
    },
  });
  return (
    <Box
      icon="copy"
      title="Kurtarma kodları"
      text="Telefonunuzu kaybederseniz panele bu kodlarla girersiniz. Her kod bir kez kullanılır."
    >
      {codes ? (
        <>
          <p className="pf-warn" role="status">
            Bu kodları şimdi kaydedin, bir daha gösterilmez. Eski kodlarınız artık çalışmaz.
          </p>
          <ul className="pf-codes" aria-label="Kurtarma kodları">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="pf-row">
            <Button
              variant="primary"
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(codes.join("\n"))
                  .then(() => toast("success", "Kodlar kopyalandı."))
              }
            >
              Kodları kopyala
            </Button>
            <Button onClick={() => setCodes(null)}>Kaydettim, kapat</Button>
          </div>
        </>
      ) : open ? (
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            regen.mutate(undefined);
          }}
        >
          <TextField
            label="Telefonunuzdaki 6 haneli kod"
            hint="Girişte kullandığınız doğrulama uygulamasında görünür."
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            error={regen.fieldErrors["code"]}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
          <p className="pf-warn">Yeni kod oluşturunca eski kurtarma kodlarınız çalışmaz.</p>
          <div className="pf-row">
            <Button
              type="submit"
              variant="primary"
              busy={regen.isPending}
              disabled={code.length !== 6}
            >
              Yeni kodları oluştur
            </Button>
            <Button onClick={() => setOpen(false)}>Vazgeç</Button>
          </div>
        </form>
      ) : (
        <Button className="pf-start" onClick={() => setOpen(true)}>
          Yeni kurtarma kodu al
        </Button>
      )}
    </Box>
  );
}

/** Cihaz ve tarayıcı için kaba, yalnız görüntü amaçlı ad ("iPhone, Safari"). */
function device(ua: string | null): { name: string; mobile: boolean } {
  if (!ua) return { name: "Bilinmeyen cihaz", mobile: false };
  const pick = (list: [RegExp, string][]) => list.find(([re]) => re.test(ua))?.[1];
  const os = pick([
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android telefon"],
    [/Mac OS X/, "Mac"],
    [/Windows/, "Windows bilgisayar"],
    [/Linux/, "Linux bilgisayar"],
  ]);
  const browser = pick([
    [/Edg/, "Edge"],
    [/OPR\//, "Opera"],
    [/Firefox\/|FxiOS/, "Firefox"],
    [/Chrome\/|CriOS/, "Chrome"],
    [/Safari\//, "Safari"],
  ]);
  return {
    name: [os ?? "Bilinmeyen cihaz", browser].filter(Boolean).join(", "),
    mobile: /iPhone|iPad|Android/.test(ua),
  };
}
