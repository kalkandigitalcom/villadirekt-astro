import type { FinanceKpis } from "../finance/kpis.ts";

/* Panel ekranının kullandığı MEVCUT API yanıtları (yeni uç nokta yok). */

/** GET /reports/dashboard — her bölüm yalnız ilgili izin varsa dolu, yoksa null. */
export interface Dashboard {
  today: string;
  reservations: {
    pending: number;
    arrivalsToday: number;
    departuresToday: number;
    arrivalsNext7Days: number;
    recent: {
      id: string;
      code: string;
      status: string;
      guestName: string;
      checkIn: string;
      checkOut: string;
      totalMinor: number;
      source: string;
    }[];
  } | null;
  /** Son 30 gün (oluşturulma tarihine göre) finans göstergeleri. */
  finance: FinanceKpis | null;
  system: {
    mailFailedPermanently: number;
    mailQueued: number;
    jobsFailing: number;
    lastJobRunAt: string | null;
  } | null;
  compliance: { licensesNeedingReview: number } | null;
  inquiries: { pendingOffers: number; unreadMessages: number } | null;
  villas: { published: number; draft: number } | null;
}

/** GET /reservations (reservations.view) — yaklaşan giriş/çıkış ve doluluk için gereken alanlar. */
export interface StayRow {
  id: string;
  code: string;
  villaId: string;
  status: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestName: string;
  guests: number | null;
}

/** GET /audit-events (audit.view). */
export interface AuditEvent {
  id: string;
  createdAt: string;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityTitle: string | null;
}
