import { DateRangeField } from "../../components/date-picker.tsx";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmptyState, QueryView } from "../../components/states.tsx";
import { Link } from "@tanstack/react-router";
import { Button, Card, Checkbox, Modal, SelectField, TextField } from "../../components/ui.tsx";
import { del, get, post, put } from "../../lib/api.ts";
import { useCan, useMe } from "../../lib/auth.ts";
import {
  amountToMinor,
  formatDate,
  formatMoney,
  minorToAmount,
  parseAmount,
} from "../../lib/format.ts";
import { villaSaveBody } from "./general-form.tsx";
import { MessagePricesDialog } from "./price-message-dialog.tsx";
import type { VillaDetail } from "./types.ts";
import { isIsoDate, rangeTr } from "../../lib/dates.ts";
import { useAction } from "../../lib/mutation.ts";
import {
  type DiscountRow,
  overlapping,
  type Period,
  type PriceRow,
  priceTone,
  usePriceOverlay,
} from "./price-calendar.tsx";
import { Icon } from "../../components/icon.tsx";

interface Overview {
  prices: PriceRow[];
  discounts: DiscountRow[];
  coverage: {
    from: string;
    to: string;
    unpriced: { firstNight: string; lastNight: string; nights: number }[];
  };
}

/**
 * Fiyat ve indirim dönemleri. "Çakışırsa reddet" (varsayılan) veya "üzerine yaz" (aralıktaki dönemler
 * kırpılır/bölünür; ayrı izin). Eksik geceler aralık olarak gösterilir.
 */
const DAY = 86_400_000;
const dayIdx = (from: string, iso: string) =>
  Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

/**
 * Önümüzdeki 12 ayın fiyat kapsaması (T6): fiyatlı dönemler tek renk tonunda gecelik fiyata göre koyulaşır,
 * fiyatsız geceler kırmızı taralı; indirimler ayrı şeritte. Veri yalnız /prices yanıtından.
 */
