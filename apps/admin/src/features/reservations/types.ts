export interface LedgerEntry {
  id: string;
  kind: "payment" | "refund" | "deposit_received" | "deposit_returned" | "deposit_withheld";
  amountTryMinor: number;
  originalAmountMinor: number | null;
  originalCurrency: string | null;
  method: string | null;
  receivedOn: string;
  reference: string | null;
  note: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface Reservation {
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
  guestNames: string[] | null;
  note: string | null;
  piiMasked: boolean;
  locale: string | null;
  paymentMethodId: string | null;
  paymentPreference: "prepayment" | "full_payment";
  quoteCurrency: string;
  exchangeRate: string | null;
  accommodationTryMinor: number;
  discountAmountTryMinor: number | null;
  cleaningTryMinor: number;
  poolHeatingRequested: boolean;
  poolHeatingTryMinor: number;
  totalTryMinor: number;
  prepaymentTryMinor: number;
  remainingTryMinor: number;
  paidTryMinor: number;
  depositTryMinor: number | null;
  depositReceivedTryMinor: number;
  depositReturnedTryMinor: number;
  depositWithheldTryMinor: number;
  commissionTryMinor: number | null;
  customPrice: boolean;
  customPriceNote: string | null;
  paymentLinkUrl: string | null;
  paymentLinkStatus: "pending" | "sent" | "paid" | "expired" | null;
  expiresAt: string | null;
  createdAt: string;
  payment: { state: "unpaid" | "partial" | "paid" | "overpaid"; balanceMinor: number };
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
  ledger: LedgerEntry[];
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
  translations: { locale: string; name: string }[];
}
