import { useQuery } from "@tanstack/react-query";
import { Link, useBlocker } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { DateRangeField } from "../../components/date-picker.tsx";
import {
  Button,
  Checkbox,
  Field,
  Modal,
  SelectField,
  TextAreaField,
  TextField,
} from "../../components/ui.tsx";
import { ApiError, errorMessage, post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { PhoneField } from "../../components/phone-field.tsx";
import { CityField } from "./city-field.tsx";
import { VillaSearch } from "./villa-search.tsx";
import { paymentSplit, specialDiscountIssues, specialDiscountLimits } from "@villa/domain";
import { CurrencyLock } from "./currency-lock.tsx";
import { amountToMinor, formatMoney, parseAmount } from "../../lib/format.ts";
import { methodLabel, usePaymentMethods, useVillaOptions } from "./hooks.ts";
import { useOccupancyOverlay } from "./occupancy-calendar.tsx";
import { COUNTRIES, countryCode, TR_PROVINCES, TURKEY } from "./places.ts";
import type { Reservation } from "./types.ts";
import { Icon } from "../../components/icon.tsx";
import { Counter } from "../villas/counter.tsx";
import "../../settings.css";
import "../../reservation-form.css";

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
  accommodationOriginalMinor?: number | null;
  cleaningOriginalMinor?: number | null;
  cleaningCurrency?: string | null;
  poolHeatingOriginalMinor?: number | null;
  poolHeatingCurrency?: string | null;
  depositOriginalMinor?: number | null;
  depositCurrency?: string | null;
}
interface Quote {
  available: boolean;
  violations: { code: string; message: string }[];
  prepayment: Snapshot;
  fullPayment: Snapshot;
  /** Ön ödeme oranı (baz puan; villa → site ayarı). */
  prepaymentRateBp: number;
  /** Villada bu tarihlerde havuz ısıtma sunuluyor mu. */
  poolHeatingOffered?: boolean;
}

export type ReservationBody = Record<string, unknown>;

/* ── Adımlar ──
   Tek form, iki bölüm (adım). Bütün alanlar tek state'te tutulur: adım değişince yalnız görünen bölüm değişir,
   veri kaybolmaz. Gönderilen gövde ve sunucu hesapları değişmez. */
type StepId = "bilgi" | "fiyat" | "indirim";
interface StepMeta {
  id: StepId;
  label: string;
  title: string;
  desc: string;
}
const STEPS: [StepMeta, ...StepMeta[]] = [
  {
    id: "bilgi",
    label: "Bilgi",
    title: "Rezervasyon bilgileri",
    desc: "Hangi villa, hangi tarihler ve kim kalacak?",
  },
  {
    id: "fiyat",
    label: "Fiyatlandırma",
    title: "Fiyatlandırma",
    desc: "Misafir ne kadar ödeyecek, şimdiye kadar ne ödedi?",
  },
  {
    id: "indirim",
    label: "İndirim",
    title: "İndirim",
    desc: "Bu rezervasyona indirim yapmak isterseniz.",
  },
];
/** Sunucu alan hatası → ait olduğu adım (hata gelince o adıma geçilir, adımda işaret görünür). */
const stepOfField = (key: string): StepId =>
  key.startsWith("specialDiscount")
    ? "indirim"
    : /^(paymentPreference|paymentMethodId|prepaymentAmount|prepaymentPaid|onArrivalPaid|status|poolHeating|overrideStayRules)/.test(
          key,
        )
      ? "fiyat"
      : "bilgi";

/**
 * Rezervasyon formu (oluşturma ve düzenleme). Tutarları SUNUCU hesaplar: form yalnız tarih/villa/misafir
 * bilgisini gönderir, önizleme `/reservations/quote` ile alınır.
 */