function PriceTimeline({ overview: o, currency }: { overview: Overview; currency: string }) {
  const total = Math.max(1, dayIdx(o.coverage.from, o.coverage.to) + 1);
  const inWin = <T extends Period>(rows: T[]) =>
    rows
      .map((r) => {
        const a = Math.max(0, dayIdx(o.coverage.from, r.firstNight));
        const b = Math.min(total, dayIdx(o.coverage.from, r.lastNight) + 1);
        return { r, a, b };
      })
      .filter((x) => x.b > x.a);
  const prices = inWin(o.prices);
  const same = prices.filter((p) => p.r.currency === currency).map((p) => p.r.nightlyMinor);
  const min = same.length ? Math.min(...same) : 0;
  const max = same.length ? Math.max(...same) : 0;
  const level = (v: number) => (max > min ? (v - min) / (max - min) : 0.6);
  const unpricedNights = o.coverage.unpriced.reduce((n, u) => n + u.nights, 0);
  const months: { label: string; left: number }[] = [];
  const start = new Date(`${o.coverage.from}T00:00:00Z`);
  for (let i = 0; i < 13; i++) {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    const left = dayIdx(o.coverage.from, d.toISOString().slice(0, 10));
    if (left >= 0 && left < total)
      months.push({ label: MONTHS[d.getUTCMonth()] ?? "", left: (left / total) * 100 });
  }
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <section className="card price-cover">
      <div className="card-body">
        <div className="price-cover-head">
          <div>
            <p className="pv-title">Önümüzdeki 12 ay</p>
            <p className="muted price-cover-range">{rangeTr(o.coverage.from, o.coverage.to)}</p>
          </div>
          <dl className="price-stats">
            <div>
              <dt>Fiyat dönemi</dt>
              <dd>{o.prices.length}</dd>
            </div>
            <div>
              <dt>En düşük / en yüksek gecelik</dt>
              <dd>
                {same.length
                  ? `${formatMoney(min, currency)} / ${formatMoney(max, currency)}`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Fiyatsız gece</dt>
              <dd className={unpricedNights ? "is-bad" : "is-good"}>{unpricedNights}</dd>
            </div>
          </dl>
        </div>
        <div className="price-lanes" aria-hidden>
          <div className="price-lane">
            {o.coverage.unpriced.map((u) => {
              const a = Math.max(0, dayIdx(o.coverage.from, u.firstNight));
              const b = Math.min(total, dayIdx(o.coverage.from, u.lastNight) + 1);
              return (
                <span
                  key={u.firstNight}
                  className="lane-gap"
                  style={{ left: pct(a), width: pct(b - a) }}
                />
              );
            })}
            {prices.map(({ r, a, b }) => (
              <span
                key={r.id}
                className="lane-price"
                title={`${rangeTr(r.firstNight, r.lastNight)}: ${formatMoney(r.nightlyMinor, r.currency)}`}
                style={{
                  left: pct(a),
                  width: pct(b - a),
                  ["--lvl" as string]: `${Math.round(35 + level(r.nightlyMinor) * 65)}%`,
                }}
              />
            ))}
          </div>
          <div className="price-lane lane-thin">
            {inWin(o.discounts).map(({ r, a, b }) => (
              <span key={r.id} className="lane-disc" style={{ left: pct(a), width: pct(b - a) }} />
            ))}
          </div>
          <div className="lane-months">
            {months.map((m) => (
              <span key={m.left} style={{ left: `${m.left}%` }}>
                {m.label}
              </span>
            ))}
          </div>
        </div>
        <ul className="cal-legend price-legend">
          <li>
            <i className="sw sw-price-lo" aria-hidden />
            Düşük fiyat
          </li>
          <li>
            <i className="sw sw-price-hi" aria-hidden />
            Yüksek fiyat
          </li>
          <li>
            <i className="sw sw-gap" aria-hidden />
            Fiyatsız
          </li>
          <li>
            <i className="sw sw-disc" aria-hidden />
            İndirim / özel fiyat
          </li>
        </ul>
        {o.coverage.unpriced.length ? (
          <div className="alert alert-warning">
            <strong>Fiyatsız geceler</strong>
            <ul className="pc-unpriced">
              {o.coverage.unpriced.map((u) => (
                <li key={u.firstNight}>
                  {rangeTr(u.firstNight, u.lastNight)} <small>{u.nights} gece</small>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="alert alert-info">Önümüzdeki 12 ayın tüm geceleri fiyatlı.</div>
        )}
      </div>
    </section>
  );
}

/**
 * Villanın fiyat para birimi ayrı bir ayar değil; dönem fiyatlarından çıkarılır.
 * - Özet (en düşük/en yüksek): en çok dönemde kullanılan para birimi.
 * - Yeni dönem/indirim için varsayılan: en son başlayan dönemin para birimi (yoksa TRY).
 */
function currenciesOf(prices: PriceRow[]) {
  if (!prices.length) return { main: "TRY", latest: "TRY" };
  const counts = new Map<string, number>();
  for (const p of prices) counts.set(p.currency, (counts.get(p.currency) ?? 0) + 1);
  const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "TRY";
  const latest =
    [...prices].sort((a, b) => b.firstNight.localeCompare(a.firstNight))[0]?.currency ?? "TRY";
  return { main, latest };
}

const UNLOCK_TEXT =
  "Merhaba, villa panelindeki mesajdan ve fotoğraftan fiyat girme özelliğini açtırmak istiyorum.";

/** Özellik kapalıyken: ne olduğu ve nasıl açtırılacağı. */
function LockedDialog({ whatsapp, onClose }: { whatsapp: string | null; onClose: () => void }) {
  return (
    <Modal
      open
      title="Bu özellik ücretlidir"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Kapat</Button>
          {whatsapp ? (
            <a
              className="btn btn-primary btn-md lk-wa"
              href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(UNLOCK_TEXT)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp’tan yazın
            </a>
          ) : null}
        </>
      }
    >
      <svg className="lk" viewBox="0 0 64 72" width="84" height="94" fill="none" aria-hidden>
        <path
          className="lk-arc"
          d="M18 34V22a14 14 0 0 1 28 0v12"
          stroke="#10205c"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <rect x="8" y="32" width="48" height="36" rx="10" fill="#10205c" />
        <path d="M32 46v9" stroke="#ffc53d" strokeWidth="6" strokeLinecap="round" />
      </svg>
      <p>
        Ev sahibinin mesajını yapıştırarak ya da fiyat listesinin fotoğrafını yükleyerek bütün
        dönemleri tek seferde girersiniz.
      </p>
      <p>
        {whatsapp
          ? "Panelinizde açtırmak için bize yazın."
          : "Panelinizde açtırmak için yazılımcınıza iletin."}{" "}
        Bu sırada fiyatları “Dönem ekle” ile girmeye devam edebilirsiniz.
      </p>
    </Modal>
  );
}

/** Tanıtımdaki örnek: solda gelen mesaj satırı, sağda ondan çıkan dönem. */
const PROMO_ROWS = [
  ["1-15 haziran 8.000", "1 – 15 Haziran", "₺8.000"],
  ["16-30 haziran 9.500", "16 – 30 Haziran", "₺9.500"],
  ["temmuz ağustos 12.000", "1 Temmuz – 31 Ağustos", "₺12.000"],
] as const;

/** Mesajdan / fotoğraftan fiyat girişini anlatan alan; örnek yalnız görseldir. */
function MessagePromo({ onOpen }: { onOpen: () => void }) {
  const me = useMe().data;
  const allowed = me?.priceImport?.allowed ?? false;
  const [locked, setLocked] = useState(false);
  return (
    <>
      <section className="mp" aria-labelledby="mp-title">
        <div className="mp-text">
          <h3 id="mp-title">Fiyatları tek tek yazmayın</h3>
          <p>
            Ev sahibinden gelen fiyat mesajını yapıştırın ya da fiyat listesinin fotoğrafını
            yükleyin. Tarihler ve fiyatlar kendiliğinden dolar; siz kontrol edip kaydedersiniz.
          </p>
          <button
            type="button"
            className="mp-btn"
            onClick={allowed ? onOpen : () => setLocked(true)}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden>
              <path
                d={
                  allowed
                    ? "M4 5.5h16v10.5H11l-4.5 3.5V16H4z M8 9.2h8 M8 12.3h5"
                    : "M5.5 10.5h13V20h-13z M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3 M12 14.2v2.2"
                }
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Mesajdan veya fotoğraftan gir
          </button>
          {allowed && !me?.priceImport?.enabled ? (
            <p className="mp-note">
              Müşterilere kilitli, yalnız siz kullanabilirsiniz.{" "}
              <Link to="/ayarlar" search={{ tab: "ucretli" }}>
                Kilidi yönet
              </Link>
            </p>
          ) : null}
        </div>
        <div className="mp-demo" aria-hidden>
          <div className="mp-msg">
            {PROMO_ROWS.map(([line]) => (
              <span key={line}>{line}</span>
            ))}
          </div>
          <div className="mp-out">
            {PROMO_ROWS.map(([line, range, price]) => (
              <span key={line}>
                {range} <b>{price}</b>
              </span>
            ))}
          </div>
        </div>
      </section>
      {locked ? (
        <LockedDialog
          whatsapp={me?.priceImport?.whatsapp ?? null}
          onClose={() => setLocked(false)}
        />
      ) : null}
    </>
  );
}

export function VillaPrices({
  villaId,
  villa,
  onVillaSaved,
}: {
  villaId: string;
  villa: VillaDetail;
  onVillaSaved: (v: VillaDetail) => void;
}) {
  const can = useCan();
  const q = useQuery({
    queryKey: ["prices", villaId],
    queryFn: () => get<Overview>(`/villas/${villaId}/prices`),
  });
  const [edit, setEdit] = useState<PriceRow | "new" | null>(null);
  const [discount, setDiscount] = useState(false);
  const [message, setMessage] = useState(false);
  const [clearing, setClearing] = useState(false);
  const inv = [
    ["prices", villaId],
    ["villa", villaId],
  ];
  const delPrice = useAction((id: string) => del(`/villas/${villaId}/prices/${id}`), {
    success: "Fiyat dönemi silindi.",
    invalidate: inv,
  });
  const delDiscount = useAction((id: string) => del(`/villas/${villaId}/discounts/${id}`), {
    success: "İndirim silindi.",
    invalidate: inv,
  });
  return (
    <QueryView query={q}>
      {(o) => (
        <div className="stack">
          <PriceTimeline overview={o} currency={currenciesOf(o.prices).main} />
          {can("prices.create") ? <MessagePromo onOpen={() => setMessage(true)} /> : null}
          <Card
            title="Fiyat dönemleri"
            actions={
              <>
                {can("prices.create") ? (
                  <Button size="sm" onClick={() => setEdit("new")}>
                    Dönem ekle
                  </Button>
                ) : null}
                {can("prices.delete") && o.prices.length > 1 ? (
                  <Button size="sm" onClick={() => setClearing(true)}>
                    Hepsini sil
                  </Button>
                ) : null}
              </>
            }
          >
            {o.prices.length === 0 ? (
              <EmptyState title="Fiyat dönemi yok">
                Yukarıdan ev sahibinin mesajını yapıştırın ya da “Dönem ekle” ile tek tek girin.
              </EmptyState>
            ) : (
              <div className="stack">
                {o.prices.map((p, i) => (
                  <div key={p.id} className="room-card" role="group" aria-label={`${i + 1}. Dönem`}>
                    <div className="room-card-head">
                      <h4 className="pc-row-range">
                        <i className={`pc-sw ${priceTone(i)}`} aria-hidden />
                        {rangeTr(p.firstNight, p.lastNight)}
                        <small>{i + 1}. Dönem</small>
                      </h4>
                      <span className="row">
                        {can("prices.update") ? (
                          <Button
                            size="sm"
                            aria-label={`${i + 1}. dönemi düzenle`}
                            onClick={() => setEdit(p)}
                          >
                            Düzenle
                          </Button>
                        ) : null}
                        {can("prices.delete") ? (
                          <Button
                            size="sm"
                            variant="danger"
                            aria-label={`${i + 1}. dönemi sil`}
                            onClick={() =>
                              confirm("Fiyat dönemi silinsin mi?") && delPrice.mutate(p.id)
                            }
                          >
                            Sil
                          </Button>
                        ) : null}
                      </span>
                    </div>
                    <dl className="room-card-body pc-card-facts">
                      <div>
                        <dt>Dönem (ilk – son gece)</dt>
                        <dd>
                          {formatDate(p.firstNight)} – {formatDate(p.lastNight)}
                        </dd>
                      </div>
                      <div>
                        <dt>Gece</dt>
                        <dd>{p.nights}</dd>
                      </div>
                      <div>
                        <dt>Gecelik</dt>
                        <dd className="cell-money">{formatMoney(p.nightlyMinor, p.currency)}</dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card
            title="İndirimler ve özel fiyatlar"
            actions={
              can("prices.create") ? (
                <Button size="sm" onClick={() => setDiscount(true)}>
                  İndirim ekle
                </Button>
              ) : null
            }
          >
            {o.discounts.length === 0 ? (
              <EmptyState title="İndirim yok" />
            ) : (
              <div className="stack">
                {o.discounts.map((d, i) => (
                  <div
                    key={d.id}
                    className="room-card"
                    role="group"
                    aria-label={`${i + 1}. İndirim`}
                  >
                    <div className="room-card-head">
                      <h4 className="pc-row-range">
                        <i className="pc-sw pc-sw-disc" aria-hidden />
                        {rangeTr(d.firstNight, d.lastNight)}
                        <small>{i + 1}. İndirim</small>
                      </h4>
                      {can("prices.delete") ? (
                        <Button
                          size="sm"
                          variant="danger"
                          aria-label={`${i + 1}. indirimi sil`}
                          onClick={() =>
                            confirm("İndirim silinsin mi?") && delDiscount.mutate(d.id)
                          }
                        >
                          Sil
                        </Button>
                      ) : null}
                    </div>
                    <dl className="room-card-body pc-card-facts">
                      <div>
                        <dt>Dönem (ilk – son gece)</dt>
                        <dd>
                          {formatDate(d.firstNight)} – {formatDate(d.lastNight)}
                        </dd>
                      </div>
                      <div>
                        <dt>Tür</dt>
                        <dd>{d.kind === "percent" ? "Yüzde indirim" : "Özel gecelik fiyat"}</dd>
                      </div>
                      <div>
                        <dt>{d.kind === "percent" ? "İndirim" : "Gecelik"}</dt>
                        <dd className="cell-money">
                          {d.kind === "percent"
                            ? `%${(d.percentBp ?? 0) / 100}`
                            : formatMoney(d.fixedMinor, d.fixedCurrency ?? "TRY")}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <ExtraFeesCard key={villa.revision} villa={villa} onSaved={onVillaSaved} />
          {clearing ? (
            <ClearPricesDialog villa={villa} prices={o.prices} onClose={() => setClearing(false)} />
          ) : null}
          {message ? (
            <MessagePricesDialog
              villa={villa}
              prices={o.prices}
              currency={currenciesOf(o.prices).latest}
              onVillaSaved={onVillaSaved}
              onClose={() => setMessage(false)}
            />
          ) : null}
          {edit ? (
            <PriceDialog
              villaId={villaId}
              row={edit === "new" ? null : edit}
              prices={o.prices}
              discounts={o.discounts}
              currency={currenciesOf(o.prices).latest}
              onClose={() => setEdit(null)}
            />
          ) : null}
          {discount ? (
            <DiscountDialog
              villaId={villaId}
              prices={o.prices}
              discounts={o.discounts}
              currency={currenciesOf(o.prices).latest}
              onClose={() => setDiscount(false)}
            />
          ) : null}
        </div>
      )}
    </QueryView>
  );
}

/** Kayıtlı dönemlerle kesişme bilgisi (yalnız bilgilendirme; karar sunucuda, mantık değişmez). */
function OverlapNote({ clash, text }: { clash: Period[]; text: string }) {
  if (!clash.length) return null;
  const list = clash.map((c) => rangeTr(c.firstNight, c.lastNight)).join(", ");
  return (
    <div className="alert alert-warning pc-overlap" role="status">
      {text.replace("{n}", String(clash.length))} {list}
    </div>
  );
}

function PriceDialog({
  villaId,
  row,
  prices,
  discounts,
  currency,
  onClose,
}: {
  villaId: string;
  row: PriceRow | null;
  prices: PriceRow[];
  discounts: DiscountRow[];
  currency: string;
  onClose: () => void;
}) {
  const can = useCan();
  const overlay = usePriceOverlay({ prices, discounts, editingId: row?.id });
  const [f, setF] = useState({
    firstNight: row?.firstNight ?? "",
    lastNight: row?.lastNight ?? "",
    amount: row ? minorToAmount(row.nightlyMinor) : "",
    currency: row?.currency ?? currency,
    mode: "strict",
  });
  const [err, setErr] = useState<string | null>(null);
  const m = useAction(
    (body: object) =>
      row
        ? put(`/villas/${villaId}/prices/${row.id}`, body)
        : post(`/villas/${villaId}/prices`, body),
    {
      success: "Fiyat kaydedildi.",
      invalidate: [
        ["prices", villaId],
        ["villa", villaId],
      ],
      onSuccess: onClose,
    },
  );
  const submit = () => {
    const amount = parseAmount(f.amount);
    if (!amount) return setErr("Tutar geçersiz.");
    setErr(null);
    m.mutate({
      firstNight: f.firstNight,
      lastNight: f.lastNight,
      nightlyAmount: amount,
      currency: f.currency,
      ...(row ? {} : { mode: f.mode }),
    });
  };
  return (
    <Modal
      open
      title={row ? "Fiyat dönemini düzenle" : "Fiyat dönemi ekle"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={submit}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        {err ? (
          <div className="alert alert-error" role="alert">
            {err}
          </div>
        ) : null}
        {m.error && !Object.keys(m.fieldErrors).length ? (
          <div className="alert alert-error" role="alert">
            {m.error.message}
          </div>
        ) : null}
        <div className="grid grid-2">
          <DateRangeField
            className="span-2"
            fromLabel="İlk gece"
            toLabel="Son gece"
            from={f.firstNight}
            to={f.lastNight}
            fromError={m.fieldErrors["firstNight"]}
            toError={m.fieldErrors["lastNight"]}
            onChange={(r) => setF({ ...f, firstNight: r.from, lastNight: r.to })}
            unit="inclusive-nights"
            presets={[]}
            overlay={overlay}
          />
          {row && (f.firstNight !== row.firstNight || f.lastNight !== row.lastNight) ? (
            <p className="field-hint pc-compare span-2">
              <span>
                <i className="pc-sw pc-sw-edit" aria-hidden />
                Kayıtlı: {formatDate(row.firstNight)} – {formatDate(row.lastNight)}
              </span>
              <Icon name="arrow-right" size={14} />
              <span>
                <i className="pc-sw pc-sw-sel" aria-hidden />
                Yeni: {f.firstNight ? formatDate(f.firstNight) : "—"} –{" "}
                {f.lastNight ? formatDate(f.lastNight) : "—"}
              </span>
            </p>
          ) : null}
          <TextField
            label="Gecelik tutar"
            inputMode="decimal"
            value={f.amount}
            error={m.fieldErrors["nightlyAmount"]}
            onChange={(e) => setF({ ...f, amount: e.target.value })}
          />
          <SelectField
            label="Para birimi"
            value={f.currency}
            onChange={(e) => setF({ ...f, currency: e.target.value })}
            options={["TRY", "EUR", "USD", "GBP"].map((c) => ({ value: c, label: c }))}
          />
        </div>
        <OverlapNote
          clash={overlapping(prices, f.firstNight, f.lastNight, row?.id)}
          text={
            row || f.mode !== "overwrite"
              ? "Seçilen tarihler kayıtlı {n} fiyat dönemiyle çakışıyor; kayıt reddedilir, diğer dönemler değişmez:"
              : "“Üzerine yaz” seçili: kayıtlı {n} fiyat döneminin çakışan geceleri kırpılır veya bölünür:"
          }
        />
        {!row ? (
          <SelectField
            label="Mevcut dönemlerle çakışırsa"
            value={f.mode}
            onChange={(e) => setF({ ...f, mode: e.target.value })}
            options={[
              { value: "strict", label: "Reddet (güvenli)" },
              ...(can("prices.update")
                ? [{ value: "overwrite", label: "Üzerine yaz (aralıktaki dönemler kırpılır)" }]
                : []),
            ]}
          />
        ) : null}
      </div>
    </Modal>
  );
}

function DiscountDialog({
  villaId,
  prices,
  discounts,
  currency,
  onClose,
}: {
  villaId: string;
  prices: PriceRow[];
  discounts: DiscountRow[];
  currency: string;
  onClose: () => void;
}) {
  const overlay = usePriceOverlay({ prices, discounts });
  const [f, setF] = useState({
    firstNight: "",
    lastNight: "",
    kind: "percent",
    percent: "",
    amount: "",
  });
  const [err, setErr] = useState<string | null>(null);
  /* Özel gecelik fiyatın para birimi = seçilen tarihlerdeki fiyat döneminin para birimi (elle seçilmez;
     sunucu da aynı kuralı uygular). Tarih seçilmeden villanın genel para birimi gösterilir. */
  const ranged = isIsoDate(f.firstNight) && isIsoDate(f.lastNight) && f.lastNight >= f.firstNight;
  const priceCurrencies = [
    ...new Set(overlapping(prices, f.firstNight, f.lastNight).map((p) => p.currency)),
  ];
  const fixedCurrency = priceCurrencies.length === 1 ? priceCurrencies[0] : null;
  const currencyNote = !ranged
    ? `Para birimi seçilen tarihlerdeki fiyattan alınır (villa: ${currency}).`
    : priceCurrencies.length === 0
      ? "Bu tarihlerde fiyat dönemi yok; önce fiyat girin."
      : priceCurrencies.length > 1
        ? `Tarihler ${priceCurrencies.join(" ve ")} fiyatlı dönemleri kapsıyor; her dönem için ayrı girin.`
        : `Fiyat dönemi ${fixedCurrency} olduğu için tutar ${fixedCurrency} olarak kaydedilir.`;
  const m = useAction((body: object) => post(`/villas/${villaId}/discounts`, body), {
    success: "İndirim kaydedildi.",
    invalidate: [["prices", villaId]],
    onSuccess: onClose,
  });
  const submit = () => {
    setErr(null);
    if (f.kind === "percent") {
      const p = Number(f.percent.replace(",", "."));
      if (!(p > 0 && p <= 100)) return setErr("Yüzde 0,01–100 arası olmalı.");
      m.mutate({ firstNight: f.firstNight, lastNight: f.lastNight, kind: "percent", percent: p });
    } else {
      const a = parseAmount(f.amount);
      if (!a) return setErr("Tutar geçersiz.");
      if (ranged && !fixedCurrency) return setErr(currencyNote);
      m.mutate({
        firstNight: f.firstNight,
        lastNight: f.lastNight,
        kind: "fixed",
        fixedAmount: a,
      });
    }
  };
  return (
    <Modal
      open
      title="İndirim / özel fiyat"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={submit}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        {err ? (
          <div className="alert alert-error" role="alert">
            {err}
          </div>
        ) : null}
        <div className="grid grid-2">
          <DateRangeField
            className="span-2"
            fromLabel="İlk gece"
            toLabel="Son gece"
            from={f.firstNight}
            to={f.lastNight}
            fromError={m.fieldErrors["firstNight"]}
            toError={m.fieldErrors["lastNight"]}
            onChange={(r) => setF({ ...f, firstNight: r.from, lastNight: r.to })}
            unit="inclusive-nights"
            presets={[]}
            overlay={overlay}
          />
          <SelectField
            label="Tür"
            value={f.kind}
            onChange={(e) => setF({ ...f, kind: e.target.value })}
            options={[
              { value: "percent", label: "Yüzde indirim" },
              { value: "fixed", label: "Özel gecelik fiyat" },
            ]}
          />
          {f.kind === "percent" ? (
            <TextField
              label="Yüzde"
              inputMode="decimal"
              value={f.percent}
              onChange={(e) => setF({ ...f, percent: e.target.value })}
            />
          ) : (
            <TextField
              label={`Gecelik tutar${fixedCurrency ? ` (${fixedCurrency})` : ""}`}
              inputMode="decimal"
              value={f.amount}
              error={m.fieldErrors["fixedAmount"]}
              hint={currencyNote}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          )}
        </div>
        <OverlapNote
          clash={overlapping(discounts, f.firstNight, f.lastNight)}
          text="Seçilen tarihler kayıtlı {n} indirimle çakışıyor; kayıt reddedilir, mevcut indirimler değişmez:"
        />
      </div>
    </Modal>
  );
}

const FEE_CURRENCIES = ["TRY", "EUR", "USD", "GBP"].map((c) => ({ value: c, label: c }));

/**
 * Ek ücretler ve depozito (villa kaydının alanları): temizlik ücreti ve ücretsiz olduğu gece sayısı, hasar
 * depozitosu, gecelik havuz ısıtma ücreti ve hangi aylarda uygulandığı. Kendi Kaydet düğmesiyle villa kaydını
 * günceller (diğer alanlar olduğu gibi gider; aynı anda başka kayıt olduysa sunucu reddeder).
 */
function ExtraFeesCard({
  villa,
  onSaved,
}: {
  villa: VillaDetail;
  onSaved: (v: VillaDetail) => void;
}) {
  const can = useCan();
  const editable = can("villas.update");
  const [f, setF] = useState({
    cleaningFee: minorToAmount(villa.cleaningFeeMinor),
    cleaningCurrency: villa.cleaningCurrency,
    cleaningWaivedFromNights:
      villa.cleaningWaivedFromNights === null ? "" : String(villa.cleaningWaivedFromNights),
    deposit: minorToAmount(villa.depositMinor),
    depositCurrency: villa.depositCurrency,
    poolHeatingFee: minorToAmount(villa.poolHeatingFeeMinor),
    poolHeatingCurrency: villa.poolHeatingCurrency,
    poolHeatingMonths: villa.poolHeatingMonths ?? [],
  });
  const [err, setErr] = useState<string | null>(null);
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const m = useAction(
    (body: Record<string, unknown>) => put<VillaDetail>(`/villas/${villa.id}`, body),
    {
      success: "Ek ücretler kaydedildi.",
      invalidate: [["villas"]],
      onSuccess: (v) => onSaved(v),
    },
  );
  const save = () => {
    setErr(null);
    const money = (s: string) => (s.trim() === "" ? null : parseAmount(s));
    const cleaning = money(f.cleaningFee);
    const deposit = money(f.deposit);
    const pool = money(f.poolHeatingFee);
    if (
      (f.cleaningFee.trim() && !cleaning) ||
      (f.deposit.trim() && !deposit) ||
      (f.poolHeatingFee.trim() && !pool)
    )
      return setErr("Ücret alanlarından biri geçersiz.");
    m.mutate(
      villaSaveBody(villa, {
        cleaningFeeMinor: cleaning ? amountToMinor(cleaning) : null,
        cleaningCurrency: f.cleaningCurrency,
        cleaningWaivedFromNights:
          f.cleaningWaivedFromNights === "" ? null : Number(f.cleaningWaivedFromNights),
        depositMinor: deposit ? amountToMinor(deposit) : null,
        depositCurrency: f.depositCurrency,
        poolHeatingFeeMinor: pool ? amountToMinor(pool) : null,
        poolHeatingCurrency: f.poolHeatingCurrency,
        poolHeatingMonths: f.poolHeatingMonths.length ? f.poolHeatingMonths : null,
      }),
    );
  };
  const fe = (k: string) => m.fieldErrors[k];
  return (
    <Card
      title="Ek ücretler ve depozito"
      actions={
        editable ? (
          <Button size="sm" variant="primary" busy={m.isPending} onClick={save}>
            Kaydet
          </Button>
        ) : null
      }
    >
      <div className="stack">
        {err ? (
          <div className="alert alert-error" role="alert">
            {err}
          </div>
        ) : null}
        <fieldset className="room-card fee-card" disabled={!editable}>
          <legend className="room-card-head">
            <h4>Temizlik</h4>
          </legend>
          <div className="room-card-body">
            <div className="grid grid-3">
              <TextField
                label="Temizlik Ücreti"
                inputMode="decimal"
                value={f.cleaningFee}
                error={fe("cleaningFeeMinor")}
                onChange={(e) => up({ cleaningFee: e.target.value })}
              />
              <SelectField
                label="Temizlik para birimi"
                value={f.cleaningCurrency}
                onChange={(e) => up({ cleaningCurrency: e.target.value })}
                options={FEE_CURRENCIES}
              />
              <TextField
                label="Şu geceden itibaren temizlik ücretsiz"
                type="number"
                min={1}
                value={f.cleaningWaivedFromNights}
                error={fe("cleaningWaivedFromNights")}
                onChange={(e) => up({ cleaningWaivedFromNights: e.target.value })}
              />
            </div>
          </div>
        </fieldset>
        <fieldset className="room-card fee-card" disabled={!editable}>
          <legend className="room-card-head">
            <h4>Hasar depozitosu</h4>
          </legend>
          <div className="room-card-body">
            <div className="grid grid-3">
              <TextField
                label="Hasar depozitosu"
                inputMode="decimal"
                value={f.deposit}
                error={fe("depositMinor")}
                onChange={(e) => up({ deposit: e.target.value })}
              />
              <SelectField
                label="Depozito para birimi"
                value={f.depositCurrency}
                onChange={(e) => up({ depositCurrency: e.target.value })}
                options={FEE_CURRENCIES}
              />
            </div>
          </div>
        </fieldset>
        <fieldset className="room-card fee-card" disabled={!editable}>
          <legend className="room-card-head">
            <h4>Havuz ısıtma</h4>
          </legend>
          <div className="room-card-body">
            <div className="grid grid-3">
              <TextField
                label="Havuz Isıtma Ücreti (gecelik)"
                inputMode="decimal"
                value={f.poolHeatingFee}
                error={fe("poolHeatingFeeMinor")}
                onChange={(e) => up({ poolHeatingFee: e.target.value })}
              />
              <SelectField
                label="Havuz ısıtma para birimi"
                value={f.poolHeatingCurrency}
                onChange={(e) => up({ poolHeatingCurrency: e.target.value })}
                options={FEE_CURRENCIES}
              />
            </div>
            <fieldset className="fee-months">
              <legend>Havuz ısıtma ayları</legend>
              <div className="row">
                {MONTHS.map((label, i) => (
                  <Checkbox
                    key={label}
                    label={label}
                    checked={f.poolHeatingMonths.includes(i + 1)}
                    onChange={(on) =>
                      up({
                        poolHeatingMonths: on
                          ? [...f.poolHeatingMonths, i + 1].sort((a, b) => a - b)
                          : f.poolHeatingMonths.filter((x) => x !== i + 1),
                      })
                    }
                  />
                ))}
              </div>
            </fieldset>
          </div>
        </fieldset>
        {!editable ? <p className="field-hint">Düzenleme yetkiniz yok.</p> : null}
      </div>
    </Card>
  );
}

/** Villanın bütün fiyat dönemlerini siler. Geri alınamadığı için ne silineceği yazılı onaylatılır. */
function ClearPricesDialog({
  villa,
  prices,
  onClose,
}: {
  villa: VillaDetail;
  prices: PriceRow[];
  onClose: () => void;
}) {
  const firstNight = prices.map((p) => p.firstNight).sort()[0] ?? "";
  const lastNight =
    prices
      .map((p) => p.lastNight)
      .sort()
      .at(-1) ?? "";
  const m = useAction(() => post(`/villas/${villa.id}/prices/clear`, { firstNight, lastNight }), {
    success: "Bütün fiyat dönemleri silindi.",
    invalidate: [
      ["prices", villa.id],
      ["villa", villa.id],
    ],
    onSuccess: onClose,
  });
  return (
    <Modal
      open
      title="Bütün fiyatlar silinsin mi?"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="danger" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            {prices.length} dönemi sil
          </Button>
        </>
      }
    >
      <p>
        {rangeTr(firstNight, lastNight)} arasındaki {prices.length} fiyat dönemi silinir. Bu işlem
        geri alınamaz.
      </p>
      <p>
        İndirimler, temizlik ücreti, depozito ve diğer şartlar kalır.
        {villa.isActive ? " Villa yayında: yeni fiyat girene kadar sitede fiyatsız görünür." : ""}
      </p>
    </Modal>
  );
}
