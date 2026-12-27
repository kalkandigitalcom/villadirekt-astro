export interface Reservation {
  /** Yalnız liste ucunda: villanın kapak görseli (küçük boyut); kapak yoksa null. */
  villaCoverUrl?: string | null;
  /** Yalnız liste ucunda: kart görünümü için geniş kapak ve (fotoğrafsız çizim için) yatak odası sayısı. */
  villaPhotoUrl?: string | null;
  villaBedrooms?: number | null;
  id: string;
  code: string;
  villaId: string;
  status: "pending" | "confirmed" | "rejected" | "cancelled";
  source: "public" | "admin";
  revision: number;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestName: string;
  phone: string;
  phone2: string | null;
  email: string | null;
  identityNumber: string | null;
  country: string | null;
  city: string | null;
  address: string | null;
  guests: number | null;
  /** Toplam kişi (`guests`) içindeki çocuk sayısı. */
  children: number;
  guestNames: string[] | null;
  note: string | null;
  /** "Bizim not": yalnız yönetim panelinde. */
  internalNote: string | null;
  piiMasked: boolean;
  locale: string | null;
  paymentMethodId: string | null;
  paymentPreference: "prepayment" | "full_payment";
  quoteCurrency: string;
  exchangeRate: string | null;
  /** Rezervasyon anındaki döviz tutarları (villanın / temizliğin para biriminde; TRY'de null). */
  accommodationOriginalMinor?: number | null;
  cleaningOriginalMinor?: number | null;
  cleaningCurrency?: string | null;
  poolHeatingOriginalMinor?: number | null;
  poolHeatingCurrency?: string | null;
  depositOriginalMinor?: number | null;
  depositCurrency?: string | null;
  accommodationTryMinor: number;
  discountAmountTryMinor: number | null;
  cleaningTryMinor: number;
  poolHeatingRequested: boolean;
  poolHeatingTryMinor: number;
  totalTryMinor: number;
  prepaymentTryMinor: number;
  remainingTryMinor: number;
  /** Toplam alınan = yapılmış ön ödeme + yapılmış kapıda ödeme (sunucu hesaplar). */
  paidTryMinor: number;
  /** Yapılmış ön ödeme / yapılmış kapıda ödeme; toplam alınan = ikisinin toplamı (0013). */
  prepaymentPaidTryMinor: number;
  onArrivalPaidTryMinor: number;
  /** Rezervasyona özel indirim (0014): kayıtlı toplam/ön ödeme/kapıda ödeme bunlar düşülmüş tutarlardır. */
  ownerDiscountTryMinor: number;
  companyDiscountTryMinor: number;
  depositTryMinor: number | null;
  commissionTryMinor: number | null;
  paymentLinkUrl: string | null;
  paymentLinkStatus: "pending" | "sent" | "paid" | "expired" | null;
  createdAt: string;
  payment: { state: "unpaid" | "partial" | "paid"; balanceMinor: number };
  /** Yalnız detay yanıtında: güncel oranla otomatik ön ödeme ve oran (baz puan). */
  autoPrepaymentTryMinor?: number;
  prepaymentRateBp?: number;
}

export interface ReservationDetail extends Reservation {
  villa: { id: string; realTitle: string | null } | null;
  statusHistory: {
    id: string;
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    changedAt: string;
    changedByUserId: string | null;
  }[];
}

export interface VillaOption {
  id: string;
  realTitle: string | null;
  title: string | null;
  isActive: boolean;
  deletedAt: string | null;
  maxGuests: number | null;
}

export interface PaymentMethodOption {
  id: string;
  type: string;
  isActive: boolean;
  /** Yalnız PayPal: ödemenin gönderileceği adres. */
  paypalEmail?: string | null;
  translations: { locale: string; name: string }[];
}
