import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { CalendarOverlay, DayDecor } from "../../components/date-picker.tsx";
import { get } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { addDaysIso } from "../../lib/format.ts";
import { isIsoDate, longTr, todayIso } from "../../lib/dates.ts";
import { daySplit, nightKind, type CalBlock, type NightKind } from "../calendar.ts";

/**
 * Rezervasyon formu tarih seçicisinde doluluk — YALNIZ GÖRSEL BİLGİ ve takvimden seçim kolaylığı.
 *
 * Kural (sunucuyla aynı): konaklama [giriş, çıkış). Çıkış günü geceye dahil değildir. Sınır günleri çapraz
 * bölünür (takvim ekranı ve public takvimle aynı dil): sol üst = sabah çıkış, sağ alt = öğleden sonra giriş.
 *  - Dolu gece   : tam dolu; o gün giriş yapılamaz.
 *  - Çıkış günü  : sol üst dolu — önceki konaklama sabah biter, aynı gün yeni giriş yapılabilir.
 *  - Giriş günü  : sağ alt dolu — sonraki konaklama o gün başlar; bu güne kadar kalınıp çıkış yapılabilir.
 *  - Devir günü  : iki yarı dolu — biri çıkar, diğeri girer.
 *  - Müsait      : işaretsiz.
 * Giriş ve çıkış seçilebilirliği BAĞIMSIZDIR (her takvimde aynı; takvim kapatma da bitişi çıkış günü gibi seçer):
 *  - Başlangıç (giriş) : o günün GECESİ boş olmalı → çıkış günü seçilebilir; giriş ve devir günü seçilemez.
 *  - Bitiş (çıkış)     : [başlangıç, bitiş) gecelerinin HİÇBİRİ dolu olmamalı; bitiş gününün kendi gecesi önemsiz →
 *                        sonraki konaklamanın giriş günü ve devir günü çıkış olabilir. En az bir gece (minSpan).
 * Onay bekleyen talepler seçimi engellemez (aynı tarihlere birden çok talep olabilir; onayda çakışanlar reddedilir).
 * Düzenlemede kaydın KENDİ bloğu boş sayılır (sunucu da hariç tutar); diğer bütün bloklar sayılır.
 * Elle yazılan tarihler ve kesin karar sunucuda (teklif ve kaydetme uçları).
 */
interface CalendarView {
  blocks: CalBlock[];
}

const name = (b: CalBlock) =>
  b.kind === "reservation"
    ? `${b.code ?? "Rezervasyon"}${b.status === "pending" ? " (bekleyen)" : ""}`
    : b.kind === "owner"
      ? (b.note ?? "Yönetici blokajı")
      : `${b.sourceName ?? "Harici"} (iCal)`;

/**
 * Seçim kuralları (saf; testlenir). Giriş ve çıkış seçilebilirliği birbirinden bağımsızdır:
 *  - checkInAllowed(d)      : d'nin GECESİ boş (çıkış günü evet; giriş günü, devir günü, dolu gece hayır).
 *  - checkOutAllowed(a, d)  : d > a ve [a, d) gecelerinin hepsi boş; d'nin kendi gecesi önemsiz (sonraki
 *                             konaklamanın giriş günü ve devir günü çıkış olabilir). Sıfır gece yok.
 */
export function occupancyRules(blocks: CalBlock[]) {
  // Onay bekleyen talep takvimi kapatmaz (sunucu 0020): seçimi engellemez, yalnız renkle gösterilir.
  const closing = blocks.filter((b) => !(b.kind === "reservation" && b.status === "pending"));
  const nightOf = (d: string) => closing.filter((b) => b.checkIn <= d && d < b.checkOut);
  const checkInAllowed = (d: string) => nightOf(d).length === 0;
  const checkOutAllowed = (checkIn: string, checkOut: string) => {
    if (checkOut <= checkIn) return false;
    for (let n = checkIn; n < checkOut; n = addDaysIso(n, 1)) if (nightOf(n).length) return false;
    return true;
  };
  return { nightOf, checkInAllowed, checkOutAllowed };
}

/** Tür açıklaması (takvim ekranıyla aynı anlamlar ve sıra). */
const TYPE_LEGEND: [Exclude<NightKind, "free">, string][] = [
  ["confirmed", "Onaylı rezervasyon"],
  ["pending", "Onay bekleyen rezervasyon / talep"],
  ["owner", "Elle kapatma"],
  ["external", "iCal (Airbnb / Booking)"],
];

/** Takvim penceresi: açılış tarihinin 3 ay öncesinden ~20 ay sonrasına (sunucu sınırı 2 yıl). */
const WINDOW_BEFORE = 90;
const WINDOW_AFTER = 600;

