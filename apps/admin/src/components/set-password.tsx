import { Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ApiError, errorMessage, post } from "../lib/api.ts";
import { Button, TextField } from "./ui.tsx";

/** Davet kabulü ve şifre sıfırlama: token URL fragment'ında (#) gelir, sunucu loglarına düşmez. */
export function SetPasswordForm({ purpose }: { purpose: "invite" | "reset" }) {
  const token = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setError("Şifreler aynı değil.");
    setBusy(true);
    setError(null);
    try {
      await post(purpose === "invite" ? "/auth/invite/accept" : "/auth/password-reset/confirm", {
        token,
        newPassword: pw,
      });
      setDone(true);
      history.replaceState(null, "", window.location.pathname);
    } catch (err) {
      setError(
        err instanceof ApiError && err.issues.length
          ? err.issues.map((i) => i.message).join(" ")
          : errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="full-page">
      <div className="card auth-card">
        <div className="card-body stack">
          <h1>{purpose === "invite" ? "Hesabınızı oluşturun" : "Yeni şifre belirleyin"}</h1>
          {!token ? (
            <div className="alert alert-error" role="alert">
              Bağlantı geçersiz veya eksik.
            </div>
          ) : done ? (
            <div className="stack">
              <div className="alert alert-info" role="status">
                Şifreniz kaydedildi. Giriş yapıp iki adımlı doğrulamayı kurabilirsiniz.
              </div>
              <Link to="/giris">Giriş yap</Link>
            </div>
          ) : (
            <form onSubmit={(e) => void submit(e)} className="stack">
              {error ? (
                <div className="alert alert-error" role="alert">
                  {error}
                </div>
              ) : null}
              <TextField
                label="Yeni şifre"
                type="password"
                autoComplete="new-password"
                hint="En az 12 karakter; bilinen sızdırılmış şifreler kabul edilmez."
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                required
              />
              <TextField
                label="Yeni şifre (tekrar)"
                type="password"
                autoComplete="new-password"
                value={pw2}
                onChange={(e) => setPw2(e.target.value)}
                required
              />
              <Button type="submit" variant="primary" busy={busy}>
                Kaydet
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
