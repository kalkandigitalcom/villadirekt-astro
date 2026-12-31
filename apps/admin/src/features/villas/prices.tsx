import { DateRangeField } from "../../components/date-picker.tsx";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmptyState, QueryView } from "../../components/states.tsx";
import { Button, Checkbox, Modal, SelectField, TextField } from "../../components/ui.tsx";
import { del, get, post, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { PRICE_LOCKED, PriceDemo } from "./paid-features.tsx";
import { PaidPromo } from "./paid-promo.tsx";
import {
  amountToMinor,
  formatDate,
  formatMoneyShort,
  minorToAmount,
  parseAmount,
} from "../../lib/format.ts";
import { villaSaveBody } from "./general-form.tsx";
import { MessagePricesDialog } from "./price-message-dialog.tsx";
import type { VillaDetail } from "./types.ts";
import { isIsoDate, MONTHS_TR, rangeTr } from "../../lib/dates.ts";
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
import { LeaveGuard } from "../settings/shared.tsx";
import { byDate, type Overview, PriceYear } from "./price-year.tsx";
import "../../content.css";
import "../../prices.css";

/** Kutularda tutar Türkçe yazılır: "1500", "1500,50". */
const amountText = (minor: number | null | undefined) =>
  minorToAmount(minor).replace(/\.00$/, "").replace(".", ",");
const CURRENCY_NAME: Record<string, string> = {
  TRY: "TL",
  EUR: "Euro",
  USD: "Dolar",
  GBP: "Sterlin",
};
const CURRENCIES = Object.entries(CURRENCY_NAME).map(([value, label]) => ({ value, label }));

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

/** Mesajdan / fotoğraftan fiyat girişini anlatan alan; örnek yalnız görseldir. */
function MessagePromo({ onOpen }: { onOpen: () => void }) {
  return (
    <PaidPromo
      feature="priceImport"
      title="Fiyatları tek tek yazmayın"
      text="Ev sahibinden gelen fiyat mesajını yapıştırın ya da fiyat listesinin fotoğrafını yükleyin. Tarihler ve fiyatlar kendiliğinden dolar; siz kontrol edip kaydedersiniz."
      button="Mesajdan veya fotoğraftan gir"
      icon="M4 5.5h16v10.5H11l-4.5 3.5V16H4z M8 9.2h8 M8 12.3h5"
      onOpen={onOpen}
      locked={PRICE_LOCKED}
    >
      <PriceDemo />
    </PaidPromo>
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
  const [edit, setEdit] = useState<
    PriceRow | { gap: { firstNight: string; lastNight: string } | null } | null
  >(null);
  const [gone, setGone] = useState<PriceRow | DiscountRow | null>(null);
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
    onSuccess: () => setGone(null),
  });
  const delDiscount = useAction((id: string) => del(`/villas/${villaId}/discounts/${id}`), {
    success: "İndirim silindi.",
    invalidate: inv,
    onSuccess: () => setGone(null),
  });
  return (
    <QueryView query={q}>
      {(o) => (
        <div className="pl">
          <PriceYear
            overview={o}
            currency={currenciesOf(o.prices).main}
            onEdit={can("prices.update") ? setEdit : null}
            onFill={can("prices.create") ? (gap) => setEdit({ gap }) : null}
          />
          {can("prices.create") ? <MessagePromo onOpen={() => setMessage(true)} /> : null}
          <section className="pl-box">
            <header>
              <h2>Fiyat dönemleri</h2>
              <div className="fq-actions">
                {can("prices.create") ? (
                  <button type="button" className="is-draft" onClick={() => setEdit({ gap: null })}>
                    <Icon name="plus" size={17} /> Dönem ekle
                  </button>
                ) : null}
                {can("prices.delete") && o.prices.length > 1 ? (
                  <button type="button" className="is-del" onClick={() => setClearing(true)}>
                    Hepsini sil
                  </button>
                ) : null}
              </div>
            </header>
            {o.prices.length === 0 ? (
              <EmptyState title="Henüz fiyat girilmedi">
                Ev sahibinin mesajını yapıştırın ya da “Dönem ekle” ile tek tek girin.
              </EmptyState>
            ) : (
              <PeriodList
                overview={o}
                onEdit={can("prices.update") ? setEdit : null}
                onFill={can("prices.create") ? (gap) => setEdit({ gap }) : null}
                onDelete={can("prices.delete") ? setGone : null}
              />
            )}
          </section>
          <section className="pl-box">
            <header>
              <div>
                <h2>İndirimler ve özel fiyatlar</h2>
                <p>Kayıtlı fiyatı değiştirmeden seçtiğiniz tarihlerde geçerli olur.</p>
              </div>
              {can("prices.create") ? (
                <div className="fq-actions">
                  <button type="button" className="is-draft" onClick={() => setDiscount(true)}>
                    <Icon name="plus" size={17} /> İndirim ekle
                  </button>
                </div>
              ) : null}
            </header>
            {o.discounts.length === 0 ? (
              <p className="pl-none">Şu an indirim yok.</p>
            ) : (
              <ul className="pl-list">
                {byDate(o.discounts).map((d, i) => (
                  <li key={d.id} role="group" aria-label={`${i + 1}. İndirim`}>
                    <i className="pl-mark is-disc" aria-hidden />
                    <div>
                      <h3>{rangeTr(d.firstNight, d.lastNight)}</h3>
                      <p>{d.nights} gece</p>
                    </div>
                    <p className="pl-price is-disc">
                      <b>
                        {d.kind === "percent"
                          ? `%${String((d.percentBp ?? 0) / 100).replace(".", ",")}`
                          : formatMoneyShort(d.fixedMinor, d.fixedCurrency ?? "TRY")}
                      </b>{" "}
                      {d.kind === "percent" ? "indirim" : "gecelik özel fiyat"}
                    </p>
                    {can("prices.delete") ? (
                      <div className="fq-actions">
                        <button
                          type="button"
                          className="is-del"
                          aria-label={`${i + 1}. indirimi sil`}
                          onClick={() => setGone(d)}
                        >
                          <Icon name="trash" size={17} />
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <ExtraFeesCard key={villa.revision} villa={villa} onSaved={onVillaSaved} />
          {gone ? (
            <Modal
              open
              title={"kind" in gone ? "İndirim silinsin mi?" : "Fiyat dönemi silinsin mi?"}
              onClose={() => setGone(null)}
              footer={
                <>
                  <Button onClick={() => setGone(null)}>Vazgeç</Button>
                  <Button
                    variant="danger"
                    busy={delPrice.isPending || delDiscount.isPending}
                    onClick={() => ("kind" in gone ? delDiscount : delPrice).mutate(gone.id)}
                  >
                    {"kind" in gone ? "İndirimi sil" : "Dönemi sil"}
                  </Button>
                </>
              }
            >
              <p>
                {rangeTr(gone.firstNight, gone.lastNight)}
                {"kind" in gone
                  ? ": bu tarihlerde yeniden normal fiyat geçerli olur."
                  : ": bu tarihler fiyatsız kalır."}
              </p>
            </Modal>
          ) : null}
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
              row={"gap" in edit ? null : edit}
              gap={"gap" in edit ? edit.gap : null}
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

/** Dönemler tarih sırasıyla; araya giren fiyatsız tarihler de satır olarak görünür, geçmiştekiler altta kapalıdır. */
function PeriodList({
  overview: o,
  onEdit,
  onFill,
  onDelete,
}: {
  overview: Overview;
  onEdit: ((p: PriceRow) => void) | null;
  onFill: ((gap: { firstNight: string; lastNight: string }) => void) | null;
  onDelete: ((p: PriceRow) => void) | null;
}) {
  const rows = byDate(o.prices).map((p, i) => ({ p, i }));
  const past = rows.filter((x) => x.p.lastNight < o.coverage.from);
  const next = byDate([
    ...rows
      .filter((x) => x.p.lastNight >= o.coverage.from)
      .map((x) => ({ firstNight: x.p.firstNight, row: x, gap: null })),
    ...o.coverage.unpriced.map((g) => ({ firstNight: g.firstNight, row: null, gap: g })),
  ]);
  const period = ({ p, i }: { p: PriceRow; i: number }) => (
    <li key={p.id} role="group" aria-label={`${i + 1}. Dönem`}>
      <i className={`pl-mark pc-sw ${priceTone(i)}`} aria-hidden />
      <div>
        <h3>{rangeTr(p.firstNight, p.lastNight)}</h3>
        <p>{p.nights} gece</p>
      </div>
      <p className="pl-price">
        <b>{formatMoneyShort(p.nightlyMinor, p.currency)}</b> gecelik
      </p>
      {onEdit || onDelete ? (
        <div className="fq-actions">
          {onEdit ? (
            <button
              type="button"
              className="is-edit"
              aria-label={`${i + 1}. dönemi düzenle`}
              onClick={() => onEdit(p)}
            >
              <Icon name="edit" size={17} /> Düzenle
            </button>
          ) : null}
          {onDelete ? (
            <button
              type="button"
              className="is-del"
              aria-label={`${i + 1}. dönemi sil`}
              onClick={() => onDelete(p)}
            >
              <Icon name="trash" size={17} />
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
  return (
    <>
      <ul className="pl-list">
        {next.map(({ row, gap }) =>
          row ? (
            period(row)
          ) : gap ? (
            <li key={gap.firstNight} className="is-gap">
              <i className="pl-mark" aria-hidden />
              <div>
                <h3>{rangeTr(gap.firstNight, gap.lastNight)}</h3>
                <p>{gap.nights} gece</p>
              </div>
              <p className="pl-price">Fiyat girilmedi</p>
              {onFill ? (
                <div className="fq-actions">
                  <button
                    type="button"
                    className="is-draft"
                    aria-label={`${rangeTr(gap.firstNight, gap.lastNight)} için fiyat gir`}
                    onClick={() => onFill(gap)}
                  >
                    <Icon name="plus" size={17} /> Fiyat gir
                  </button>
                </div>
              ) : null}
            </li>
          ) : null,
        )}
      </ul>
      {past.length ? (
        <details className="pl-past">
          <summary>
            Geçmiş dönemler ({past.length})
            <Icon name="chevron-down" size={18} />
          </summary>
          <ul className="pl-list">{past.map(period)}</ul>
        </details>
      ) : null}
    </>
  );
}

/** Kayıtlı dönemlerle kesişme bilgisi (yalnız bilgilendirme; karar sunucuda, mantık değişmez). */
function OverlapNote({ clash, text }: { clash: Period[]; text: string }) {
  if (!clash.length) return null;
  const list = clash.map((c) => rangeTr(c.firstNight, c.lastNight)).join(", ");
  return (
    <div className="alert alert-warning pc-overlap" role="status">
      {text} {list}
    </div>
  );
}

function PriceDialog({
  villaId,
  row,
  gap,
  prices,
  discounts,
  currency,
  onClose,
}: {
  villaId: string;
  row: PriceRow | null;
  /** Fiyatsız tarihlerden açıldıysa tarihler dolu gelir. */
  gap: { firstNight: string; lastNight: string } | null;
  prices: PriceRow[];
  discounts: DiscountRow[];
  currency: string;
  onClose: () => void;
}) {
  const can = useCan();
  const overlay = usePriceOverlay({ prices, discounts, editingId: row?.id });
  const [f, setF] = useState({
    firstNight: row?.firstNight ?? gap?.firstNight ?? "",
    lastNight: row?.lastNight ?? gap?.lastNight ?? "",
    amount: row ? amountText(row.nightlyMinor) : "",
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
  const clash = overlapping(prices, f.firstNight, f.lastNight, row?.id);
  const submit = () => {
    const amount = parseAmount(f.amount);
    if (!amount) return setErr("Gecelik tutarı rakamla yazın, örneğin 12500.");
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
            options={CURRENCIES}
          />
        </div>
        <OverlapNote
          clash={clash}
          text={
            row || f.mode !== "overwrite"
              ? "Bu tarihlerde zaten fiyat var, böyle kaydedilemez:"
              : "Seçtiğiniz gecelerde yeni fiyat geçerli olur, şu dönemlerin kalanı değişmez:"
          }
        />
        {!row && clash.length ? (
          <SelectField
            label="Ne yapılsın?"
            value={f.mode}
            onChange={(e) => setF({ ...f, mode: e.target.value })}
            options={[
              { value: "strict", label: "Eski fiyat kalsın, kaydetme" },
              ...(can("prices.update")
                ? [{ value: "overwrite", label: "Bu gecelerde yeni fiyat geçerli olsun" }]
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
          text="Bu tarihlerde zaten indirim var, böyle kaydedilemez. Önce onu silin:"
        />
      </div>
    </Modal>
  );
}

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
  const [start] = useState({
    cleaningFee: amountText(villa.cleaningFeeMinor),
    cleaningCurrency: villa.cleaningCurrency,
    cleaningWaivedFromNights:
      villa.cleaningWaivedFromNights === null ? "" : String(villa.cleaningWaivedFromNights),
    deposit: amountText(villa.depositMinor),
    depositCurrency: villa.depositCurrency,
    poolHeatingFee: amountText(villa.poolHeatingFeeMinor),
    poolHeatingCurrency: villa.poolHeatingCurrency,
    poolHeatingMonths: villa.poolHeatingMonths ?? [],
  });
  const [f, setF] = useState(start);
  const dirty = editable && JSON.stringify(f) !== JSON.stringify(start);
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
      return setErr("Ücretleri rakamla yazın, örneğin 1500.");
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
    <section className="pl-box">
      <LeaveGuard dirty={dirty && !m.isSuccess} />
      <header>
        <div>
          <h2>Ek ücretler ve depozito</h2>
          <p>Boş bıraktıklarınız misafirden istenmez.</p>
        </div>
      </header>
      {err ? (
        <div className="alert alert-error" role="alert">
          {err}
        </div>
      ) : null}
      <div className="pf">
        <fieldset disabled={!editable}>
          <legend>Temizlik</legend>
          <div className="pf-money">
            <TextField
              label="Temizlik ücreti"
              inputMode="decimal"
              value={f.cleaningFee}
              error={fe("cleaningFeeMinor")}
              onChange={(e) => up({ cleaningFee: e.target.value })}
            />
            <SelectField
              label="Temizlik para birimi"
              value={f.cleaningCurrency}
              onChange={(e) => up({ cleaningCurrency: e.target.value })}
              options={CURRENCIES}
            />
          </div>
          <TextField
            label="Kaç gece ve üzeri ücretsiz?"
            type="number"
            min={1}
            hint="Örneğin 7 yazarsanız 7 gece ve üzeri konaklamadan alınmaz. Hep alınıyorsa boş bırakın."
            value={f.cleaningWaivedFromNights}
            error={fe("cleaningWaivedFromNights")}
            onChange={(e) => up({ cleaningWaivedFromNights: e.target.value })}
          />
        </fieldset>
        <fieldset disabled={!editable}>
          <legend>Hasar depozitosu</legend>
          <div className="pf-money">
            <TextField
              label="Depozito tutarı"
              inputMode="decimal"
              value={f.deposit}
              error={fe("depositMinor")}
              onChange={(e) => up({ deposit: e.target.value })}
            />
            <SelectField
              label="Depozito para birimi"
              value={f.depositCurrency}
              onChange={(e) => up({ depositCurrency: e.target.value })}
              options={CURRENCIES}
            />
          </div>
        </fieldset>
        <fieldset disabled={!editable} className="is-wide">
          <legend>Havuz ısıtma</legend>
          <div className="pf-money">
            <TextField
              label="Gecelik ısıtma ücreti"
              inputMode="decimal"
              value={f.poolHeatingFee}
              error={fe("poolHeatingFeeMinor")}
              onChange={(e) => up({ poolHeatingFee: e.target.value })}
            />
            <SelectField
              label="Havuz ısıtma para birimi"
              value={f.poolHeatingCurrency}
              onChange={(e) => up({ poolHeatingCurrency: e.target.value })}
              options={CURRENCIES}
            />
          </div>
          <div className="pf-months" role="group" aria-label="Havuz ısıtma ayları">
            <p>Hangi aylarda ısıtılıyor?</p>
            {MONTHS_TR.map((label, i) => (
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
      {!editable ? <p className="field-hint">Düzenleme yetkiniz yok.</p> : null}
      {dirty ? (
        <div className="pf-save">
          <p>Kaydedilmemiş değişiklikler var.</p>
          <Button onClick={() => (m.reset(), setErr(null), setF(start))}>Geri al</Button>
          <Button variant="primary" busy={m.isPending} onClick={save}>
            Kaydet
          </Button>
        </div>
      ) : null}
    </section>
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
