import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import {
  Badge,
  Button,
  Card,
  KeyValue,
  Modal,
  SelectField,
  TextAreaField,
  TextField,
} from "../components/ui.tsx";
import { useToast } from "../components/toast.tsx";
import type { ReservationDetail } from "../features/reservations/types.ts";
import { del, errorMessage, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  LEDGER_KIND,
  parseAmount,
  PAYMENT_METHOD,
  PAYMENT_STATE,
  RESERVATION_STATUS,
  todayIso,
} from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/rezervasyonlar/$id/")({
  component: guarded(["reservations.view"], ReservationPage),
});

type Dialog =
  | { kind: "confirm" }
  | { kind: "status"; to: "rejected" | "cancelled" | "pending" }
  | { kind: "ledger" }
  | { kind: "void"; entryId: string; label: string }
  | { kind: "link" }
  | { kind: "expiry" }
  | { kind: "share"; url: string }
  | { kind: "voucher" }
  | null;

const STATUS_ACTION: Record<string, string> = {
  rejected: "Reddet",
  cancelled: "İptal et",
  pending: "Yeniden aç",
};

function ReservationPage() {
  const { id } = Route.useParams();
  const can = useCan();
  const q = useQuery({
    queryKey: ["reservation", id],
    queryFn: () => get<ReservationDetail>(`/reservations/${id}`),
  });
  const [dialog, setDialog] = useState<Dialog>(null);
  const invalidate = [["reservation", id], ["reservations"], ["dashboard"], ["calendar"]];
  const close = () => setDialog(null);

  const expireLink = useAction(() => post(`/reservations/${id}/payment-link/expire`), {
    success: "Ödeme linki geçersiz kılındı.",
    invalidate,
  });
  const share = useAction(() => post<{ url: string }>(`/reservations/${id}/share-links`), {
    success: "Paylaşım bağlantısı oluşturuldu.",
    onSuccess: (r) => setDialog({ kind: "share", url: r.url }),
  });
  const revokeShare = useAction(() => del<{ revoked: number }>(`/reservations/${id}/share-links`), {
    success: (r) => `${r.revoked} bağlantı iptal edildi.`,
  });

  return (
    <RequirePermission perms={["reservations.view"]}>
      <QueryView query={q}>
        {(r) => {
          const st = RESERVATION_STATUS[r.status];
          const actions: ReactNode[] = [];
          if (r.status === "pending" && can("reservations.confirm_payment"))
            actions.push(
              <Button key="c" variant="primary" onClick={() => setDialog({ kind: "confirm" })}>
                Ödemeyi onayla
              </Button>,
            );
          if (r.status === "pending" && can("reservations.cancel"))
            actions.push(
              <Button key="r" onClick={() => setDialog({ kind: "status", to: "rejected" })}>
                Reddet
              </Button>,
            );
          if ((r.status === "pending" || r.status === "confirmed") && can("reservations.cancel"))
            actions.push(
              <Button
                key="x"
                variant="danger"
                onClick={() => setDialog({ kind: "status", to: "cancelled" })}
              >
                İptal et
              </Button>,
            );
          if ((r.status === "rejected" || r.status === "cancelled") && can("reservations.update"))
            actions.push(
              <Button key="o" onClick={() => setDialog({ kind: "status", to: "pending" })}>
                Yeniden aç
              </Button>,
            );
          if (can("reservations.update") && !r.piiMasked)
            actions.push(
              <Link
                key="e"
                to="/rezervasyonlar/$id/duzenle"
                params={{ id }}
                className="btn btn-secondary btn-md"
              >
                Düzenle
              </Link>,
            );
          actions.push(
            <Button key="v" onClick={() => setDialog({ kind: "voucher" })}>
              Voucher
            </Button>,
          );
          const held =
            r.depositReceivedTryMinor - r.depositReturnedTryMinor - r.depositWithheldTryMinor;
          return (
            <div className="stack">
              <PageHeader
                title={
                  <span className="row">
                    {r.code} <Badge tone={st?.tone}>{st?.label}</Badge>{" "}
                    <Badge tone={PAYMENT_STATE[r.payment.state]?.tone}>
                      {PAYMENT_STATE[r.payment.state]?.label}
                    </Badge>
                  </span>
                }
                subtitle={`${r.villa?.realTitle ?? "Villa"} · ${formatDate(r.checkIn)} – ${formatDate(r.checkOut)} · ${r.nights} gece`}
                back={{ to: "/rezervasyonlar", label: "Rezervasyonlar" }}
                actions={<>{actions}</>}
              />
              {r.status === "pending" && r.expiresAt ? (
                <div className="alert alert-warning row" role="status">
                  Ödeme alınmazsa bu talep <strong>{formatDateTime(r.expiresAt)}</strong> tarihinde
                  otomatik reddedilir (48 saat kuralı).
                  {can("reservations.update") ? (
                    <Button size="sm" onClick={() => setDialog({ kind: "expiry" })}>
                      Süreyi uzat
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <div className="grid grid-2">
                <Card title="Tutarlar">
                  <KeyValue
                    items={[
                      ["Konaklama", formatMoney(r.accommodationTryMinor)],
                      ["İndirim", formatMoney(r.discountAmountTryMinor)],
                      ["Temizlik", formatMoney(r.cleaningTryMinor)],
                      [
                        "Havuz ısıtma",
                        r.poolHeatingRequested ? formatMoney(r.poolHeatingTryMinor) : "—",
                      ],
                      ["Toplam", <strong key="t">{formatMoney(r.totalTryMinor)}</strong>],
                      ["Ön ödeme", formatMoney(r.prepaymentTryMinor)],
                      ["Alınan", formatMoney(r.paidTryMinor)],
                      ["Kalan bakiye", formatMoney(r.payment.balanceMinor)],
                      ["Komisyon", formatMoney(r.commissionTryMinor)],
                      [
                        "Kur",
                        r.exchangeRate ? `1 ${r.quoteCurrency} = ${r.exchangeRate} TL` : "TRY",
                      ],
                      [
                        "Fiyat",
                        r.customPrice ? `Özel fiyat — ${r.customPriceNote ?? ""}` : "Fiyat motoru",
                      ],
                    ]}
                  />
                </Card>
                <GuestCard r={r} />
              </div>

              <Card
                title="Ödeme defteri"
                actions={
                  can("reservations.confirm_payment") ? (
                    <Button size="sm" onClick={() => setDialog({ kind: "ledger" })}>
                      Kayıt ekle
                    </Button>
                  ) : null
                }
              >
                {r.ledger.length === 0 ? (
                  <EmptyState title="Henüz ödeme kaydı yok" />
                ) : (
                  <DataTable
                    rows={r.ledger}
                    rowKey={(e) => e.id}
                    columns={[
                      { key: "date", header: "Tarih", render: (e) => formatDate(e.receivedOn) },
                      { key: "kind", header: "Tür", render: (e) => LEDGER_KIND[e.kind] },
                      {
                        key: "amount",
                        header: "Tutar",
                        align: "right",
                        render: (e) => (
                          <span style={e.voidedAt ? { textDecoration: "line-through" } : undefined}>
                            {formatMoney(e.amountTryMinor)}
                          </span>
                        ),
                      },
                      {
                        key: "method",
                        header: "Yöntem",
                        render: (e) => (e.method ? PAYMENT_METHOD[e.method] : "—"),
                        hideOnMobile: true,
                      },
                      {
                        key: "ref",
                        header: "Referans",
                        render: (e) => e.reference ?? "—",
                        hideOnMobile: true,
                      },
                      {
                        key: "state",
                        header: "Durum",
                        render: (e) =>
                          e.voidedAt ? (
                            <span title={e.voidReason ?? ""}>
                              <Badge tone="neutral">İptal edildi</Badge>
                            </span>
                          ) : can("reservations.confirm_payment") ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setDialog({
                                  kind: "void",
                                  entryId: e.id,
                                  label: `${LEDGER_KIND[e.kind]} ${formatMoney(e.amountTryMinor)}`,
                                })
                              }
                            >
                              İptal et
                            </Button>
                          ) : (
                            <Badge tone="success">Geçerli</Badge>
                          ),
                      },
                    ]}
                  />
                )}
                <div style={{ marginTop: 12 }}>
                  <KeyValue
                    items={[
                      ["Depozito (beklenen)", formatMoney(r.depositTryMinor)],
                      ["Depozito alındı", formatMoney(r.depositReceivedTryMinor)],
                      ["İade edildi", formatMoney(r.depositReturnedTryMinor)],
                      ["Kesildi", formatMoney(r.depositWithheldTryMinor)],
                      ["Elde tutulan", formatMoney(held)],
                    ]}
                  />
                </div>
              </Card>

              <div className="grid grid-2">
                <Card
                  title="Ödeme linki"
                  actions={
                    can("reservations.update") && r.status === "pending" ? (
                      <>
                        <Button size="sm" onClick={() => setDialog({ kind: "link" })}>
                          {r.paymentLinkUrl ? "Değiştir" : "Link ekle"}
                        </Button>
                        {r.paymentLinkStatus === "sent" || r.paymentLinkStatus === "pending" ? (
                          <Button
                            size="sm"
                            busy={expireLink.isPending}
                            onClick={() => expireLink.mutate(undefined)}
                          >
                            Geçersiz kıl
                          </Button>
                        ) : null}
                      </>
                    ) : null
                  }
                >
                  {r.paymentLinkUrl ? (
                    <KeyValue
                      items={[
                        ["Durum", r.paymentLinkStatus ?? "—"],
                        [
                          "Bağlantı",
                          <span key="u" className="code">
                            {r.paymentLinkUrl}
                          </span>,
                        ],
                      ]}
                    />
                  ) : (
                    <p className="muted">Ödeme linki yok.</p>
                  )}
                </Card>
                <Card
                  title="Misafir paylaşım bağlantısı"
                  actions={
                    can("reservations.update") &&
                    (r.status === "pending" || r.status === "confirmed") ? (
                      <>
                        <Button
                          size="sm"
                          busy={share.isPending}
                          onClick={() => share.mutate(undefined)}
                        >
                          Yeni bağlantı
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          busy={revokeShare.isPending}
                          onClick={() => revokeShare.mutate(undefined)}
                        >
                          Tümünü iptal et
                        </Button>
                      </>
                    ) : null
                  }
                >
                  <p className="muted">
                    Misafir bu bağlantıyla rezervasyonunu ve voucher'ını görür. Bağlantı yalnız
                    oluşturulduğunda gösterilir.
                  </p>
                </Card>
              </div>

              <Card title="Durum geçmişi">
                <ul className="stack" style={{ margin: 0, paddingLeft: 18 }}>
                  {r.statusHistory.map((h) => (
                    <li key={h.id}>
                      <strong>{RESERVATION_STATUS[h.toStatus]?.label}</strong> ·{" "}
                      {formatDateTime(h.changedAt)}
                      {h.changedByUserId ? "" : " · sistem"}
                      {h.reason ? <span className="muted"> — {h.reason}</span> : null}
                    </li>
                  ))}
                </ul>
              </Card>

              {dialog?.kind === "confirm" ? (
                <ConfirmPaymentDialog id={id} r={r} onClose={close} invalidate={invalidate} />
              ) : null}
              {dialog?.kind === "status" ? (
                <StatusDialog id={id} to={dialog.to} onClose={close} invalidate={invalidate} />
              ) : null}
              {dialog?.kind === "ledger" ? (
                <LedgerDialog id={id} onClose={close} invalidate={invalidate} />
              ) : null}
              {dialog?.kind === "void" ? (
                <VoidDialog
                  id={id}
                  entryId={dialog.entryId}
                  label={dialog.label}
                  onClose={close}
                  invalidate={invalidate}
                />
              ) : null}
              {dialog?.kind === "link" ? (
                <LinkDialog
                  id={id}
                  current={r.paymentLinkUrl}
                  onClose={close}
                  invalidate={invalidate}
                />
              ) : null}
              {dialog?.kind === "expiry" ? (
                <ExpiryDialog
                  id={id}
                  current={r.expiresAt}
                  onClose={close}
                  invalidate={invalidate}
                />
              ) : null}
              {dialog?.kind === "share" ? <ShareDialog url={dialog.url} onClose={close} /> : null}
              {dialog?.kind === "voucher" ? <VoucherDialog id={id} onClose={close} /> : null}
            </div>
          );
        }}
      </QueryView>
    </RequirePermission>
  );
}

function GuestCard({ r }: { r: ReservationDetail }) {
  const can = useCan();
  const toast = useToast();
  const [identity, setIdentity] = useState<string | null>(null);
  const reveal = async () => {
    try {
      setIdentity(
        (await get<{ identityNumber: string | null }>(`/reservations/${r.id}/identity`))
          .identityNumber ?? "—",
      );
    } catch (err) {
      toast("error", errorMessage(err));
    }
  };
  return (
    <Card title="Misafir">
      {r.piiMasked ? (
        <p className="muted" style={{ marginTop: 0 }}>
          Kişisel veriler maskelendi (yetki gerekli).
        </p>
      ) : null}
      <KeyValue
        items={[
          ["Ad soyad", r.guestName],
          ["Telefon", r.phone],
          ["E-posta", r.email ?? "—"],
          ["Kişi", r.guests ?? "—"],
          [
            "Kimlik / pasaport",
            identity ?? (
              <span className="row" key="id">
                {r.identityNumber ?? "—"}
                {r.identityNumber && can("guests.view_pii") ? (
                  <Button size="sm" variant="ghost" onClick={() => void reveal()}>
                    Göster (kayda geçer)
                  </Button>
                ) : null}
              </span>
            ),
          ],
          ["Ülke / şehir", [r.country, r.city].filter(Boolean).join(" / ") || "—"],
          ["Adres", r.address ?? "—"],
          ["Not", r.note ?? "—"],
          ["Kaynak", r.source === "public" ? "Site" : "Panel"],
          ["Oluşturma", formatDateTime(r.createdAt)],
        ]}
      />
    </Card>
  );
}

type DialogProps = { id: string; onClose: () => void; invalidate: unknown[][] };

function FormDialog({
  title,
  onClose,
  onSubmit,
  busy,
  submitLabel,
  danger,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
  submitLabel: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant={danger ? "danger" : "primary"} busy={busy} onClick={onSubmit}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form className="stack" onSubmit={(e) => (e.preventDefault(), onSubmit())}>
        {children}
      </form>
    </Modal>
  );
}

function PaymentFields({
  v,
  set,
  errors,
  kind,
}: {
  v: Record<string, string>;
  set: (k: string, val: string) => void;
  errors: Record<string, string>;
  kind?: boolean;
}) {
  return (
    <div className="grid grid-2">
      {kind ? (
        <SelectField
          label="Tür"
          value={v["kind"] ?? "payment"}
          onChange={(e) => set("kind", e.target.value)}
          options={Object.entries(LEDGER_KIND).map(([value, label]) => ({ value, label }))}
        />
      ) : null}
      <TextField
        label="Tutar (TL)"
        inputMode="decimal"
        value={v["amount"] ?? ""}
        error={errors["amount"]}
        onChange={(e) => set("amount", e.target.value)}
        required
      />
      <SelectField
        label="Yöntem"
        value={v["method"] ?? ""}
        onChange={(e) => set("method", e.target.value)}
        options={[
          { value: "", label: "—" },
          ...Object.entries(PAYMENT_METHOD).map(([value, label]) => ({ value, label })),
        ]}
      />
      <TextField
        label="Alındığı gün"
        type="date"
        value={v["receivedOn"] ?? ""}
        error={errors["receivedOn"]}
        onChange={(e) => set("receivedOn", e.target.value)}
        required
      />
      <TextField
        label="Referans (dekont no vb.)"
        value={v["reference"] ?? ""}
        onChange={(e) => set("reference", e.target.value)}
      />
      <TextField
        label="Not"
        value={v["note"] ?? ""}
        onChange={(e) => set("note", e.target.value)}
      />
    </div>
  );
}

function usePaymentForm(initial: Record<string, string>) {
  const [v, setV] = useState<Record<string, string>>({
    receivedOn: todayIso(),
    method: "",
    ...initial,
  });
  const [err, setErr] = useState<string | null>(null);
  const body = () => {
    const amount = parseAmount(v["amount"] ?? "");
    if (!amount) {
      setErr("Tutar geçersiz.");
      return null;
    }
    setErr(null);
    return {
      amount,
      method: v["method"] || null,
      receivedOn: v["receivedOn"],
      reference: v["reference"] || null,
      note: v["note"] || null,
      ...(v["kind"] ? { kind: v["kind"] } : {}),
    };
  };
  return { v, set: (k: string, val: string) => setV((x) => ({ ...x, [k]: val })), err, body };
}

function ConfirmPaymentDialog({
  id,
  r,
  onClose,
  invalidate,
}: DialogProps & { r: ReservationDetail }) {
  const f = usePaymentForm({ amount: (r.prepaymentTryMinor / 100).toFixed(2) });
  const m = useAction((b: object) => post(`/reservations/${id}/confirm-payment`, b), {
    success: "Ödeme kaydedildi, rezervasyon onaylandı.",
    invalidate,
    onSuccess: onClose,
  });
  return (
    <FormDialog
      title="Ödemeyi onayla"
      onClose={onClose}
      busy={m.isPending}
      submitLabel="Kaydet ve onayla"
      onSubmit={() => {
        const b = f.body();
        if (b) m.mutate(b);
      }}
    >
      <p className="muted">
        Tahsilat kaydı, rezervasyon onayı ve ödeme linkinin "ödendi" olması tek işlemde yapılır;
        misafire onay e-postası gider.
      </p>
      {f.err ? (
        <div className="alert alert-error" role="alert">
          {f.err}
        </div>
      ) : null}
      <PaymentFields v={f.v} set={f.set} errors={m.fieldErrors} />
    </FormDialog>
  );
}

function LedgerDialog({ id, onClose, invalidate }: DialogProps) {
  const f = usePaymentForm({ kind: "payment" });
  const m = useAction((b: object) => post(`/reservations/${id}/ledger`, b), {
    success: "Defter kaydı eklendi.",
    invalidate,
    onSuccess: onClose,
  });
  return (
    <FormDialog
      title="Ödeme defterine kayıt"
      onClose={onClose}
      busy={m.isPending}
      submitLabel="Kaydet"
      onSubmit={() => {
        const b = f.body();
        if (b) m.mutate(b);
      }}
    >
      {f.err ? (
        <div className="alert alert-error" role="alert">
          {f.err}
        </div>
      ) : null}
      <PaymentFields v={f.v} set={f.set} errors={m.fieldErrors} kind />
    </FormDialog>
  );
}

function ReasonDialog({
  title,
  submitLabel,
  danger,
  onClose,
  run,
  busy,
  hint,
  required = true,
}: {
  title: string;
  submitLabel: string;
  danger?: boolean;
  onClose: () => void;
  run: (reason: string | null) => void;
  busy: boolean;
  hint?: string;
  required?: boolean;
}) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | undefined>();
  return (
    <FormDialog
      title={title}
      onClose={onClose}
      busy={busy}
      submitLabel={submitLabel}
      danger={danger ?? false}
      onSubmit={() => {
        if (required && reason.trim().length < 3)
          return setErr("Gerekçe zorunlu (en az 3 karakter).");
        run(reason.trim() || null);
      }}
    >
      {hint ? <p className="muted">{hint}</p> : null}
      <TextAreaField
        label="Gerekçe"
        rows={3}
        value={reason}
        error={err}
        onChange={(e) => setReason(e.target.value)}
      />
    </FormDialog>
  );
}

function StatusDialog({
  id,
  to,
  onClose,
  invalidate,
}: DialogProps & { to: "rejected" | "cancelled" | "pending" }) {
  const m = useAction(
    (reason: string | null) => post(`/reservations/${id}/status`, { to, reason }),
    { success: "Durum güncellendi.", invalidate, onSuccess: onClose },
  );
  return (
    <ReasonDialog
      title={STATUS_ACTION[to] ?? "Durum"}
      submitLabel={STATUS_ACTION[to] ?? "Kaydet"}
      danger={to !== "pending"}
      onClose={onClose}
      busy={m.isPending}
      run={(r) => m.mutate(r)}
      hint={
        to === "pending"
          ? "Takvim boşsa talep yeniden açılır; otomatik ret süresi kaldırılır (admin yönetiminde)."
          : "Takvim aynı işlemde açılır. İade gerekiyorsa ödeme defterine ayrıca girilir."
      }
    />
  );
}

function VoidDialog({
  id,
  entryId,
  label,
  onClose,
  invalidate,
}: DialogProps & { entryId: string; label: string }) {
  const m = useAction(
    (reason: string | null) => post(`/reservations/${id}/ledger/${entryId}/void`, { reason }),
    { success: "Kayıt iptal edildi.", invalidate, onSuccess: onClose },
  );
  return (
    <ReasonDialog
      title={`Kaydı iptal et: ${label}`}
      submitLabel="İptal et"
      danger
      onClose={onClose}
      busy={m.isPending}
      run={(r) => m.mutate(r)}
      hint="Kayıt silinmez; iptal edildi olarak işaretlenir ve denetlenir."
    />
  );
}

function LinkDialog({
  id,
  current,
  onClose,
  invalidate,
}: DialogProps & { current: string | null }) {
  const [url, setUrl] = useState(current ?? "");
  const m = useAction(() => put(`/reservations/${id}/payment-link`, { url }), {
    success: "Ödeme linki kaydedildi; misafire e-posta gönderilecek.",
    invalidate,
    onSuccess: onClose,
  });
  return (
    <FormDialog
      title="Ödeme linki"
      onClose={onClose}
      busy={m.isPending}
      submitLabel="Kaydet ve gönder"
      onSubmit={() => m.mutate(undefined)}
    >
      <TextField
        label="Bağlantı (https)"
        type="url"
        value={url}
        error={m.fieldErrors["url"]}
        onChange={(e) => setUrl(e.target.value)}
      />
    </FormDialog>
  );
}

function ExpiryDialog({
  id,
  current,
  onClose,
  invalidate,
}: DialogProps & { current: string | null }) {
  const base = current ? new Date(new Date(current).getTime() + 24 * 3_600_000) : new Date();
  const local = new Date(base.getTime() - base.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
  const [until, setUntil] = useState(local);
  const [reason, setReason] = useState("");
  const m = useAction(
    () => post(`/reservations/${id}/expiry`, { until: new Date(until).toISOString(), reason }),
    { success: "Son tarih uzatıldı.", invalidate, onSuccess: onClose },
  );
  return (
    <FormDialog
      title="Otomatik ret süresini uzat"
      onClose={onClose}
      busy={m.isPending}
      submitLabel="Uzat"
      onSubmit={() => m.mutate(undefined)}
    >
      <p className="muted">
        Yeni tarih mevcut tarihten sonra ve en fazla 30 gün ileri olabilir. İşlem denetim kaydına
        yazılır.
      </p>
      <TextField
        label="Yeni son tarih"
        type="datetime-local"
        value={until}
        error={m.fieldErrors["until"]}
        onChange={(e) => setUntil(e.target.value)}
      />
      <TextAreaField
        label="Gerekçe"
        rows={2}
        value={reason}
        error={m.fieldErrors["reason"]}
        onChange={(e) => setReason(e.target.value)}
      />
    </FormDialog>
  );
}

function ShareDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const toast = useToast();
  return (
    <Modal
      open
      title="Paylaşım bağlantısı"
      onClose={onClose}
      footer={<Button onClick={onClose}>Kapat</Button>}
    >
      <div className="stack">
        <div className="alert alert-warning">
          Bu bağlantı yalnız şimdi gösterilir. Misafire iletin; kaybolursa yenisini oluşturun.
        </div>
        <span className="code" data-testid="share-url">
          {url}
        </span>
        <Button
          onClick={() =>
            void navigator.clipboard?.writeText(url).then(() => toast("success", "Kopyalandı."))
          }
        >
          Kopyala
        </Button>
      </div>
    </Modal>
  );
}

function VoucherDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["voucher", id],
    queryFn: () =>
      get<
        Record<string, unknown> & {
          code: string;
          villaTitle: string;
          checkIn: string;
          checkOut: string;
          nights: number;
          guestName: string;
          guests: number | null;
          totalMinor: number;
          paidMinor: number;
          balanceMinor: number;
          depositMinor: number | null;
        }
      >(`/reservations/${id}/voucher`),
  });
  return (
    <Modal
      open
      wide
      title="Voucher"
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => window.print()}>Yazdır</Button>
          <Button onClick={onClose}>Kapat</Button>
        </>
      }
    >
      <QueryView query={q}>
        {(v) => (
          <KeyValue
            items={[
              ["Kod", v.code],
              ["Villa", v.villaTitle],
              ["Misafir", v.guestName],
              ["Kişi", v.guests ?? "—"],
              ["Giriş", formatDate(v.checkIn)],
              ["Çıkış", formatDate(v.checkOut)],
              ["Gece", v.nights],
              ["Toplam", formatMoney(v.totalMinor)],
              ["Alınan", formatMoney(v.paidMinor)],
              ["Kalan", formatMoney(v.balanceMinor)],
              ["Depozito", formatMoney(v.depositMinor)],
            ]}
          />
        )}
      </QueryView>
    </Modal>
  );
}
