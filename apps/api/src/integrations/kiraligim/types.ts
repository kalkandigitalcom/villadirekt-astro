/** Kiraligim Acente API v1 — kullanılan alanlar. Aralıklar yarı açık [start_date, end_date). */
export type BusyRange = { start_date: string; end_date: string };
export type KiraligimProperty = { id: string; name: string };
export type KiraligimConnectionStatus = "active" | "paused" | "disconnected" | "revoked";
export type KiraligimConnection = {
  id: string;
  property_id: string;
  external_property_id: string;
  status: KiraligimConnectionStatus;
};
export type KiraligimSnapshot = {
  connection_id: string;
  from: string;
  to: string;
  busy_dates: BusyRange[];
};
export type KiraligimAccountChange = {
  change_id: string;
  connection_id: string;
  property_id: string;
  external_property_id: string;
  start_date: string;
  end_date: string;
  busy_dates: BusyRange[];
};
export type KiraligimAccountChanges = {
  changes: KiraligimAccountChange[];
  next_cursor: string;
  has_more: boolean;
};
export type KiraligimWebhook = { url: string; secret?: string };
