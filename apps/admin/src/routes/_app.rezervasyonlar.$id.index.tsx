import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { dayMonth } from "../components/filters.tsx";
import { ReceiptLine } from "../components/receipt.tsx";
import { RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { splitPhone } from "../components/phone-field.tsx";
import { Button, Modal, TextAreaField, TextField } from "../components/ui.tsx";
import { useToast } from "../components/toast.tsx";
import type { ReservationDetail } from "../features/reservations/types.ts";
import { del, errorMessage, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime, formatMoney, RESERVATION_STATUS, todayIso } from "../lib/format.ts";
import { isMasked, telHref, waNumber } from "../lib/phone.ts";
import { formLocale } from "../features/inquiries.tsx";
import { DocumentDialog } from "../features/reservations/document.tsx";
import { stayMoment } from "../features/reservations/reservation-list.tsx";
import { VillaScene } from "../features/villas/villa-scene.tsx";
import { useAction } from "../lib/mutation.ts";
import { CurrencyLock } from "../features/reservations/currency-lock.tsx";
import { Icon } from "../components/icon.tsx";
import "../reservations.css";
import "../content.css";
import "../reservation-detail.css";

export const Route = createFileRoute("/_app/rezervasyonlar/$id/")({
  component: guarded(["reservations.view"], ReservationPage),
});

type Dialog =
  | { kind: "status"; to: "rejected" | "cancelled" | "pending" }
  | { kind: "link" }
  | { kind: "share"; url: string }
  | { kind: "document" }
  | { kind: "delete" }
  | null;

const CONFIRM_GUARD = "Önce gelen ödemeyi yazın, sonra onaylayabilirsiniz.";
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
          const closed = r.status === "rejected" || r.status === "cancelled";
          const open = !closed;
          const canCancel = can("reservations.cancel");
          const canEdit = can("reservations.update") && !r.piiMasked;
          const canConfirm = r.status === "pending" && can("reservations.confirm_payment");
          const villa = r.villa?.realTitle ?? "Villa";
          const closedReason = closed
            ? ([...r.statusHistory].reverse().find((h) => h.toStatus === r.status)?.reason ?? null)
            : null;
          const paidPct =
            r.totalTryMinor > 0
              ? Math.min(100, Math.round((r.paidTryMinor / r.totalTryMinor) * 100))
              : 0;
          return (
            <div className="rx">
              <section className="rx-hero rd-hero">
                <div className="rx-photo" aria-hidden>
                  {r.villaPhotoUrl ? (
                    <img src={r.villaPhotoUrl} alt="" />
                  ) : (
                    <VillaScene id={r.villaId} bedrooms={r.villaBedrooms ?? null} />
                  )}
                </div>
                <div className="rx-top">
                  <Link to="/rezervasyonlar" className="rx-glass">
                    <Icon name="chevron-left" size={15} /> Rezervasyonlar
                  </Link>
                  {can("villas.view") ? (
                    <Link to="/villalar/$id" params={{ id: r.villaId }} className="rx-glass">
                      Villaya git
                    </Link>
                  ) : null}
                </div>
                <div className="rx-title">
                  <p>
                    <span className={`rx-state is-${r.status}`}>{st?.label}</span>
                    {open ? <span>{stayMoment(r, todayIso())}</span> : null}
                  </p>
                  <h1>{r.code}</h1>
                  <p className="rx-villa">{villa}</p>
                </div>
              </section>

              <dl className="rx-stay">
                <div>
                  <dt>Giriş</dt>
                  <dd>
                    <StayDay iso={r.checkIn} />
                  </dd>
                </div>
                <div className="rx-nights" aria-hidden>
                  <span>{r.nights} gece</span>
                </div>
                <div>
                  <dt>Çıkış</dt>
                  <dd>
                    <StayDay iso={r.checkOut} />
                  </dd>
                </div>
                <div className="rx-people">
                  <dt>Kişi</dt>
                  <dd>{peopleLabel(r)}</dd>
                </div>
              </dl>

              <div
                className="fq-actions rx-actions"
                role="group"
                aria-label="Rezervasyon işlemleri"
              >
                {canConfirm ? (
                  <button
                    type="button"
                    className="is-live"
                    disabled={r.paidTryMinor <= 0 || confirm.isPending}
                    title={r.paidTryMinor <= 0 ? CONFIRM_GUARD : undefined}
                    onClick={() => confirm.mutate(undefined)}
                  >
                    <Icon name="check" size={18} /> Onayla
                  </button>
                ) : null}
                {canEdit ? (
                  <Link to="/rezervasyonlar/$id/duzenle" params={{ id }} className="is-edit">
                    <Icon name="edit" size={18} /> Düzenle
                  </Link>
                ) : null}
                <button type="button" onClick={() => setDialog({ kind: "document" })}>
                  <Icon name="page" size={18} /> Rezervasyon belgesi
                </button>
                {closed && can("reservations.update") ? (
                  <button
                    type="button"
                    className="is-live"
                    onClick={() => setDialog({ kind: "status", to: "pending" })}
                  >
                    <Icon name="swap" size={18} /> Yeniden aç
                  </button>
                ) : null}
                {r.status === "pending" && canCancel ? (
                  <button
                    type="button"
                    className="is-del"
                    onClick={() => setDialog({ kind: "status", to: "rejected" })}
                  >
                    <Icon name="hide" size={18} /> Reddet
                  </button>
                ) : null}
                {open && canCancel ? (
                  <button
                    type="button"
                    className="is-del"
                    onClick={() => setDialog({ kind: "status", to: "cancelled" })}
                  >
                    <Icon name="x" size={18} /> İptal et
                  </button>
                ) : null}
                {/* Kalıcı silme: yalnız iptal edilmiş / reddedilmiş kayıt (aktif kayıt önce iptal edilir). */}
                {closed && canCancel ? (
                  <button
                    type="button"
                    className="is-del"
                    onClick={() => setDialog({ kind: "delete" })}
                  >
                    <Icon name="trash" size={18} /> Sil
                  </button>
                ) : null}
              </div>

              {closed && closedReason ? (
                <p className="rx-next is-closed" role="note">
                  {r.status === "cancelled" ? "İptal" : "Red"} gerekçesi: {closedReason}
                </p>
              ) : null}
              {canConfirm && r.paidTryMinor <= 0 ? (
                <div className="rx-next" role="note">
                  <div>
                    <strong>Ödeme bekleniyor</strong>
                    <p>Ödeme gelince tutarını yazın, sonra rezervasyonu onaylayın.</p>
                  </div>
                  {canEdit ? (
                    <Link
                      to="/rezervasyonlar/$id/duzenle"
                      params={{ id }}
                      search={{ adim: "fiyat" }}
                      className="btn btn-primary btn-md"
                    >
                      Gelen ödemeyi yaz
                    </Link>
                  ) : null}
                </div>
              ) : null}

              <div className="rx-grid">
                <div className="rx-main">
                  {closed ? null : (
                    <section className="rx-box" aria-labelledby="rd-odeme">
                      <header>
                        <h2 id="rd-odeme">Ödeme</h2>
                        <p>
                          {r.paymentPreference === "full_payment"
                            ? "Misafir tamamını önceden ödeyecek"
                            : "Misafir ön ödeme yapacak"}
                        </p>
                      </header>
                      <div className="rx-kpis">
                        <p>
                          <span>Toplam</span>
                          <strong>{formatMoney(r.totalTryMinor)}</strong>
                        </p>
                        <p className="is-paid">
                          <span>Alınan</span>
                          <strong>{formatMoney(r.paidTryMinor)}</strong>
                        </p>
                        <p className={r.payment.balanceMinor > 0 ? "is-due" : ""}>
                          <span>Kalan</span>
                          <strong>{formatMoney(r.payment.balanceMinor)}</strong>
                        </p>
                      </div>
                      <div
                        className="rx-progress"
                        role="progressbar"
                        aria-label="Tahsil edilen oran"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={paidPct}
                      >
                        <span style={{ width: `${paidPct}%` }} />
                      </div>
                      <table className="rx-pay">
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
                          <PayRow
                            label="Ön ödeme"
                            due={r.prepaymentTryMinor}
                            paid={r.prepaymentPaidTryMinor}
                          />
                          <PayRow
                            label="Kapıda ödeme"
                            due={r.remainingTryMinor}
                            paid={r.onArrivalPaidTryMinor}
                          />
                        </tbody>
                      </table>
                    </section>
                  )}

                  <section className="rx-box" aria-labelledby="rd-fiyat">
                    <h2 id="rd-fiyat">Fiyat</h2>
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
                    <p className="rx-foot">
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
                  </section>
                </div>

                <aside className="rx-side">
                  <GuestCard r={r} />

                  {can("reservations.update") &&
                  (r.status === "pending" || r.status === "confirmed") ? (
                    <section className="rx-box" aria-labelledby="rd-gonder">
                      <h2 id="rd-gonder">Misafire gönder</h2>
                      {r.status === "pending" ? (
                        <div className="rx-send">
                          <h3>Ödeme talebi</h3>
                          <p>
                            {r.email
                              ? "Misafire nasıl ödeyeceğini anlatan e-posta gider."
                              : "Misafirin e-postası yok, önce Düzenle’den ekleyin."}
                            {r.paymentLinkUrl
                              ? ` Ödeme linki: ${LINK_STATUS[r.paymentLinkStatus ?? ""] ?? "var"}.`
                              : ""}
                          </p>
                          <div className="fq-actions">
                            <button
                              type="button"
                              className="is-draft"
                              disabled={
                                !r.email || r.payment.state === "paid" || payRequest.isPending
                              }
                              onClick={() => payRequest.mutate(undefined)}
                            >
                              <Icon name="mail" size={17} /> Ödeme talebi gönder
                            </button>
                            <button type="button" onClick={() => setDialog({ kind: "link" })}>
                              <Icon name="link" size={17} />
                              {r.paymentLinkUrl ? "Linki değiştir" : "Link ekle"}
                            </button>
                            {r.paymentLinkStatus === "sent" || r.paymentLinkStatus === "pending" ? (
                              <button
                                type="button"
                                className="is-del"
                                disabled={expireLink.isPending}
                                onClick={() => expireLink.mutate(undefined)}
                              >
                                Linki geçersiz kıl
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      <div className="rx-send">
                        <h3>Paylaşım bağlantısı</h3>
                        <p>Misafir rezervasyonunu ve belgesini bu bağlantıdan görür.</p>
                        <div className="fq-actions">
                          <button
                            type="button"
                            className="is-draft"
                            disabled={share.isPending}
                            onClick={() => share.mutate(undefined)}
                          >
                            <Icon name="link" size={17} /> Yeni bağlantı
                          </button>
                          <button
                            type="button"
                            className="is-del"
                            disabled={revokeShare.isPending}
                            onClick={() => revokeShare.mutate(undefined)}
                          >
                            Eskileri kapat
                          </button>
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
              {dialog?.kind === "share" ? (
                <ShareDialog url={dialog.url} phone={r.phone} onClose={close} />
              ) : null}
              {dialog?.kind === "document" ? <DocumentDialog id={id} onClose={close} /> : null}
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
  const place = [r.city, r.country].filter(Boolean).join(", ");
  const wa = r.phone && !isMasked(r.phone) ? waNumber(r.phone) : "";
  const phone = r.phone ? readable(r.phone) : "";
  const rows: [string, ReactNode][] = [];
  if (r.locale) rows.push(["Dili", formLocale(r.locale)]);
  if (place) rows.push(["Yaşadığı yer", place]);
  if (r.address) rows.push(["Adres", r.address]);
  if (r.identityNumber)
    rows.push([
      "Kimlik / pasaport",
      identity ?? (
        <span className="rx-id" key="id">
          {r.identityNumber}
          {can("guests.view_pii") ? (
            <button
              type="button"
              title="Kimin baktığı işlem geçmişine yazılır."
              onClick={() => void reveal()}
            >
              Göster
            </button>
          ) : null}
        </span>
      ),
    ]);
  if (r.guestNames?.length) rows.push(["Kalacaklar", r.guestNames.join(", ")]);
  return (
    <section className="rx-box rx-guest" aria-labelledby="rd-misafir">
      <h2 id="rd-misafir">Misafir</h2>
      {r.piiMasked ? (
        <p className="muted">Kişisel bilgileri görme yetkiniz yok, bir kısmı gizlendi.</p>
      ) : null}
      <div className="rx-who">
        <span aria-hidden>{r.guestName.trim().slice(0, 1).toLocaleUpperCase("tr")}</span>
        <div>
          <strong>{r.guestName}</strong>
          {phone ? <p>{phone}</p> : null}
          <p>{r.email ?? "E-posta yok"}</p>
        </div>
      </div>
      {(r.phone && !isMasked(r.phone)) || (r.email && !isMasked(r.email)) ? (
        <nav className="fq-actions" aria-label="Misafirle iletişim">
          {r.phone && !isMasked(r.phone) ? (
            <a href={telHref(r.phone)} aria-label={`Ara: ${phone}`}>
              <Icon name="phone" size={17} /> Ara
            </a>
          ) : null}
          {wa ? (
            <a
              href={`https://wa.me/${wa}`}
              target="_blank"
              rel="noopener noreferrer"
              className="is-live"
            >
              <Icon name="chat" size={17} /> WhatsApp
            </a>
          ) : null}
          {r.email && !isMasked(r.email) ? (
            <a href={`mailto:${r.email}`} className="is-edit" aria-label={`E-posta: ${r.email}`}>
              <Icon name="mail" size={17} /> E-posta
            </a>
          ) : null}
        </nav>
      ) : null}
      {rows.length ? (
        <dl>
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {r.note ? (
        <div className="rx-note">
          <span>Misafir notu</span>
          <p>{r.note}</p>
        </div>
      ) : null}
      {r.internalNote ? (
        <div className="rx-note is-internal">
          <span>Bizim not</span>
          <p>{r.internalNote}</p>
        </div>
      ) : null}
      <p className="rx-meta">
        {r.source === "public" ? "Misafir siteden gönderdi" : "Panelden eklendi"},{" "}
        {formatDateTime(r.createdAt)}
      </p>
    </section>
  );
}

/** Okunur telefon: "+90 555 123 45 67"; ayrılamayan ya da maskeli değer olduğu gibi. */
const readable = (phone: string) => {
  const p = isMasked(phone) ? null : splitPhone(phone);
  return p ? `+${p.dial} ${p.national}` : phone;
};

function PayRow({ label, due, paid }: { label: string; due: number; paid: number }) {
  return (
    <tr className={due > 0 && paid >= due ? "is-done" : ""}>
      <th scope="row">{label}</th>
      <td>{formatMoney(due)}</td>
      <td>{formatMoney(paid)}</td>
    </tr>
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

function ShareDialog({ url, phone, onClose }: { url: string; phone: string; onClose: () => void }) {
  const toast = useToast();
  const wa = phone && !isMasked(phone) ? waNumber(phone) : "";
  return (
    <Modal
      open
      title="Paylaşım bağlantısı hazır"
      onClose={onClose}
      footer={<Button onClick={onClose}>Kapat</Button>}
    >
      <div className="rx-share">
        <p>
          Bu bağlantıyı şimdi gönderin. Pencere kapanınca bir daha gösterilmez, yenisi oluşturulur.
        </p>
        <span className="code" data-testid="share-url">
          {url}
        </span>
        <div className="fq-actions">
          <button
            type="button"
            className="is-draft"
            onClick={() =>
              void navigator.clipboard?.writeText(url).then(() => toast("success", "Kopyalandı."))
            }
          >
            <Icon name="copy" size={17} /> Kopyala
          </button>
          {wa ? (
            <a
              href={`https://wa.me/${wa}?text=${encodeURIComponent(url)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="is-live"
            >
              <Icon name="chat" size={17} /> WhatsApp’tan gönder
            </a>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
