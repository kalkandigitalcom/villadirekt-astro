import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  Button,
  Card,
  Checkbox,
  KeyValue,
  SelectField,
  TextAreaField,
  TextField,
} from "../../components/ui.tsx";
import { ApiError, errorMessage, post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { formatMoney, parseAmount } from "../../lib/format.ts";
import { methodLabel, usePaymentMethods, useVillaOptions, villaLabel } from "./hooks.ts";
import type { Reservation } from "./types.ts";

interface Snapshot {
  accommodationTryMinor: number;
  discountAmountTryMinor: number | null;
  cleaningTryMinor: number;
  poolHeatingTryMinor: number;
  totalTryMinor: number;
  prepaymentTryMinor: number;
  remainingTryMinor: number;
  depositTryMinor: number | null;
  exchangeRate: string | null;
  quoteCurrency: string;
}
interface Quote {
  available: boolean;
  violations: { code: string; message: string }[];
  prepayment: Snapshot;
  fullPayment: Snapshot;
}

export type ReservationBody = Record<string, unknown>;

/**
 * Rezervasyon formu (oluşturma ve düzenleme). Tutarları SUNUCU hesaplar: form yalnız tarih/villa/misafir
 * bilgisini gönderir, önizleme `/reservations/quote` ile alınır. Özel fiyat yalnız gerekçeyle.
 */
export function ReservationForm({
  initial,
  onSubmit,
  submitLabel,
  busy,
  fieldErrors,
}: {
  initial?: Reservation;
  onSubmit: (body: ReservationBody) => void;
  submitLabel: string;
  busy: boolean;
  fieldErrors: Record<string, string>;
}) {
  const can = useCan();
  const villas = useVillaOptions();
  const methods = usePaymentMethods();
  const [f, setF] = useState({
    villaId: initial?.villaId ?? "",
    checkIn: initial?.checkIn ?? "",
    checkOut: initial?.checkOut ?? "",
    poolHeating: initial?.poolHeatingRequested ?? false,
    guestName: initial && !initial.piiMasked ? initial.guestName : "",
    phone: initial && !initial.piiMasked ? initial.phone : "",
    phone2: initial && !initial.piiMasked ? (initial.phone2 ?? "") : "",
    email: initial && !initial.piiMasked ? (initial.email ?? "") : "",
    identityNumber: "",
    country: initial?.country ?? "",
    city: initial && !initial.piiMasked ? (initial.city ?? "") : "",
    address: initial && !initial.piiMasked ? (initial.address ?? "") : "",
    guests: String(initial?.guests ?? 2),
    note: initial?.note ?? "",
    paymentPreference: initial?.paymentPreference ?? "prepayment",
    paymentMethodId: initial?.paymentMethodId ?? "",
    locale: initial?.locale ?? "tr",
    custom: false,
    accommodation: "",
    cleaning: "0",
    poolHeatingAmount: "0",
    customNote: "",
    overrideStayRules: false,
    repriced: true,
  });
  const [localError, setLocalError] = useState<string | null>(null);
  const up = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const ready = Boolean(f.villaId && f.checkIn && f.checkOut && f.checkOut > f.checkIn);
  const quote = useQuery({
    queryKey: ["quote", f.villaId, f.checkIn, f.checkOut, f.poolHeating],
    queryFn: () =>
      post<Quote>("/reservations/quote", {
        villaId: f.villaId,
        checkIn: f.checkIn,
        checkOut: f.checkOut,
        poolHeating: f.poolHeating,
      }),
    enabled: ready && !f.custom,
    retry: false,
  });
  const snap = quote.data
    ? f.paymentPreference === "full_payment"
      ? quote.data.fullPayment
      : quote.data.prepayment
    : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    let customPrice = null;
    if (f.custom) {
      const accommodation = parseAmount(f.accommodation);
      const cleaning = parseAmount(f.cleaning || "0");
      const poolHeating = parseAmount(f.poolHeatingAmount || "0");
      if (!accommodation || !cleaning || !poolHeating)
        return setLocalError("Özel fiyat tutarları geçersiz.");
      if (f.customNote.trim().length < 3) return setLocalError("Özel fiyat için gerekçe zorunlu.");
      customPrice = { accommodation, cleaning, poolHeating, note: f.customNote.trim() };
    }
    const body: ReservationBody = {
      villaId: f.villaId,
      checkIn: f.checkIn,
      checkOut: f.checkOut,
      poolHeating: f.poolHeating,
      guestName: f.guestName,
      phone: f.phone,
      phone2: f.phone2 || null,
      email: f.email || null,
      identityNumber: f.identityNumber || null,
      country: f.country || null,
      city: f.city || null,
      address: f.address || null,
      guests: Number(f.guests),
      note: f.note || null,
      paymentPreference: f.paymentPreference,
      paymentMethodId: f.paymentMethodId || null,
      locale: f.locale || null,
      customPrice,
      overrideStayRules: f.overrideStayRules,
      ...(initial ? { expectedRevision: initial.revision, repriced: f.repriced } : {}),
    };
    onSubmit(body);
  };

  const err = (k: string) => fieldErrors[k];
  return (
    <form onSubmit={submit} className="stack" noValidate>
      {initial?.piiMasked ? (
        <div className="alert alert-warning">
          Misafir kişisel verilerini görme yetkiniz olmadığı için bu rezervasyonu düzenleyemezsiniz.
        </div>
      ) : null}
      {localError ? (
        <div className="alert alert-error" role="alert">
          {localError}
        </div>
      ) : null}
      <Card title="Konaklama">
        <div className="grid grid-3">
          <SelectField
            label="Villa"
            value={f.villaId}
            error={err("villaId")}
            onChange={(e) => up({ villaId: e.target.value })}
            options={[
              { value: "", label: villas.isPending ? "Yükleniyor…" : "Seçin" },
              ...(villas.data ?? [])
                .filter((v) => !v.deletedAt)
                .map((v) => ({
                  value: v.id,
                  label: villaLabel(v) + (v.isActive ? "" : " (taslak)"),
                })),
            ]}
          />
          <TextField
            label="Giriş"
            type="date"
            value={f.checkIn}
            error={err("checkIn")}
            onChange={(e) => up({ checkIn: e.target.value })}
            required
          />
          <TextField
            label="Çıkış"
            type="date"
            value={f.checkOut}
            error={err("checkOut")}
            onChange={(e) => up({ checkOut: e.target.value })}
            required
          />
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <Checkbox
            label="Havuz ısıtma"
            checked={f.poolHeating}
            onChange={(v) => up({ poolHeating: v })}
          />
          <Checkbox
            label="Konaklama kurallarını bilerek aş (denetlenir)"
            checked={f.overrideStayRules}
            onChange={(v) => up({ overrideStayRules: v })}
          />
        </div>
      </Card>

      <Card title="Fiyat önizlemesi">
        {!ready ? (
          <p className="muted">Villa ve tarihleri seçin.</p>
        ) : f.custom ? (
          <p className="muted">Özel fiyat girildi; tutarlar aşağıdaki değerlerden hesaplanır.</p>
        ) : quote.isPending ? (
          <p className="muted">Hesaplanıyor…</p>
        ) : quote.isError ? (
          <div className="alert alert-error" role="alert">
            {errorMessage(quote.error)}
          </div>
        ) : snap && quote.data ? (
          <div className="stack">
            {!quote.data.available ? (
              <div className="alert alert-error">
                Seçilen tarihler dolu.
                {initial ? " (Düzenlenen rezervasyonun kendi tarihleri de dolu görünür.)" : ""}
              </div>
            ) : null}
            {quote.data.violations.map((v) => (
              <div key={v.code} className="alert alert-warning">
                {v.message}
              </div>
            ))}
            <KeyValue
              items={[
                ["Konaklama", formatMoney(snap.accommodationTryMinor)],
                ["İndirim", formatMoney(snap.discountAmountTryMinor)],
                ["Temizlik", formatMoney(snap.cleaningTryMinor)],
                ["Havuz ısıtma", formatMoney(snap.poolHeatingTryMinor)],
                ["Toplam", <strong key="t">{formatMoney(snap.totalTryMinor)}</strong>],
                ["Ön ödeme", formatMoney(snap.prepaymentTryMinor)],
                ["Kalan", formatMoney(snap.remainingTryMinor)],
                ["Depozito", formatMoney(snap.depositTryMinor)],
                [
                  "Kur",
                  snap.exchangeRate ? `1 ${snap.quoteCurrency} = ${snap.exchangeRate} TL` : "TRY",
                ],
              ]}
            />
          </div>
        ) : null}
        <div className="stack" style={{ marginTop: 12 }}>
          <Checkbox
            label="Özel fiyat gir (gerekçe zorunlu, denetlenir)"
            checked={f.custom}
            onChange={(v) => up({ custom: v })}
          />
          {f.custom ? (
            <div className="grid grid-4">
              <TextField
                label="Konaklama (TL)"
                inputMode="decimal"
                value={f.accommodation}
                onChange={(e) => up({ accommodation: e.target.value })}
              />
              <TextField
                label="Temizlik (TL)"
                inputMode="decimal"
                value={f.cleaning}
                onChange={(e) => up({ cleaning: e.target.value })}
              />
              <TextField
                label="Havuz ısıtma (TL)"
                inputMode="decimal"
                value={f.poolHeatingAmount}
                onChange={(e) => up({ poolHeatingAmount: e.target.value })}
              />
              <TextField
                label="Gerekçe"
                value={f.customNote}
                onChange={(e) => up({ customNote: e.target.value })}
              />
            </div>
          ) : null}
          {initial ? (
            <Checkbox
              label="Tarih/villa değişirse fiyatı yeniden hesapla"
              checked={f.repriced}
              onChange={(v) => up({ repriced: v })}
            />
          ) : null}
        </div>
      </Card>

      <Card title="Misafir">
        <div className="grid grid-3">
          <TextField
            label="Ad soyad"
            value={f.guestName}
            error={err("guestName")}
            onChange={(e) => up({ guestName: e.target.value })}
            required
          />
          <TextField
            label="Telefon"
            type="tel"
            placeholder="+90…"
            value={f.phone}
            error={err("phone")}
            onChange={(e) => up({ phone: e.target.value })}
            required
          />
          <TextField
            label="İkinci telefon"
            type="tel"
            value={f.phone2}
            error={err("phone2")}
            onChange={(e) => up({ phone2: e.target.value })}
          />
          <TextField
            label="E-posta"
            type="email"
            value={f.email}
            error={err("email")}
            onChange={(e) => up({ email: e.target.value })}
          />
          <TextField
            label="TC kimlik / pasaport"
            value={f.identityNumber}
            error={err("identityNumber")}
            hint={
              initial?.identityNumber
                ? "Kayıtlı; değiştirmek için yeni değer girin (boş = korunur)."
                : undefined
            }
            onChange={(e) => up({ identityNumber: e.target.value })}
          />
          <TextField
            label="Kişi sayısı"
            type="number"
            min={1}
            max={100}
            value={f.guests}
            error={err("guests")}
            onChange={(e) => up({ guests: e.target.value })}
          />
          <TextField
            label="Ülke"
            value={f.country}
            onChange={(e) => up({ country: e.target.value })}
          />
          <TextField label="Şehir" value={f.city} onChange={(e) => up({ city: e.target.value })} />
          <SelectField
            label="İletişim dili"
            value={f.locale}
            onChange={(e) => up({ locale: e.target.value })}
            options={[
              { value: "tr", label: "Türkçe" },
              { value: "en", label: "English" },
              { value: "de", label: "Deutsch" },
            ]}
          />
        </div>
        <div style={{ marginTop: 12 }}>
          <TextAreaField
            label="Adres"
            rows={2}
            value={f.address}
            onChange={(e) => up({ address: e.target.value })}
          />
          <TextAreaField
            label="Not"
            rows={2}
            value={f.note}
            onChange={(e) => up({ note: e.target.value })}
          />
        </div>
      </Card>

      <Card title="Ödeme">
        <div className="grid grid-2">
          <SelectField
            label="Ödeme tercihi"
            value={f.paymentPreference}
            onChange={(e) =>
              up({ paymentPreference: e.target.value as "prepayment" | "full_payment" })
            }
            options={[
              { value: "prepayment", label: "Ön ödeme" },
              { value: "full_payment", label: "Tamamı" },
            ]}
          />
          <SelectField
            label="Ödeme yöntemi"
            value={f.paymentMethodId}
            error={err("paymentMethodId")}
            onChange={(e) => up({ paymentMethodId: e.target.value })}
            options={[
              { value: "", label: "Belirtilmedi" },
              ...(methods.data ?? [])
                .filter((m) => m.isActive || m.id === f.paymentMethodId)
                .map((m) => ({ value: m.id, label: methodLabel(m) })),
            ]}
          />
        </div>
      </Card>

      <div className="form-actions">
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={
            Boolean(initial?.piiMasked) ||
            !can(initial ? "reservations.update" : "reservations.create")
          }
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export const conflictMessage = (err: unknown) =>
  err instanceof ApiError && err.isConflict ? err.message : null;