export function ReservationForm({
  initial,
  startStep = "bilgi",
  onSubmit,
  submitLabel,
  busy,
  fieldErrors,
}: {
  initial?: Reservation;
  /** İlk açılan adım. */
  startStep?: StepId;
  onSubmit: (body: ReservationBody) => void;
  submitLabel: string;
  busy: boolean;
  fieldErrors: Record<string, string>;
}) {
  const can = useCan();
  const villas = useVillaOptions();
  const methods = usePaymentMethods();
  const [start] = useState(() => ({
    villaId: initial?.villaId ?? "",
    checkIn: initial?.checkIn ?? "",
    checkOut: initial?.checkOut ?? "",
    poolHeating: initial?.poolHeatingRequested ?? false,
    guestName: initial && !initial.piiMasked ? initial.guestName : "",
    phone: initial && !initial.piiMasked ? initial.phone : "",
    email: initial && !initial.piiMasked ? (initial.email ?? "") : "",
    identityNumber: "",
    country: initial?.country ?? "",
    city: initial && !initial.piiMasked ? (initial.city ?? "") : "",
    address: initial && !initial.piiMasked ? (initial.address ?? "") : "",
    adults: String(Math.max(1, (initial?.guests ?? 2) - (initial?.children ?? 0))),
    children: String(initial?.children ?? 0),
    guestNames: initial && !initial.piiMasked ? (initial.guestNames ?? []).join("\n") : "",
    note: initial?.note ?? "",
    internalNote: initial?.internalNote ?? "",
    paymentPreference: initial?.paymentPreference ?? "prepayment",
    paymentMethodId: initial?.paymentMethodId ?? "",
    /* Yapılacak ön ödeme (eski sistem `prepayment_amount`): elle değiştirilince kilitlenir ve kayıtta
       gönderilir; "Otomatik ön ödemeyi doldur" kilidi açar. Düzenlemede kayıtlı tutar otomatikten farklıysa
       elle girilmiş sayılır (kayıtlı tutar korunur). */
    prepayLocked:
      initial?.paymentPreference === "prepayment" &&
      initial.autoPrepaymentTryMinor !== undefined &&
      initial.prepaymentTryMinor + (initial.companyDiscountTryMinor ?? 0) !==
        initial.autoPrepaymentTryMinor,
    prepayAmount: initial ? amountText(initial.prepaymentTryMinor) : "",
    /** Yapılmış ön ödeme / yapılmış kapıda ödeme (yalnız düzenlemede); toplam alınan = ikisinin toplamı. */
    prePaid: initial ? amountText(initial.prepaymentPaidTryMinor) : "",
    arrPaid: initial ? amountText(initial.onArrivalPaidTryMinor) : "",
    status: (initial?.status === "confirmed" ? "confirmed" : "pending") as "pending" | "confirmed",
    locale: initial?.locale ?? (initial ? "tr" : "de"),
    overrideStayRules: false,
    /** Rezervasyona özel indirim: türü (kim karşılar) ve tutarlar (İndirim adımı). */
    discKind: discKindOf(initial),
    ownerDisc: initial?.ownerDiscountTryMinor ? amountText(initial.ownerDiscountTryMinor) : "",
    companyDisc: initial?.companyDiscountTryMinor
      ? amountText(initial.companyDiscountTryMinor)
      : "",
  }));
  const [f, setF] = useState(start);
  const [localError, setLocalError] = useState<string | null>(null);
  /** İstemci hatasının ait olduğu adım (özel indirim hataları İndirim adımında). */
  const [localErrorStep, setLocalErrorStep] = useState<StepId>("fiyat");
  const [step, setStep] = useState<StepId>(startStep);
  const [visited, setVisited] = useState<Set<StepId>>(() => new Set([startStep]));
  const up = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const ready = Boolean(f.villaId && f.checkIn && f.checkOut && f.checkOut > f.checkIn);
  // Doluluk: [giriş, çıkış) — dolu geceler, çıkış günü (aynı gün giriş yapılabilir); düzenlemede kendi kaydı hariç.
  const occupancy = useOccupancyOverlay({
    villaId: f.villaId,
    around: initial?.checkIn,
    ownReservationId: initial?.id,
  });
  const quote = useQuery({
    queryKey: ["quote", f.villaId, f.checkIn, f.checkOut, f.poolHeating, initial?.id ?? null],
    queryFn: () =>
      post<Quote>("/reservations/quote", {
        villaId: f.villaId,
        checkIn: f.checkIn,
        checkOut: f.checkOut,
        poolHeating: f.poolHeating,
        // Düzenlemede kendi bloğu hariç tutulur (kaydetme ile aynı kural); diğer kayıtlar denetlenir.
        ...(initial ? { reservationId: initial.id } : {}),
      }),
    enabled: ready,
    retry: false,
  });
  const snap = quote.data
    ? f.paymentPreference === "full_payment"
      ? quote.data.fullPayment
      : quote.data.prepayment
    : null;

  /* ── Tutarlar (eski sistemle aynı kurallar) ──
     Kur sabitleme: düzenlemede tarih/villa veya havuz ısıtma değişmedikçe KAYITLI tutarlar ve kur
     gösterilir (sunucu da yeniden fiyatlamaz); yalnız ödeme bölümü kayıtlı toplamdan yeniden hesaplanır. */
  const stayChanged =
    Boolean(initial) &&
    (f.villaId !== initial?.villaId ||
      f.checkIn !== initial?.checkIn ||
      f.checkOut !== initial?.checkOut);
  const poolChanged = Boolean(initial) && f.poolHeating !== initial?.poolHeatingRequested;
  const useStored = Boolean(initial) && !stayChanged && !poolChanged;
  const rateBp = quote.data?.prepaymentRateBp ?? initial?.prepaymentRateBp ?? null;
  const base: Base | null =
    useStored && initial
      ? // Kayıtlı tutarlar özel indirimli: taban = kayıtlı toplam + kayıtlı özel indirimler.
        { ...initial, totalTryMinor: baseTotalOf(initial) }
      : snap;
  // Tarih/villa değişince elle ön ödeme yok sayılır (sunucu da otomatiğe döner).
  const manualActive = f.prepayLocked && !stayChanged && f.paymentPreference === "prepayment";
  /* Özel indirim tutarları (türe göre). Ekrandaki "Yapılacak ön ödeme" indirimli tutardır; sunucuya ve
     hesaba indirimsiz (taban) ön ödeme gider: elle girilen + firma indirimi. */
  const ownerOn = f.discKind === "owner" || f.discKind === "both";
  const companyOn = f.discKind === "company" || f.discKind === "both";
  const ownerMinor = ownerOn ? minorOf(f.ownerDisc || "0") : 0;
  const companyMinor = companyOn ? minorOf(f.companyDisc || "0") : 0;
  const discOk = ownerMinor !== null && companyMinor !== null;
  const ownerD = ownerMinor ?? 0;
  const companyD = companyMinor ?? 0;
  const typedPrepay = manualActive ? minorOf(f.prepayAmount) : null;
  const manualMinor = typedPrepay === null ? null : typedPrepay + companyD;
  const split =
    base && rateBp !== null
      ? paymentSplit({
          totalTryMinor: base.totalTryMinor,
          cleaningTryMinor: base.cleaningTryMinor,
          poolHeatingTryMinor: base.poolHeatingTryMinor,
          prepaymentRate: rateBp,
          preference: f.paymentPreference,
          manualPrepaymentTryMinor: manualMinor,
        })
      : null;
  const discBase =
    base && split
      ? {
          totalTryMinor: base.totalTryMinor,
          cleaningTryMinor: base.cleaningTryMinor,
          poolHeatingTryMinor: base.poolHeatingTryMinor,
          prepaymentTryMinor: split.prepaymentTryMinor,
          remainingTryMinor: split.remainingTryMinor,
          commissionTryMinor: null,
        }
      : null;
  const discLimits = discBase ? specialDiscountLimits(discBase) : null;
  const discIssues =
    discBase && discOk
      ? specialDiscountIssues(discBase, { ownerTryMinor: ownerD, companyTryMinor: companyD })
      : [];
  const discIssue = (path: string) => discIssues.find((i) => i.path === path)?.message;
  /** İndirimli (kaydedilecek) tutarlar: toplam, yapılacak ön ödeme, yapılacak kapıda ödeme. */
  const finalTotal = base ? base.totalTryMinor - ownerD - companyD : null;
  const pay = split
    ? {
        prepaymentTryMinor: Math.max(split.prepaymentTryMinor - companyD, 0),
        remainingTryMinor: Math.max(split.remainingTryMinor - ownerD, 0),
      }
    : null;
  const prePaidMinor = minorOf(f.prePaid || "0");
  const arrPaidMinor = minorOf(f.arrPaid || "0");
  const paidMinor =
    prePaidMinor === null || arrPaidMinor === null ? null : prePaidMinor + arrPaidMinor;
  const status0 = initial?.status ?? "pending";
  const closed = status0 === "cancelled" || status0 === "rejected";
  const canConfirm = can("reservations.confirm_payment");
  /* Konaklama kuralı (minimum gece / boş gün) aşımı: kutucuk yalnız seçilen tarihler bir kuralı bozuyorsa
     gösterilir. Düzenlemede kurallar yalnız tarih/villa değişince denetlenir (sunucuyla aynı). */
  const ruleViolations = initial && !stayChanged ? [] : (quote.data?.violations ?? []);
  const overrideRules = ruleViolations.length > 0 && f.overrideStayRules;
  const rulesSection =
    ruleViolations.length > 0 ? (
      <section className="rfw-sec" aria-labelledby="rfw-kural">
        <h3 id="rfw-kural">Konaklama kuralları</h3>
        <p className="rfw-sec-desc">
          Seçilen tarihler villanın konaklama kuralına uymuyor. Bilerek kaydetmek için işaretleyin;
          kimin aştığı kayda geçer.
        </p>
        <div className="stack" style={{ gap: 8, marginBottom: 12 }}>
          {ruleViolations.map((v) => (
            <div key={v.code} className="alert alert-warning">
              {v.message}
            </div>
          ))}
        </div>
        <Checkbox
          label="Bu rezervasyon için kuralı uygulama"
          checked={f.overrideStayRules}
          onChange={(v) => up({ overrideStayRules: v })}
        />
      </section>
    ) : null;

  /* Havuz ısıtma (Fiyatlandırma adımında, tutar dökümünün altında): yalnız villada bu tarihlerde sunuluyorsa;
     kayıtlı rezervasyonda seçili olan, kaldırılabilsin diye görünür kalır. Temizlik dökümde gösterilir. */
  const showPool = quote.data?.poolHeatingOffered === true || f.poolHeating;
  const poolHintId = useId();
  /* Havuz ısıtma: işaret kutusu doğrudan alan başlığında; ücret yanında salt okunur. */
  const poolNote =
    quote.data?.poolHeatingOffered === false && f.poolHeating
      ? "Bu tarihlerde sunulmuyor"
      : !f.poolHeating
        ? "İşaretlenirse ücrete eklenir"
        : undefined;
  const poolFee = base?.poolHeatingTryMinor || null;
  const poolField = showPool ? (
    <div className="field rfw-poolfield">
      <label className="rfw-poolcheck">
        <input
          type="checkbox"
          checked={f.poolHeating}
          onChange={(e) => up({ poolHeating: e.target.checked })}
        />
        <span>Havuz Isıtma Ücreti</span>
      </label>
      <div className="money-in is-readonly">
        <span className="money-cur" aria-hidden>
          ₺
        </span>
        <input
          readOnly
          aria-readonly
          aria-label="Havuz Isıtma Ücreti tutarı"
          aria-describedby={poolNote ? poolHintId : undefined}
          value={f.poolHeating && poolFee ? amountText(poolFee) : ""}
          placeholder="—"
        />
      </div>
      {poolNote ? (
        <p className="field-hint" id={poolHintId}>
          {poolNote}
        </p>
      ) : null}
    </div>
  ) : null;

  /* Kaydedilmemiş değişiklik: başlangıç değerlerinden farklıysa. Kaydetmeden sayfadan çıkarken onay sorulur
     (uygulama içi geçiş ve tarayıcı kapatma/yenileme). Gönderim sürerken (başarıda yönlendirme) sorulmaz. */
  const dirty = JSON.stringify(f) !== JSON.stringify(start);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const submittedRef = useRef(false);
  const leave = useBlocker({
    shouldBlockFn: () => dirty && !busyRef.current && !submittedRef.current,
    enableBeforeUnload: () => dirty && !busyRef.current && !submittedRef.current,
    withResolver: true,
  });
  useEffect(() => {
    if (!busy) submittedRef.current = false;
  }, [busy]);

  /* Sunucu alan hataları: hatanın olduğu ilk adıma geç. */
  const errorSteps = new Set<StepId>(Object.keys(fieldErrors).map(stepOfField));
  if (localError) errorSteps.add(localErrorStep);
  const firstErrorStep = STEPS.find((s) => errorSteps.has(s.id))?.id;
  const errKey = Object.keys(fieldErrors).join("|");
  useEffect(() => {
    if (firstErrorStep) setStep(firstErrorStep);
  }, [errKey, localError]);
  const go = (id: StepId) => {
    setStep(id);
    setVisited((v) => new Set(v).add(id));
    document.querySelector(".rfw")?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  };
  const idx = STEPS.findIndex((s) => s.id === step);
  const last = idx === STEPS.length - 1;
  const meta = STEPS[idx] ?? STEPS[0];

  const prepayError = manualActive && minorOf(f.prepayAmount) === null ? AMOUNT_HINT : undefined;
  const prePaidError = initial && prePaidMinor === null ? AMOUNT_HINT : undefined;
  const arrPaidError = initial && arrPaidMinor === null ? AMOUNT_HINT : undefined;
  const paidError = prePaidError ?? arrPaidError;
  // Onay (eski sistemle aynı): alınan tutar 0 iken rezervasyon onaylanamaz.
  const confirmBlocked = f.status === "confirmed" && (paidMinor ?? 0) <= 0;
  const done: Record<StepId, boolean> = {
    bilgi:
      ready &&
      f.guestName.trim().length >= 2 &&
      f.phone.trim().length >= 5 &&
      Number(f.adults) >= 1,
    fiyat:
      visited.has("fiyat") &&
      (useStored || Boolean(quote.data?.available)) &&
      !prepayError &&
      !paidError &&
      !confirmBlocked,
    indirim: visited.has("indirim") && discOk && discIssues.length === 0,
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Son adım dışında Enter/İleri bir sonraki adıma geçer; düzenlemede Kaydet her adımda durur.
    const next = STEPS[idx + 1];
    if (next) return go(next.id);
    save();
  };
  const save = () => {
    setLocalError(null);
    const fail = (m: string, at: StepId = "fiyat") => {
      go(at);
      setLocalErrorStep(at);
      setLocalError(m);
    };
    if (manualActive && manualMinor === null) return fail("Yapılacak ön ödeme tutarı geçersiz.");
    const prepaymentAmount = manualMinor === null ? null : decimalOf(manualMinor);
    if (!discOk) return fail("Özel indirim tutarı geçersiz.", "indirim");
    if (discIssues.length > 0)
      return fail(discIssues[0]?.message ?? "Özel indirim geçersiz.", "indirim");
    const prepaymentPaid = initial ? parseAmount(f.prePaid || "0") : null;
    const onArrivalPaid = initial ? parseAmount(f.arrPaid || "0") : null;
    if (initial && (!prepaymentPaid || !onArrivalPaid))
      return fail("Yapılmış ödeme tutarı geçersiz.");
    if (confirmBlocked) return fail(CONFIRM_GUARD);
    const body: ReservationBody = {
      villaId: f.villaId,
      checkIn: f.checkIn,
      checkOut: f.checkOut,
      poolHeating: f.poolHeating,
      guestName: f.guestName,
      phone: f.phone,
      // İkinci telefon formdan kaldırıldı; düzenlemede kayıtlı değer olduğu gibi korunur.
      phone2: initial && !initial.piiMasked ? (initial.phone2 ?? null) : null,
      email: f.email || null,
      identityNumber: f.identityNumber || null,
      country: f.country || null,
      city: f.city || null,
      address: f.address || null,
      guests: Number(f.adults) + Number(f.children || 0),
      children: Number(f.children || 0),
      guestNames: f.guestNames
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean),
      note: f.note || null,
      internalNote: f.internalNote.trim() || null,
      paymentPreference: f.paymentPreference,
      paymentMethodId: f.paymentMethodId || null,
      prepaymentAmount,
      locale: f.locale || null,
      overrideStayRules: overrideRules,
      specialDiscount: { owner: decimalOf(ownerD), company: decimalOf(companyD) },
      ...(initial
        ? {
            expectedRevision: initial.revision,
            // Yapılmış ödemeler yalnız değiştiyse (onay yetkisi gerekir); durum yalnız onaya geçişte.
            ...(prepaymentPaid && amountToMinor(prepaymentPaid) !== initial.prepaymentPaidTryMinor
              ? { prepaymentPaid }
              : {}),
            ...(onArrivalPaid && amountToMinor(onArrivalPaid) !== initial.onArrivalPaidTryMinor
              ? { onArrivalPaid }
              : {}),
            ...(f.status === "confirmed" && initial.status === "pending"
              ? { status: "confirmed" }
              : {}),
          }
        : {}),
    };
    submittedRef.current = true;
    onSubmit(body);
  };

  const err = (k: string) => fieldErrors[k];
  const maxGuests = (villas.data ?? []).find((v) => v.id === f.villaId)?.maxGuests ?? null;
  const people = Number(f.adults || 0) + Number(f.children || 0);
  const availability = !ready
    ? null
    : quote.isPending
      ? { tone: "neutral", text: "Hesaplanıyor…" }
      : quote.isError
        ? { tone: "danger", text: "Fiyat alınamadı" }
        : quote.data && !quote.data.available
          ? { tone: "danger", text: "Tarihler dolu" }
          : quote.data?.violations.length
            ? { tone: "warning", text: "Kural uyarısı" }
            : { tone: "success", text: "Tarihler müsait" };

  /* Fiyatlandırma adımı: durum satırı (tutar alanlarının üstünde). Tutarlar ve uyarılar priceBlock ile aynı kaynaktan. */
  const priceStatus = !ready ? (
    <p className="muted rfw-status">Önce villa ve tarihleri seçin, tutarlar kendiliğinden gelir.</p>
  ) : useStored ? (
    <p className="muted rfw-status">
      Kayıtlı tutarlar ve kur korunur. Tarih, villa ya da havuz ısıtma değişirse yeniden hesaplanır.
    </p>
  ) : quote.isPending ? (
    <p className="muted rfw-status" role="status">
      Hesaplanıyor…
    </p>
  ) : quote.isError ? (
    <div className="alert alert-error rfw-status" role="alert">
      {errorMessage(quote.error)}
    </div>
  ) : quote.data ? (
    <div className="stack rfw-status">
      {!quote.data.available ? (
        <div className="alert alert-error">Seçilen tarihler dolu.</div>
      ) : null}
      {quote.data.available && quote.data.violations.length === 0 ? (
        <p className="rf-ok" role="status">
          <Icon name="check" /> Tarihler müsait
        </p>
      ) : null}
      {/* Kural ihlalleri ayrı "Konaklama kuralları" bölümünde (kutucukla birlikte) gösterilir. */}
    </div>
  ) : null;
  const shown = base;
  /* Toplam başlığı dinamik (Toplam = indirimli konaklama + temizlik + havuz ısıtma): toplamda temizlik
     ve/veya havuz ısıtma varsa adları yazılır ("Toplam Tutar (… Dahil)", "Konaklama Tutarı (… Hariç)");
     hiçbiri yoksa "Toplam Tutar" ve "Konaklama Tutarı". */
  const extrasLabel = shown
    ? [
        shown.cleaningTryMinor > 0 ? "Temizlik" : null,
        shown.poolHeatingTryMinor > 0 ? "Havuz Isıtma" : null,
      ]
        .filter(Boolean)
        .join(" ve ")
    : "";
  // "Temizlik ve Havuz Isıtma Ücreti", "Temizlik Ücreti", "Havuz Isıtma Ücreti" (başlık parantezleri)
  const extrasFee = extrasLabel ? `${extrasLabel} Ücreti` : "";

  return (
    <form onSubmit={submit} className="rfw rz" noValidate aria-label={meta.title}>
      <nav className="rfw-nav" aria-label="Form adımları">
        <ol className="rfw-steps">
          {STEPS.map((s, i) => {
            const isDone = done[s.id] && !errorSteps.has(s.id);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  className={`rfw-step ${s.id === step ? "is-active" : ""} ${isDone ? "is-done" : ""} ${errorSteps.has(s.id) ? "has-error" : ""}`}
                  aria-current={s.id === step ? "step" : undefined}
                  onClick={() => go(s.id)}
                >
                  <span className="rfw-step-icon" aria-hidden>
                    {isDone && s.id !== step ? <Icon name="check" size={18} /> : i + 1}
                  </span>
                  <span className="rfw-step-label">{s.label}</span>
                  <span className="sr-only">
                    {errorSteps.has(s.id) ? " — hata var" : isDone ? " — tamamlandı" : ""}
                  </span>
                  {errorSteps.has(s.id) ? <span className="rfw-step-dot" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="rfw-main">
        <header className="rfw-head">
          <h2>{meta.title}</h2>
          <p>{meta.desc}</p>
        </header>

        {initial?.piiMasked || localError ? (
          <div className="rf-alerts">
            {initial?.piiMasked ? (
              <div className="alert alert-warning">
                Misafir kişisel verilerini görme yetkiniz olmadığı için bu rezervasyonu
                düzenleyemezsiniz.
              </div>
            ) : null}
            {localError ? (
              <div className="alert alert-error" role="alert">
                {localError}
              </div>
            ) : null}
          </div>
        ) : null}

        {step === "bilgi" ? (
          <>
            <section className="rfw-sec" aria-labelledby="rfw-konaklama">
              <h3 id="rfw-konaklama">Konaklama</h3>
              <div className="rz-stay">
                <VillaSearch
                  compact
                  required
                  villas={(villas.data ?? []).filter((v) => !v.deletedAt || v.id === f.villaId)}
                  loading={villas.isPending}
                  value={f.villaId}
                  withCovers={can("villas.view")}
                  error={err("villaId")}
                  onSelect={(id) => up({ villaId: id })}
                />
                <DateRangeField
                  fromLabel="Giriş"
                  toLabel="Çıkış"
                  from={f.checkIn}
                  to={f.checkOut}
                  fromError={err("checkIn")}
                  toError={err("checkOut")}
                  onChange={(r) => up({ checkIn: r.from, checkOut: r.to })}
                  minSpan={1}
                  unit="checkout"
                  presets={[]}
                  required
                  overlay={occupancy}
                />
              </div>
              <div className="cap rz-people">
                <div>
                  <h4>Yetişkin</h4>
                  <Counter
                    label="Yetişkin"
                    unit="yetişkin"
                    required
                    max={100}
                    value={f.adults === "" ? null : Number(f.adults)}
                    error={err("guests")}
                    onChange={(n) => up({ adults: n === null ? "" : String(n) })}
                  />
                </div>
                <div>
                  <h4>Çocuk</h4>
                  <Counter
                    label="Çocuk"
                    unit="çocuk"
                    min={0}
                    max={99}
                    required
                    value={f.children === "" ? null : Number(f.children)}
                    error={err("children")}
                    onChange={(n) => up({ children: n === null ? "" : String(n) })}
                  />
                </div>
              </div>
              {maxGuests && people > maxGuests ? (
                <p className="rfw-avail is-warning" role="status">
                  <Icon name="alert" size={18} /> Bu villa {maxGuests} kişilik, siz {people} kişi
                  yazdınız.
                </p>
              ) : null}
              {availability &&
              (availability.tone === "danger" || availability.tone === "warning") ? (
                <p className={`rfw-avail is-${availability.tone}`} role="status">
                  {availability.tone === "warning"
                    ? "Bu tarihler villanın konaklama kuralına uymuyor. Ayrıntısı Fiyatlandırma adımında."
                    : availability.text}
                </p>
              ) : null}
            </section>

            <section className="rfw-sec" aria-labelledby="rfw-misafir">
              <h3 id="rfw-misafir">Misafir bilgileri</h3>
              <p className="rfw-sec-desc">Rezervasyonu yapan kişi.</p>
              <div className="rfw-grid rfw-grid-2">
                <TextField
                  label="Ad soyad"
                  value={f.guestName}
                  error={err("guestName")}
                  onChange={(e) => up({ guestName: e.target.value })}
                  required
                />
                <PhoneField
                  label="Telefon"
                  home="DE"
                  value={f.phone}
                  error={err("phone")}
                  onChange={(phone) => up({ phone })}
                  required
                />
                <TextField
                  label="E-posta"
                  type="email"
                  value={f.email}
                  error={err("email")}
                  onChange={(e) => up({ email: e.target.value })}
                />
                <Choice
                  label="İletişim dili"
                  value={f.locale}
                  onChange={(locale) => up({ locale })}
                  options={[
                    { value: "de", label: "Almanca" },
                    { value: "tr", label: "Türkçe" },
                    { value: "en", label: "İngilizce" },
                  ]}
                />
              </div>
            </section>

            <section className="rfw-sec" aria-labelledby="rfw-kimlik">
              <h3 id="rfw-kimlik">Kimlik ve adres</h3>
              <p className="rfw-sec-desc">Şimdi boş bırakıp sonra da doldurabilirsiniz.</p>
              <div className="rfw-grid rfw-grid-2">
                <TextField
                  label="TC kimlik / pasaport"
                  value={f.identityNumber}
                  error={err("identityNumber")}
                  placeholder={initial?.identityNumber ? "•••••• (kayıtlı)" : undefined}
                  hint={initial?.identityNumber ? "Değiştirmek için yeni numara yazın." : undefined}
                  onChange={(e) => up({ identityNumber: e.target.value })}
                />
                <SelectField
                  label="Ülke"
                  value={f.country}
                  error={err("country")}
                  onChange={(e) =>
                    up({
                      country: e.target.value,
                      city: e.target.value === f.country ? f.city : "",
                    })
                  }
                  options={[
                    { value: "", label: "Seçiniz…" },
                    // Listede olmayan eski kayıt değeri korunur (seçili görünür).
                    ...(f.country && !COUNTRIES.includes(f.country)
                      ? [{ value: f.country, label: `${f.country} (kayıtlı)` }]
                      : []),
                    ...COUNTRIES.map((c) => ({ value: c, label: c })),
                  ]}
                />
                {f.country === TURKEY ? (
                  <SelectField
                    label="Şehir"
                    value={f.city}
                    error={err("city")}
                    onChange={(e) => up({ city: e.target.value })}
                    options={[
                      { value: "", label: "Seçiniz…" },
                      ...(f.city && !TR_PROVINCES.includes(f.city)
                        ? [{ value: f.city, label: `${f.city} (kayıtlı)` }]
                        : []),
                      ...TR_PROVINCES.map((c) => ({ value: c, label: c })),
                    ]}
                  />
                ) : f.country ? (
                  <CityField
                    code={countryCode(f.country)}
                    value={f.city}
                    error={err("city")}
                    onChange={(v) => up({ city: v })}
                  />
                ) : (
                  <SelectField
                    label="Şehir"
                    value=""
                    disabled
                    hint="Önce ülke seçin."
                    options={[{ value: "", label: "Seçiniz…" }]}
                  />
                )}
                <TextField
                  label="Adres"
                  maxLength={300}
                  value={f.address}
                  error={err("address")}
                  onChange={(e) => up({ address: e.target.value })}
                />
                <div className="rfw-span-2">
                  <TextAreaField
                    label="Misafir listesi"
                    rows={3}
                    placeholder="Her satıra bir isim"
                    hint="Villada kalacak herkes, her satıra bir isim."
                    value={f.guestNames}
                    error={
                      err("guestNames") ??
                      Object.entries(fieldErrors).find(([k]) => k.startsWith("guestNames."))?.[1]
                    }
                    onChange={(e) => up({ guestNames: e.target.value })}
                  />
                </div>
              </div>
            </section>

            <section className="rfw-sec" aria-labelledby="rfw-notlar">
              <h3 id="rfw-notlar">Notlar</h3>
              <div className="rfw-grid rfw-grid-2 rz-notes">
                <TextAreaField
                  label="Not"
                  rows={3}
                  hint="Misafirin isteği ya da misafire dair not."
                  value={f.note}
                  error={err("note")}
                  onChange={(e) => up({ note: e.target.value })}
                />
                <TextAreaField
                  label="Bizim not"
                  rows={3}
                  maxLength={2000}
                  hint="Yalnız panelde görünür, misafire gitmez."
                  value={f.internalNote}
                  error={err("internalNote")}
                  onChange={(e) => up({ internalNote: e.target.value })}
                />
              </div>
            </section>
          </>
        ) : null}

        {step === "fiyat" ? (
          <>
            {rulesSection}
            <section className="rfw-sec" aria-labelledby="rfw-tutar">
              <h3 id="rfw-tutar">Tutar özeti</h3>
              {priceStatus}
              {shown ? <CurrencyLock v={shown} /> : null}
              <div className="rz-bill">
                <MoneyField
                  label={extrasFee ? `Konaklama Tutarı (${extrasFee} Hariç)` : "Konaklama Tutarı"}
                  minor={shown?.accommodationTryMinor}
                  hint={shown?.discountAmountTryMinor ? "Dönem indirimi düşüldü." : undefined}
                />
                {/* Temizlik ve havuz ısıtma yalnız tutarları varsa; kur yukarıdaki döviz şeridinde. */}
                {shown && shown.cleaningTryMinor > 0 ? (
                  <MoneyField label="Temizlik Ücreti" minor={shown.cleaningTryMinor} />
                ) : null}
                {poolField ??
                  (shown && shown.poolHeatingTryMinor > 0 ? (
                    <MoneyField label="Havuz Isıtma Ücreti" minor={shown.poolHeatingTryMinor} />
                  ) : null)}
                <MoneyField
                  label={extrasFee ? `Toplam Tutar (${extrasFee} Dahil)` : "Toplam Tutar"}
                  minor={finalTotal}
                  hint={
                    ownerD + companyD > 0
                      ? `Özel indirim (${amountText(ownerD + companyD)} TL) düşülmüş.`
                      : undefined
                  }
                  strong
                />
                <MoneyField
                  label="Hasar depozitosu"
                  minor={shown?.depositTryMinor}
                  hint="Toplama dahil değil. Hasar olmadığı takdirde iade edilir."
                />
              </div>
            </section>
            {closed ? (
              <section className="rfw-sec" aria-labelledby="rfw-odeme">
                <h3 id="rfw-odeme">Ödeme ve tahsilat</h3>
                <p className="muted">
                  Reddedilen / iptal edilen rezervasyonda ödeme bilgileri gösterilmez.
                </p>
              </section>
            ) : (
              <section className="rfw-sec" aria-labelledby="rfw-odeme">
                <h3 id="rfw-odeme">Ödeme ve tahsilat</h3>
                <div className="rfw-grid rfw-grid-2">
                  <Choice
                    label="Ödeme tercihi"
                    value={f.paymentPreference}
                    error={err("paymentPreference")}
                    onChange={(paymentPreference) => up({ paymentPreference })}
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
                <div className="rz-pay">
                  <div>
                    <h4>Ön ödeme</h4>
                    {status0 === "confirmed" ? (
                      <MoneyField
                        label="Yapılacak ön ödeme"
                        minor={initial?.prepaymentTryMinor}
                        hint="Onaylı kayıtta sabittir."
                      />
                    ) : f.paymentPreference === "full_payment" ? (
                      <MoneyField
                        label="Yapılacak ön ödeme"
                        minor={pay?.prepaymentTryMinor}
                        hint="Tamamı seçildi: toplam tutar."
                      />
                    ) : (
                      <div className="rfw-prepay">
                        <MoneyInput
                          label="Yapılacak ön ödeme"
                          value={
                            manualActive ? f.prepayAmount : amountText(pay?.prepaymentTryMinor)
                          }
                          placeholder="—"
                          error={err("prepaymentAmount") ?? prepayError}
                          hint={
                            manualActive
                              ? "Elle girildi."
                              : rateBp !== null
                                ? `Konaklamanın %${(rateBp / 100).toLocaleString("tr-TR")} kadarı, otomatik.`
                                : undefined
                          }
                          onChange={(v) => up({ prepayLocked: true, prepayAmount: v })}
                        />
                        {manualActive ? (
                          <button
                            type="button"
                            className="rfw-fill"
                            onClick={() => up({ prepayLocked: false, prepayAmount: "" })}
                          >
                            Otomatik ön ödemeyi doldur
                          </button>
                        ) : null}
                      </div>
                    )}
                    {initial ? (
                      <div className="rfw-prepay">
                        <MoneyInput
                          label="Yapılmış ön ödeme"
                          value={f.prePaid}
                          placeholder="0,00"
                          disabled={!canConfirm}
                          error={err("prepaymentPaid") ?? prePaidError}
                          hint={canConfirm ? undefined : "Değiştirme yetkiniz yok."}
                          onChange={(v) => up({ prePaid: v })}
                        />
                        {canConfirm && split ? (
                          <button
                            type="button"
                            className="rfw-fill"
                            onClick={() => up({ prePaid: amountText(pay?.prepaymentTryMinor) })}
                          >
                            {f.paymentPreference === "full_payment"
                              ? "Tamamını doldur"
                              : "Yapılacak ön ödemeyi doldur"}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <div>
                    <h4>Kapıda ödeme</h4>
                    <MoneyField label="Yapılacak kapıda ödeme" minor={pay?.remainingTryMinor} />
                    {initial ? (
                      <div className="rfw-prepay">
                        <MoneyInput
                          label="Yapılmış kapıda ödeme"
                          value={f.arrPaid}
                          placeholder="0,00"
                          disabled={!canConfirm}
                          error={err("onArrivalPaid") ?? arrPaidError}
                          hint={canConfirm ? undefined : "Değiştirme yetkiniz yok."}
                          onChange={(v) => up({ arrPaid: v })}
                        />
                        {canConfirm &&
                        base &&
                        prePaidMinor !== null &&
                        finalTotal !== null &&
                        finalTotal - prePaidMinor > 0 &&
                        arrPaidMinor !== finalTotal - prePaidMinor ? (
                          <button
                            type="button"
                            className="rfw-fill"
                            onClick={() => up({ arrPaid: amountText(finalTotal - prePaidMinor) })}
                          >
                            Kalanı doldur
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
                {initial && paidMinor !== null && finalTotal ? (
                  <div className="rz-paid">
                    <span aria-hidden>
                      <i style={{ width: `${Math.min(100, (paidMinor / finalTotal) * 100)}%` }} />
                    </span>
                    <p>
                      Alınan <b>{formatMoney(paidMinor)}</b>
                    </p>
                    <p>
                      {paidMinor >= finalTotal ? (
                        "Tamamı ödendi"
                      ) : (
                        <>
                          Kalan <b>{formatMoney(finalTotal - paidMinor)}</b>
                        </>
                      )}
                    </p>
                  </div>
                ) : null}
                {initial ? (
                  <Choice
                    label="Durum"
                    value={status0 === "pending" ? f.status : "confirmed"}
                    disabled={!canConfirm || status0 !== "pending"}
                    error={err("status") ?? (confirmBlocked ? CONFIRM_GUARD : undefined)}
                    hint={
                      status0 !== "pending"
                        ? undefined
                        : canConfirm
                          ? "Onaylayıp kaydedince misafire onay e-postası gider."
                          : "Onaylama yetkiniz yok."
                    }
                    onChange={(status) => up({ status })}
                    options={[
                      { value: "pending", label: "Bekliyor" },
                      { value: "confirmed", label: "Onaylandı" },
                    ]}
                  />
                ) : null}
              </section>
            )}
          </>
        ) : null}

        {step === "indirim" ? (
          <>
            <section className="rfw-sec" aria-labelledby="rfw-donem">
              <h3 id="rfw-donem">Villa fiyat dönemi indirimi</h3>
              <p className="rfw-sec-desc">
                Villanın Fiyatlar bölümünde yazılı indirimdir, kendiliğinden uygulanır.
              </p>
              {!ready ? (
                <p className="muted">Villa ve tarihleri seçince burada görünür.</p>
              ) : (
                <div className="rz-bill">
                  <MoneyField
                    label="Dönem indirimi"
                    minor={base ? (base.discountAmountTryMinor ?? 0) : null}
                    hint={
                      base && !base.discountAmountTryMinor
                        ? "Bu tarihlerde dönem indirimi yok."
                        : "Konaklama tutarından düşülmüştür."
                    }
                  />
                </div>
              )}
              {f.villaId && can("prices.view") ? (
                <Link
                  to="/villalar/$id"
                  params={{ id: f.villaId }}
                  search={{ tab: "fiyatlar" }}
                  className="rfw-link"
                >
                  Villanın fiyat dönemlerini aç
                </Link>
              ) : null}
            </section>

            <section className="rfw-sec" aria-labelledby="rfw-ozel-indirim">
              <h3 id="rfw-ozel-indirim">Rezervasyona özel indirim</h3>
              <p className="rfw-sec-desc">
                Emlak sahibinin indirimi kapıda ödemeden, firmanın indirimi ön ödemeden düşer.
              </p>
              {closed ? (
                <p className="muted">
                  Reddedilen / iptal edilen rezervasyonda indirim değiştirilmez.
                </p>
              ) : (
                <>
                  <div>
                    <Choice
                      label="İndirimi kim karşılıyor?"
                      value={f.discKind}
                      onChange={(discKind) => up({ discKind })}
                      options={[
                        { value: "none", label: "İndirim yok" },
                        { value: "owner", label: "Emlak sahibi" },
                        { value: "company", label: "Firma" },
                        { value: "both", label: "İkisi birlikte" },
                      ]}
                    />
                  </div>
                  {ownerOn || companyOn ? (
                    <div className="rfw-grid rfw-grid-2 rfw-gap-top">
                      {ownerOn ? (
                        <div className="rfw-disc-card">
                          <MoneyInput
                            label="Emlak sahibi indirimi (kapıda ödemeden düşer)"
                            value={f.ownerDisc}
                            placeholder="0,00"
                            error={
                              err("specialDiscount.owner") ??
                              (ownerMinor === null
                                ? AMOUNT_HINT
                                : discIssue("specialDiscount.owner"))
                            }
                            hint={
                              discLimits
                                ? `Temizlik hariç tutar üzerinden; en fazla ${amountText(discLimits.owner)} TL (kapıda ödeme).`
                                : "Temizlik hariç tutar üzerinden uygulanır."
                            }
                            onChange={(v) => up({ ownerDisc: v })}
                          />
                        </div>
                      ) : null}
                      {companyOn ? (
                        <div className="rfw-disc-card">
                          <MoneyInput
                            label="Firma indirimi (ön ödemeden düşer)"
                            value={f.companyDisc}
                            placeholder="0,00"
                            error={
                              err("specialDiscount.company") ??
                              (companyMinor === null
                                ? AMOUNT_HINT
                                : discIssue("specialDiscount.company"))
                            }
                            hint={
                              discLimits
                                ? `Kapıda ödeme değişmez; en fazla ${amountText(discLimits.company)} TL (ön ödeme). Komisyondan düşer.`
                                : "Kapıda ödeme değişmez; komisyondan düşer."
                            }
                            onChange={(v) => up({ companyDisc: v })}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <h4 className="rz-after">İndirim sonrası</h4>
                  <div className="rz-bill">
                    {ownerD + companyD > 0 ? (
                      <MoneyField label="Toplam özel indirim" minor={ownerD + companyD} />
                    ) : null}
                    <MoneyField label="Yapılacak ön ödeme" minor={pay?.prepaymentTryMinor} />
                    <MoneyField label="Yapılacak kapıda ödeme" minor={pay?.remainingTryMinor} />
                    <MoneyField label="Toplam tutar" minor={finalTotal} strong />
                  </div>
                </>
              )}
            </section>
          </>
        ) : null}

        <div className="rfw-actions">
          <span className={`rfw-dirty ${dirty ? "is-dirty" : ""}`} role="status">
            {dirty ? <>Kaydedilmemiş değişiklik</> : "Değişiklik yok"}
          </span>
          <div className="rfw-actions-btns">
            <Button disabled={idx === 0} onClick={() => go(STEPS[idx - 1]?.id ?? "bilgi")}>
              Geri
            </Button>
            {last ? null : (
              <Button type="submit" variant={initial ? "secondary" : "primary"}>
                İleri
              </Button>
            )}
            {last || initial ? (
              <Button
                variant="primary"
                busy={busy}
                disabled={
                  Boolean(initial?.piiMasked) ||
                  !can(initial ? "reservations.update" : "reservations.create")
                }
                onClick={save}
              >
                {submitLabel}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {leave.status === "blocked" ? (
        <Modal
          open
          title="Kaydedilmemiş değişiklikler var"
          onClose={() => leave.reset()}
          footer={
            <>
              <Button onClick={() => leave.reset()}>Formda kal</Button>
              <Button variant="danger" onClick={() => leave.proceed()}>
                Kaydetmeden çık
              </Button>
            </>
          }
        >
          <p>Bu sayfadan çıkarsanız girdiğiniz bilgiler kaybolur.</p>
        </Modal>
      ) : null}
    </form>
  );
}

/** Birkaç seçenekten biri, düğme düğme (açılır liste yerine). */
function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  error,
  hint,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  error?: string | undefined;
  hint?: string | undefined;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="field rz-choice">
      <span className="field-label" id={id}>
        {label}
      </span>
      <div className="st-seg" role="group" aria-labelledby={id}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            data-value={o.value}
            aria-pressed={o.value === value}
            disabled={disabled}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      {error ? (
        <p className="field-msg" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

export const conflictMessage = (err: unknown) =>
  err instanceof ApiError && err.isConflict ? err.message : null;

/** Tutar metni (para birimi simgesi ayrı gösterilir): ₺78.100,00 → "78.100,00". */
const amountText = (minor: number | null | undefined) =>
  minor === null || minor === undefined ? "" : formatMoney(minor).replace("₺", "");

/** Salt okunur tutar alanı: para birimi solda ayrı bölümde; hesaplanan değer gri zeminle ayırt edilir. */
function MoneyField({
  label,
  minor,
  hint,
  strong,
}: {
  label: string;
  minor: number | null | undefined;
  hint?: string | undefined;
  strong?: boolean;
}) {
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <div className={`money-in is-readonly ${strong ? "is-strong" : ""}`}>
          <span className="money-cur" aria-hidden>
            ₺
          </span>
          <input {...p} readOnly aria-readonly value={amountText(minor)} placeholder="—" />
        </div>
      )}
    </Field>
  );
}

/** Düzenlenebilir tutar alanı (TL); değer metin olarak tutulur, doğrulama mevcut parseAmount ile. */
function MoneyInput({
  label,
  value,
  onChange,
  error,
  placeholder,
  hint,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | undefined;
  placeholder?: string;
  hint?: string | undefined;
  disabled?: boolean;
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(p) => (
        <div className={`money-in ${disabled ? "is-readonly" : ""}`}>
          <span className="money-cur" aria-hidden>
            ₺
          </span>
          <input
            {...p}
            inputMode="decimal"
            disabled={disabled}
            placeholder={placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      )}
    </Field>
  );
}

const AMOUNT_HINT = "Geçerli bir tutar girin (ör. 1.500,50).";
const CONFIRM_GUARD =
  "Ödeme alınmadan rezervasyon onaylanamaz. Önce 'Yapılmış ön ödeme' ya da 'Yapılmış kapıda ödeme' alanını doldurun.";

/** Tutar metni → kuruş (geçersizse null). */
/** Kuruş → API tutar metni ("1234.50"). */
const decimalOf = (minor: number) => (minor / 100).toFixed(2);

/** Kayıtlı rezervasyonun indirimsiz (taban) toplamı: kayıtlı toplam + özel indirimler. */
const baseTotalOf = (r: Reservation) =>
  r.totalTryMinor + (r.ownerDiscountTryMinor ?? 0) + (r.companyDiscountTryMinor ?? 0);

type DiscKind = "none" | "owner" | "company" | "both";
const discKindOf = (r: Reservation | undefined): DiscKind => {
  const o = (r?.ownerDiscountTryMinor ?? 0) > 0;
  const c = (r?.companyDiscountTryMinor ?? 0) > 0;
  return o && c ? "both" : o ? "owner" : c ? "company" : "none";
};

const minorOf = (v: string) => {
  const a = parseAmount(v);
  return a === null ? null : amountToMinor(a);
};

/** Tutar gösterimi için gereken alanlar (teklif veya kayıtlı rezervasyon). */
type Base = Pick<
  Snapshot,
  | "totalTryMinor"
  | "discountAmountTryMinor"
  | "accommodationTryMinor"
  | "cleaningTryMinor"
  | "poolHeatingTryMinor"
  | "depositTryMinor"
  | "exchangeRate"
  | "quoteCurrency"
  | "accommodationOriginalMinor"
  | "cleaningOriginalMinor"
  | "cleaningCurrency"
  | "poolHeatingOriginalMinor"
  | "poolHeatingCurrency"
  | "depositOriginalMinor"
  | "depositCurrency"
>;
