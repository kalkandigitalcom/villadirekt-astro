import { LoginRequestSchema, type Me } from "@villa/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button, Checkbox, TextField } from "../components/ui.tsx";
import { ApiError, errorMessage, post } from "../lib/api.ts";
import { ME_KEY } from "../lib/auth.ts";

/**
 * GİRİŞ: şifre → 2FA (kod veya kurtarma kodu). 2FA kurulu değilse kurulum (QR + doğrulama) ve kurtarma kodları.
 * Oturum token'ı yalnız HttpOnly çerezdedir.
 */
export const Route = createFileRoute("/giris")({
  validateSearch: z.object({ redirect: z.string().optional() }),
  component: LoginPage,
});

type Step = "password" | "totp" | "setup" | "codes";

function safeRedirect(target: string | undefined) {
  // Açık yönlendirme yok: yalnız uygulama içi yol.
  return target && target.startsWith("/") && !target.startsWith("//") ? target : "/";
}

function LoginPage() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string; qr: string } | null>(
    null,
  );
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = (me: Me) => {
    qc.setQueryData(ME_KEY, me);
    void navigate({ to: safeRedirect(redirect), replace: true });
  };

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? "Çok fazla deneme. Bir süre sonra tekrar deneyin."
          : errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    const parsed = LoginRequestSchema.safeParse({ email, password, rememberMe: remember });
    if (!parsed.success) return setError("E-posta ve şifre girin.");
    void run(async () => {
      const r = await post<{ next: "totp" | "totp_setup" }>("/auth/login", parsed.data);
      if (r.next === "totp") setStep("totp");
      else {
        const s = await post<{ secret: string; otpauthUri: string }>("/auth/totp/setup");
        setSetup({ ...s, qr: await QRCode.toDataURL(s.otpauthUri, { margin: 1, width: 200 }) });
        setStep("setup");
      }
    });
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const body = useRecovery ? { recoveryCode: code.trim() } : { code: code.trim() };
      const r = await post<{ me: Me; remainingRecoveryCodes?: number }>("/auth/totp/verify", body);
      finish(r.me);
    });
  };

  const submitSetup = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await post<{ me: Me; recoveryCodes: string[] }>("/auth/totp/enable", {
        code: code.trim(),
      });
      qc.setQueryData(ME_KEY, r.me);
      setRecoveryCodes(r.recoveryCodes);
      setStep("codes");
    });
  };

  useEffect(() => setCode(""), [step, useRecovery]);

  return (
    <div className="full-page">
      <div className="card auth-card">
        <div className="card-body stack">
          <h1>Yönetim Paneli</h1>
          {error ? (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          ) : null}
          {step === "password" ? (
            <form onSubmit={submitPassword} className="stack" noValidate>
              <TextField
                label="E-posta"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <TextField
                label="Şifre"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <Checkbox label="Beni hatırla" checked={remember} onChange={setRemember} />
              <Button type="submit" variant="primary" busy={busy}>
                Devam
              </Button>
              <Link to="/sifremi-unuttum">Şifremi unuttum</Link>
            </form>
          ) : step === "totp" ? (
            <form onSubmit={submitCode} className="stack" noValidate>
              <p>
                {useRecovery
                  ? "Kurtarma kodlarınızdan birini girin."
                  : "Doğrulama uygulamanızdaki 6 haneli kodu girin."}
              </p>
              <TextField
                label={useRecovery ? "Kurtarma kodu" : "Doğrulama kodu"}
                inputMode={useRecovery ? "text" : "numeric"}
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoFocus
              />
              <Button type="submit" variant="primary" busy={busy}>
                Giriş yap
              </Button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setUseRecovery((v) => !v)}
              >
                {useRecovery ? "Doğrulama kodu kullan" : "Kurtarma kodu kullan"}
              </button>
            </form>
          ) : step === "setup" && setup ? (
            <form onSubmit={submitSetup} className="stack" noValidate>
              <p>
                İki adımlı doğrulama zorunludur. Doğrulama uygulamanızla (Google Authenticator,
                1Password vb.) kodu okutun.
              </p>
              <img
                src={setup.qr}
                alt="2FA kurulum QR kodu"
                width={200}
                height={200}
                style={{ alignSelf: "center" }}
              />
              <p className="muted">
                Elle giriş anahtarı: <span className="code">{setup.secret}</span>
              </p>
              <TextField
                label="Uygulamadaki 6 haneli kod"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <Button type="submit" variant="primary" busy={busy}>
                Doğrula ve etkinleştir
              </Button>
            </form>
          ) : (
            <div className="stack">
              <div className="alert alert-warning">
                Kurtarma kodlarını güvenli bir yere kaydedin. Bu kodlar yalnız şimdi gösterilir; her
                biri bir kez kullanılır.
              </div>
              <ul
                className="code"
                style={{ columns: 2, padding: "12px 24px" }}
                aria-label="Kurtarma kodları"
              >
                {recoveryCodes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <Button
                variant="primary"
                onClick={() => void navigate({ to: safeRedirect(redirect), replace: true })}
              >
                Kaydettim, devam et
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