export function useOccupancyOverlay({
  villaId,
  around,
  ownReservationId,
  ownBlockId,
}: {
  villaId: string;
  /** Pencerenin merkezi (düzenlemede kayıtlı giriş; yeni kayıtta bugün). Yazarken değişmez. */
  around?: string | undefined;
  /** Düzenlenen rezervasyon (kendi bloğu hariç tutulur). */
  ownReservationId?: string | undefined;
  /** Düzenlenen takvim blokajı (kendi bloğu hariç tutulur). */
  ownBlockId?: string | undefined;
}): CalendarOverlay | undefined {
  const can = useCan();
  const base = around && isIsoDate(around) ? around : todayIso();
  const from = addDaysIso(base, -WINDOW_BEFORE);
  const to = addDaysIso(base, WINDOW_AFTER);
  const allowed = can("availability.view");
  const q = useQuery({
    queryKey: ["calendar", villaId, from, to],
    queryFn: () => get<CalendarView>(`/villas/${villaId}/calendar?from=${from}&to=${to}`),
    enabled: Boolean(villaId) && allowed,
  });
  const data = q.data;
  return useMemo(() => {
    if (!data) return undefined;
    const blocks = data.blocks.filter(
      (b) =>
        !(ownReservationId && b.reservationId === ownReservationId) &&
        !(ownBlockId && b.id === ownBlockId),
    );
    const { checkInAllowed, checkOutAllowed } = occupancyRules(blocks);
    const inWindow = (d: string) => d >= from && d < to;
    type Day =
      | { kind: "free" }
      | { kind: "booked"; night: CalBlock[]; type: NightKind }
      | { kind: "out"; out: CalBlock; tl: NightKind }
      | { kind: "in"; in: CalBlock; br: NightKind }
      | { kind: "turn"; out: CalBlock; in: CalBlock; tl: NightKind; br: NightKind };
    const dayOf = (d: string): Day => {
      const split = daySplit(blocks, d);
      if (split?.out && split.in)
        return { kind: "turn", out: split.out, in: split.in, tl: split.tl, br: split.br };
      if (split?.out) return { kind: "out", out: split.out, tl: split.tl };
      if (split?.in) return { kind: "in", in: split.in, br: split.br };
      // Görünüm tüm kayıtları gösterir (bekleyen dahil); seçim kuralı yalnız kapatanları sayar.
      const night = blocks.filter((b) => b.checkIn <= d && d < b.checkOut);
      return night.length
        ? { kind: "booked", night, type: nightKind(blocks, d) }
        : { kind: "free" };
    };
    /** Renk sınıfları: tür (tokens.css --kd-cal-*) gece veya yarıya taşınır. */
    const tone = (x: Day): string => {
      switch (x.kind) {
        case "booked":
          return ` ock-n-${x.type}`;
        case "out":
          return ` ock-tl-${x.tl}`;
        case "in":
          return ` ock-br-${x.br}`;
        case "turn":
          return ` ock-tl-${x.tl} ock-br-${x.br}`;
        default:
          return "";
      }
    };
    const text = (x: Day): string => {
      switch (x.kind) {
        case "booked":
          return x.type === "pending"
            ? `onay bekleyen talep: ${x.night.map(name).join(", ")}; tarih açık, seçilebilir`
            : `dolu gece: ${x.night.map(name).join(", ")}`;
        case "out":
          return `çıkış günü (${name(x.out)} sabah çıkar), aynı gün giriş yapılabilir`;
        case "in":
          return `giriş günü (${name(x.in)} öğleden sonra girer), giriş yapılamaz; çıkış olarak seçilebilir`;
        case "turn":
          return `devir günü: ${name(x.out)} çıkar, ${name(x.in)} girer; giriş yapılamaz (gecesi dolu), kendi gecesi çıkışa engel değildir`;
        default:
          return "müsait";
      }
    };

    const decorate = (d: string): DayDecor | null => {
      if (!inWindow(d)) return null;
      const x = dayOf(d);
      if (x.kind === "free") return null;
      return { className: `oc-${x.kind}${tone(x)}`, label: text(x) };
    };

    const disabledDay = (d: string, ctx: { phase: "from" | "to"; from: string }) => {
      if (!inWindow(d)) return false;
      // Bitiş adayı: yalnız [başlangıç, d) geceleri sayılır; d'nin kendi gecesi önemsiz.
      if (ctx.phase === "to" && ctx.from && d > ctx.from) return !checkOutAllowed(ctx.from, d);
      return !checkInAllowed(d); // başlangıç adayı (bitiş aşamasında başlangıçtan önceki gün yeni başlangıçtır)
    };

    const describe = (d: string) => (
      <>
        <strong>{longTr(d)}</strong>
        {" · "}
        {inWindow(d)
          ? `${text(dayOf(d)).replace(/^./, (c) => c.toLocaleUpperCase("tr"))}.`
          : "Doluluk bilgisi bu tarih için yüklenmedi (kayıtta sunucu denetler)."}
      </>
    );

    return {
      decorate,
      describe,
      disabledDay,
      idle: (
        <span>
          Dolu geceler giriş için seçilemez; bir sonraki konaklamanın giriş günü çıkış olarak
          seçilebilir.
          {ownReservationId ? " Düzenlenen rezervasyonun kendi tarihleri boş sayılır." : ""}
          {ownBlockId ? " Düzenlenen blokajın kendi tarihleri boş sayılır." : ""}
        </span>
      ),
      legend: (
        <>
          <li>
            <i className="oc-sw oc-sw-free" aria-hidden />
            Müsait
          </li>
          {TYPE_LEGEND.map(([k, label]) => (
            <li key={k} className="oc-type">
              <i className={`oc-sw oc-sw-${k}`} aria-hidden />
              {label}
            </li>
          ))}
          <li>
            <i className="oc-sw oc-sw-sel" aria-hidden />
            Seçim
          </li>
        </>
      ),
    };
  }, [data, ownReservationId, ownBlockId, from, to]);
}
