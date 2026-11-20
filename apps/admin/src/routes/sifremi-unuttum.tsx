import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button, TextField } from "../components/ui.tsx";
import { errorMessage, post } from "../lib/api.ts";

export const Route = createFileRoute("/sifremi-unuttum")({ component: ForgotPage });

function ForgotPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/auth/password-reset/request", { email });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="full-page">
      <div className="card auth-card">
        <div className="card-body stack">
          <h1>Şifre sıfırlama</h1>
          {sent ? (
            // Hesabın var olup olmadığı açıklanmaz (kullanıcı adı sızdırmama).
            <div className="alert alert-info" role="status">
              Bu adres kayıtlıysa sıfırlama bağlantısı gönderildi. E-postanızı kontrol edin.
            </div>
          ) : (
            <form onSubmit={(e) => void submit(e)} className="stack">
              {error ? (
                <div className="alert alert-error" role="alert">
                  {error}
                </div>
              ) : null}
              <TextField
                label="E-posta"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Button type="submit" variant="primary" busy={busy}>
                Bağlantı gönder
              </Button>
            </form>
          )}
          <Link to="/giris">Girişe dön</Link>
        </div>
      </div>
    </div>
  );
}
