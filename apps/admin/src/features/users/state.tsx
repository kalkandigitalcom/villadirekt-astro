import type { UserSummary } from "@villa/contracts";
import { waited } from "../../lib/format.ts";
import { initials } from "../inquiries.tsx";

export type UserState = "off" | "invited" | "weak" | "ok";
export const stateOf = (u: UserSummary): UserState =>
  !u.isActive ? "off" : u.invitationPending ? "invited" : u.totpEnabled ? "ok" : "weak";
export const STATE: Record<UserState, string> = {
  off: "Kapalı",
  invited: "Davet bekliyor",
  weak: "Giriş koruması eksik",
  ok: "Aktif",
};
export const lastLogin = (u: UserSummary) =>
  u.lastLoginAt ? `Son giriş ${waited(u.lastLoginAt)} önce` : "Henüz giriş yapmadı";

export function UserAvatar({ u, large }: { u: UserSummary; large?: boolean }) {
  return (
    <span className={`us-avatar is-${stateOf(u)} ${large ? "is-large" : ""}`} aria-hidden>
      {initials(u.fullName)}
    </span>
  );
}
