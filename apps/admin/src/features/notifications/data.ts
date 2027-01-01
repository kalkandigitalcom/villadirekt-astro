import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { get } from "../../lib/api.ts";

export interface NotificationItem {
  id: string;
  kind: "reservation" | "waiting" | "offer" | "message" | "review" | "ical";
  at: string;
  name: string | null;
  villa: string | null;
  checkIn: string | null;
  checkOut: string | null;
  refId: string;
}
export interface Notifications {
  asOf: string;
  seenAt: string;
  unseen: number;
  counts: Record<
    "reservations" | "offers" | "messages" | "reviews" | "ical" | "whatsapp",
    number | null
  >;
  items: NotificationItem[];
}

export const NOTIFICATIONS_KEY = ["notifications"] as const;
const POLL_MS = 30_000;
/** Bu kadar süre panele dokunulmazsa yoklama durur: açık unutulan sekme oturumu sonsuza dek uzatmasın. */
export const REST_MS = 2 * 3_600_000;

let lastUse = Date.now();
/**
 * Başka programa geçilse de (WhatsApp öndeyken) yenilenen, panele dönülünce hemen tazelenen liste. Panel iki saat
 * kullanılmazsa durur.
 */
export const live = (ms: number) => ({
  refetchInterval: () => (Date.now() - lastUse > REST_MS ? (false as const) : ms),
  refetchIntervalInBackground: true,
  refetchOnWindowFocus: "always" as const,
});

/** Yarım dakikada bir yoklar (sekme arkadayken de). Eski API'de uç yoksa sessizce boş kalır. */
export function useNotifications(enabled: boolean) {
  const qc = useQueryClient();
  const active = useRef(Date.now());
  useEffect(() => {
    if (!enabled) return;
    const onUse = () => {
      const rested = Date.now() - active.current > REST_MS;
      active.current = lastUse = Date.now();
      if (rested) void qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    for (const e of events) window.addEventListener(e, onUse, { passive: true, capture: true });
    return () => {
      for (const e of events) window.removeEventListener(e, onUse, { capture: true });
    };
  }, [enabled, qc]);
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => get<Notifications>("/notifications"),
    enabled,
    retry: false,
    placeholderData: keepPreviousData,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    refetchInterval: () => (Date.now() - active.current > REST_MS ? false : POLL_MS),
  });
}

/** Menü öğesi → bekleyen iş sayısı ve ekran okuyucu metni. */
export const MENU_COUNTS: Record<string, { key: keyof Notifications["counts"]; label: string }> = {
  "/rezervasyonlar": { key: "reservations", label: "bekleyen" },
  "/teklif-talepleri": { key: "offers", label: "yanıt bekleyen" },
  "/mesajlar": { key: "messages", label: "okunmamış" },
  "/yorumlar": { key: "reviews", label: "onay bekleyen" },
  "/whatsapp-kapatmalari": { key: "whatsapp", label: "onay bekleyen" },
  "/ical-kayitlari": { key: "ical", label: "çalışmayan takvim" },
};

const day = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });
const stay = (i: NotificationItem) =>
  i.checkIn && i.checkOut
    ? `${day.format(new Date(`${i.checkIn}T00:00:00Z`))} – ${day.format(new Date(`${i.checkOut}T00:00:00Z`))}`
    : "";

/** Başlık, alt satır, gidilecek sayfa ve simge (menü simgesi adı). */
export function describe(i: NotificationItem): {
  title: string;
  detail: string;
  to: string;
  icon: string;
} {
  const who = i.name ?? "Misafir";
  const place = [i.villa, stay(i)].filter(Boolean).join(", ");
  switch (i.kind) {
    case "reservation":
      return {
        title: `${who} rezervasyon talebi gönderdi`,
        detail: place,
        to: `/rezervasyonlar/${i.refId}`,
        icon: "/rezervasyonlar",
      };
    case "waiting":
      return {
        title: `${who} bir gündür yanıt bekliyor`,
        detail: place,
        to: `/rezervasyonlar/${i.refId}`,
        icon: "clock",
      };
    case "offer":
      return {
        title: `${who} teklif istedi`,
        detail: place || "Tarih belirtmedi",
        to: `/teklif-talepleri/${i.refId}`,
        icon: "/teklif-talepleri",
      };
    case "message":
      return {
        title: `${who} mesaj gönderdi`,
        detail: "İletişim formundan",
        to: `/mesajlar/${i.refId}`,
        icon: "/mesajlar",
      };
    case "review":
      return {
        title: `${who} yorum yazdı`,
        detail: [i.villa, "onayınızı bekliyor"].filter(Boolean).join(", "),
        to: "/yorumlar",
        icon: "/yorumlar",
      };
    case "ical":
      return {
        title: `${i.villa ?? "Villa"} takvimi güncellenemiyor`,
        detail: `${i.name ?? "iCal"} bağlantısı 6 saatten uzun süredir çalışmıyor`,
        to: "/ical-kayitlari",
        icon: "/ical-kayitlari",
      };
  }
}

/* ── Ses ── */
const SOUND_KEY = "villa-admin-notify-sound";
export function soundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}
export function setSound(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    /* depolama yok: yalnız bu oturumda */
  }
}
let audio: AudioContext | null = null;
/** İki notalık kısa çan. Tarayıcı, sayfaya hiç dokunulmadıysa sesi engelleyebilir; o zaman sessiz kalır. */
export function chime() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    void ctx.resume().then(() => {
      for (const [i, hz] of [880, 1318.5].entries()) {
        const at = ctx.currentTime + i * 0.14;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = hz;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.16, at + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + 0.75);
      }
    });
  } catch {
    /* ses desteklenmiyor */
  }
}
