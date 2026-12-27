import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { dayMonth } from "../components/filters.tsx";
import { ReceiptLine } from "../components/receipt.tsx";
import { RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Badge, Button, KeyValue, Modal, TextAreaField, TextField } from "../components/ui.tsx";
import { useToast } from "../components/toast.tsx";
import type { ReservationDetail } from "../features/reservations/types.ts";
import { del, errorMessage, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDate, formatDateTime, formatMoney, RESERVATION_STATUS } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { CurrencyLock } from "../features/reservations/currency-lock.tsx";
import { Icon } from "../components/icon.tsx";
import "../reservations.css";

export const Route = createFileRoute("/_app/rezervasyonlar/$id/")({
  component: guarded(["reservations.view"], ReservationPage),
});

type Dialog =
  | { kind: "status"; to: "rejected" | "cancelled" | "pending" }
  | { kind: "link" }
  | { kind: "share"; url: string }
  | { kind: "voucher" }
  | { kind: "delete" }
  | null;

const CONFIRM_GUARD =
  "Ödeme alınmadan rezervasyon onaylanamaz. Önce Düzenle'den 'Yapılmış ön ödeme' ya da 'Yapılmış kapıda ödeme' alanını doldurun.";
const LINK_STATUS: Record<string, string> = {
  pending: "Hazır",
  sent: "Gönderildi",
  paid: "Ödendi",
  expired: "Geçersiz",
};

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
  // Onay (eski sistemle aynı): ayrı ödeme penceresi yok; alınan tutar > 0 ise durum "Onaylandı" yapılır.
  const confirm = useAction(() => post(`/reservations/${id}/status`, { to: "confirmed" }), {
    success: "Rezervasyon onaylandı; misafire onay e-postası gönderilecek.",
    invalidate,
  });
  const payRequest = useAction(
    () => post<{ template: string }>(`/reservations/${id}/payment-request`),
    { success: "Ödeme talebi e-postası gönderilecek.", invalidate },
  );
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
          const closed = r.status === "rejected" || r.status === "cancelled";
          if (r.status === "pending" && can("reservations.confirm_payment"))
            actions.push(
              <Button
                key="c"
                variant="primary"
                busy={confirm.isPending}
                disabled={r.paidTryMinor <= 0}
                title={r.paidTryMinor <= 0 ? CONFIRM_GUARD : undefined}
                onClick={() => confirm.mutate(undefined)}
              >
                Onayla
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
          // Kalıcı silme: yalnız iptal edilmiş / reddedilmiş kayıt (aktif kayıt önce iptal edilir).
          if (closed && can("reservations.cancel"))
            actions.push(
              <Button key="d" variant="danger" onClick={() => setDialog({ kind: "delete" })}>
                Sil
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
          const closedReason = closed
            ? ([...r.statusHistory].reverse().find((h) => h.toStatus === r.status)?.reason ?? null)
            : null;
          const paidPct =
            r.totalTryMinor > 0
              ? Math.min(100, Math.round((r.paidTryMinor / r.totalTryMinor) * 100))
              : 0;
          return (
            <div className="rd">
              <section className="rd-hero">
                <div className="rd-hero-main">
                  <Link to="/rezervasyonlar" className="back-link">
                    <Icon name="chevron-left" size={15} /> Rezervasyonlar
                  </Link>
                  <div className="rd-title-row">
                    <h1>{r.code}</h1>
                    <Badge tone={st?.tone}>{st?.label}</Badge>
                    <span className={`src-chip src-${r.source}`}>
                      {r.source === "public" ? "Site" : "Panel"}
                    </span>
                  </div>
                  <p className="subtitle">
                    {r.villa?.realTitle ?? "Villa"} · {formatDate(r.checkIn)} –{" "}
                    {formatDate(r.checkOut)} · {r.nights} gece
                  </p>
                </div>
                <div className="rd-actions" aria-label="Rezervasyon işlemleri">
                  {actions}
                </div>
              </section>

              <dl className="rd-stay">
                <div className="rd-stay-item">
                  <dt>Giriş</dt>
                  <dd>
                    <StayDay iso={r.checkIn} />
                  </dd>
                </div>
                <div className="rd-stay-arrow" aria-hidden>
                  <span>{r.nights} gece</span>
                </div>
                <div className="rd-stay-item">
                  <dt>Çıkış</dt>
                  <dd>
                    <StayDay iso={r.checkOut} />
                  </dd>
                </div>
                <div className="rd-stay-item">
                  <dt>Villa</dt>
                  <dd className="rd-stay-text">{r.villa?.realTitle ?? "—"}</dd>
                </div>
                <div className="rd-stay-item">
                  <dt>Kişi</dt>
                  <dd className="rd-stay-text">{peopleLabel(r)}</dd>
                </div>
              </dl>

              {closed && closedReason ? (
                <p className="muted rd-guard" role="note">
                  {r.status === "cancelled" ? "İptal" : "Red"} gerekçesi: {closedReason}
                </p>
              ) : null}
              {r.status === "pending" &&
              r.paidTryMinor <= 0 &&
              can("reservations.confirm_payment") ? (
                <p className="muted rd-guard" role="note">
                  Onaylamak için önce Düzenle'den yapılmış ön ödemeyi ya da yapılmış kapıda ödemeyi
                  girin.
                </p>
              ) : null}

              <div className="rd-grid">
                <div className="rd-main">
                  {closed ? null : (
                    <section className="card rd-money" aria-labelledby="rd-odeme">
                      <div className="card-body">
                        <h2 id="rd-odeme" className="rd-h">
                          Ödeme
                          <span className="rd-h-note">
                            {r.paymentPreference === "full_payment" ? "Tamamı" : "Ön ödeme"} tercih
                            edildi
                          </span>
                        </h2>
                        <div className="rd-kpis">
                          <div>
                            <span>Toplam</span>
                            <strong>{formatMoney(r.totalTryMinor)}</strong>
                          </div>
                          <div>
                            <span>Alınan</span>
                            <strong className="is-paid">{formatMoney(r.paidTryMinor)}</strong>
                          </div>
                          <div>
                            <span>Kalan</span>
                            <strong className={r.payment.balanceMinor > 0 ? "is-due" : ""}>
                              {formatMoney(r.payment.balanceMinor)}
                            </strong>
                          </div>
                        </div>
                        <div
                          className="rd-progress"
                          role="progressbar"
                          aria-label="Tahsil edilen oran"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={paidPct}
                        >
                          <span style={{ width: `${paidPct}%` }} />
                        </div>
                        <table className="rd-paytable">
                          <thead>
                            <tr>
                              <th scope="col">
                                <span className="sr-only">Ödeme</span>
                              </th>
                              <th scope="col">Yapılacak</th>
                              <th scope="col">Yapılmış</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <th scope="row">Ön ödeme</th>
                              <td>{formatMoney(r.prepaymentTryMinor)}</td>
                              <td>{formatMoney(r.prepaymentPaidTryMinor)}</td>
                            </tr>
                            <tr>
                              <th scope="row">Kapıda ödeme</th>
                              <td>{formatMoney(r.remainingTryMinor)}</td>
                              <td>{formatMoney(r.onArrivalPaidTryMinor)}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  <section className="card rd-money" aria-labelledby="rd-fiyat">
                    <div className="card-body">
                      <h2 id="rd-fiyat" className="rd-h">
                        Fiyat
                      </h2>
                      <CurrencyLock v={r} />
                      <dl className="receipt">
                        {/* Konaklama indirimsiz yazılır, dönem indirimi altında düşülür: satırlar toplanınca
                            toplamı verir (konaklama + temizlik + havuz − özel indirim − dönem indirimi). */}
                        <ReceiptLine
                          label={`Konaklama Ücreti (${r.nights} gece)`}
                          value={formatMoney(
                            r.accommodationTryMinor + (r.discountAmountTryMinor ?? 0),
                          )}
                        />
                        {r.cleaningTryMinor > 0 ? (
                          <ReceiptLine
                            label="Temizlik Ücreti"
                            value={formatMoney(r.cleaningTryMinor)}
                          />
                        ) : null}
                        {r.poolHeatingRequested && r.poolHeatingTryMinor > 0 ? (
                          <ReceiptLine
                            label="Havuz Isıtma Ücreti"
                            value={formatMoney(r.poolHeatingTryMinor)}
                          />
                        ) : null}
                        {r.ownerDiscountTryMinor > 0 ? (
                          <ReceiptLine
                            label="Özel indirim (emlak sahibi)"
                            value={`−${formatMoney(r.ownerDiscountTryMinor)}`}
                          />
                        ) : null}
                        {r.companyDiscountTryMinor > 0 ? (
                          <ReceiptLine
                            label="Özel indirim (firma)"
                            value={`−${formatMoney(r.companyDiscountTryMinor)}`}
                          />
                        ) : null}
                        {(r.discountAmountTryMinor ?? 0) > 0 ? (
                          <ReceiptLine
                            label="Dönem indirimi"
                            value={`−${formatMoney(r.discountAmountTryMinor ?? 0)}`}
                          />
                        ) : null}
                        <ReceiptLine label="Toplam" value={formatMoney(r.totalTryMinor)} strong />
                      </dl>
                      <p className="rd-foot">
                        {r.depositTryMinor ? (
                          <span>
                            Hasar depozitosu <b>{formatMoney(r.depositTryMinor)}</b> (toplama dahil
                            değil)
                          </span>
                        ) : null}
                        <span>
                          Komisyon <b>{formatMoney(r.commissionTryMinor)}</b>
                        </span>
                      </p>
                    </div>
                  </section>
                </div>

                <aside className="rd-side">
                  <GuestCard r={r} />

                  {can("reservations.update") &&
                  (r.status === "pending" || r.status === "confirmed") ? (
                    <section className="card rd-send" aria-labelledby="rd-gonder">
                      <div className="card-body">
                        <h2 id="rd-gonder" className="rd-h">
                          Misafire gönder
                        </h2>
                        {r.status === "pending" ? (
                          <div className="rd-send-row">
                            <div>
                              <p className="rd-send-title">Ödeme talebi</p>
                              <p className="rd-send-desc">
                                Ödeme yöntemine göre ödeme linki, banka veya PayPal bilgileri
                                e-postayla gider.
                                {r.paymentLinkUrl
                                  ? ` Link: ${LINK_STATUS[r.paymentLinkStatus ?? ""] ?? "—"}.`
                                  : ""}
                              </p>
                            </div>
                            <div className="rd-send-btns">
                              <Button
                                size="sm"
                                variant="primary"
                                busy={payRequest.isPending}
                                disabled={!r.email || r.payment.state === "paid"}
                                onClick={() => payRequest.mutate(undefined)}
                              >
                                Ödeme talebi gönder
                              </Button>
                              <Button size="sm" onClick={() => setDialog({ kind: "link" })}>
                                {r.paymentLinkUrl ? "Linki değiştir" : "Link ekle"}
                              </Button>
                              {r.paymentLinkStatus === "sent" ||
                              r.paymentLinkStatus === "pending" ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  busy={expireLink.isPending}
                                  onClick={() => expireLink.mutate(undefined)}
                                >
                                  Linki geçersiz kıl
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                        <div className="rd-send-row">
                          <div>
                            <p className="rd-send-title">Paylaşım bağlantısı</p>
                            <p className="rd-send-desc">
                              Misafir rezervasyonunu ve voucher'ını bu bağlantıdan görür.
                            </p>
                          </div>
                          <div className="rd-send-btns">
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
                          </div>
                        </div>
                      </div>
                    </section>
                  ) : null}
                </aside>
              </div>

              {dialog?.kind === "status" ? (
                <StatusDialog id={id} to={dialog.to} onClose={close} invalidate={invalidate} />
              ) : null}
              {dialog?.kind === "link" ? (
                <LinkDialog
                  id={id}
                  current={r.paymentLinkUrl}
                  onClose={close}
                  invalidate={invalidate}
                />
              ) : null}
              {dialog?.kind === "share" ? <ShareDialog url={dialog.url} onClose={close} /> : null}
              {dialog?.kind === "voucher" ? <VoucherDialog id={id} onClose={close} /> : null}
              {dialog?.kind === "delete" ? (
                <DeleteDialog id={id} code={r.code} onClose={close} />
              ) : null}
            </div>
          );
        }}
      </QueryView>
    </RequirePermission>
  );
}

const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
function StayDay({ iso }: { iso: string }) {
  const d = dayMonth(iso);
  const wd = DAYS[new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay()];
  return (
    <span className="stay-day">
      <b>{d.day}</b>
      <span>
        {d.month} {d.year}
        <small>{wd}</small>
      </span>
    </span>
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
  const place = [r.country, r.city].filter(Boolean).join(" / ");
  const rows: [string, ReactNode][] = [];
  if (place) rows.push(["Ülke / şehir", place]);
  if (r.address) rows.push(["Adres", r.address]);
  if (r.identityNumber)
    rows.push([
      "Kimlik / pasaport",
      identity ?? (
        <span className="row" key="id">
          {r.identityNumber}
          {can("guests.view_pii") ? (
            <Button size="sm" variant="ghost" onClick={() => void reveal()}>
              Göster (kayda geçer)
            </Button>
          ) : null}
        </span>
      ),
    ]);
  return (
    <section className="card rd-guest" aria-labelledby="rd-misafir">
      <div className="card-body">
        <h2 id="rd-misafir" className="rd-h">
          Misafir
        </h2>
        {r.piiMasked ? (
          <p className="muted rd-empty-line">Kişisel veriler maskelendi (yetki gerekli).</p>
        ) : null}
        <p className="rd-guest-name">{r.guestName}</p>
        <div className="rd-contact">
          {r.phone ? (
            <a href={`tel:${r.phone.replace(/\s/g, "")}`} aria-label={`Telefon: ${r.phone}`}>
              {r.phone}
            </a>
          ) : null}
          {r.email ? (
            <a href={`mailto:${r.email}`} aria-label={`E-posta: ${r.email}`}>
              {r.email}
            </a>
          ) : (
            <span className="muted">E-posta yok</span>
          )}
        </div>
        {rows.length ? (
          <dl className="rd-facts">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {r.note ? (
          <div className="rd-note">
            <span>Misafir notu</span>
            <p>{r.note}</p>
          </div>
        ) : null}
        {r.internalNote ? (
          <div className="rd-note is-internal">
            <span>Bizim not</span>
            <p>{r.internalNote}</p>
          </div>
        ) : null}
        <p className="rd-meta">
          {r.source === "public" ? "Siteden" : "Panelden"} oluşturuldu ·{" "}
          {formatDateTime(r.createdAt)}
        </p>
      </div>
    </section>
  );
}

/** "4 kişi (2 yetişkin, 2 çocuk)" — çocuk yoksa yalnız kişi sayısı. */
function peopleLabel(r: { guests: number | null; children?: number | null }) {
  if (!r.guests) return "—";
  const kids = r.children ?? 0;
  return kids > 0
    ? `${r.guests} kişi (${r.guests - kids} yetişkin, ${kids} çocuk)`
    : `${r.guests} kişi`;
}

type DialogProps = { id: string; onClose: () => void; invalidate: unknown[][] };

function FormDialog({
  title,
  onClose,
  onSubmit,
  busy,
  submitLabel,
  danger,
  submitDisabled,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
  submitLabel: string;
  danger?: boolean;
  /** Alan tamamlanmamışsa (ör. tarih var, saat yok) gönderim kapalı. */
  submitDisabled?: boolean;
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
          <Button
            variant={danger ? "danger" : "primary"}
            busy={busy}
            disabled={submitDisabled}
            onClick={onSubmit}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => (e.preventDefault(), submitDisabled ? undefined : onSubmit())}
      >
        {children}
      </form>
    </Modal>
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

/** Kalıcı silme onayı: geri alınamaz; silinince rezervasyon listesine dönülür. */
function DeleteDialog({ id, code, onClose }: { id: string; code: string; onClose: () => void }) {
  const navigate = useNavigate();
  const m = useAction(() => del(`/reservations/${id}`), {
    success: `${code} silindi.`,
    invalidate: [["reservations"], ["dashboard"], ["calendar"]],
    onSuccess: () => {
      onClose();
      void navigate({ to: "/rezervasyonlar" });
    },
  });
  return (
    <FormDialog
      title="Rezervasyonu sil"
      submitLabel="Kalıcı olarak sil"
      danger
      busy={m.isPending}
      onClose={onClose}
      onSubmit={() => m.mutate(undefined)}
    >
      <p style={{ margin: 0 }}>
        <strong>{code}</strong> kalıcı olarak silinecek: durum geçmişi, paylaşım bağlantıları ve
        gönderilmemiş e-postaları da silinir. <strong>Bu işlem geri alınamaz.</strong>
      </p>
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
          ? "Takvim boşsa talep yeniden açılır."
          : "Takvim aynı işlemde açılır; misafire iptal e-postası gönderilir."
      }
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
