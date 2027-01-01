import { z } from "zod";

/**
 * ADMIN KİMLİK DOĞRULAMA SÖZLEŞMESİ
 *
 * Giriş iki adımlıdır ve 2FA zorunludur:
 *   1) POST /admin/v1/auth/login           → şifre doğru ise kısa ömürlü "doğrulama" çerezi + `next`
 *   2a) next = "totp"       → POST /auth/totp/verify (kod veya kurtarma kodu) → oturum
 *   2b) next = "totp_setup" → POST /auth/totp/setup → POST /auth/totp/enable → oturum + kurtarma kodları
 * Oturum token'ı yalnız HttpOnly çerezdedir; JavaScript'e hiç verilmez.
 */
const email = z.email().max(254).trim().toLowerCase();
const password = z.string().min(1).max(1024);

export const LoginRequestSchema = z.object({
  email,
  password,
  rememberMe: z.boolean().default(false),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResponseSchema = z.object({ next: z.enum(["totp", "totp_setup"]) });
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const TotpVerifyRequestSchema = z.union([
  z.object({ code: z.string().regex(/^\d{6}$/, "6 haneli kod girin") }),
  z.object({ recoveryCode: z.string().min(10).max(16) }),
]);
export type TotpVerifyRequest = z.infer<typeof TotpVerifyRequestSchema>;

export const TotpSetupResponseSchema = z.object({
  /** Uygulamaya elle girilecek anahtar (base32). */
  secret: z.string(),
  /** QR kod içeriği. */
  otpauthUri: z.string(),
});
export type TotpSetupResponse = z.infer<typeof TotpSetupResponseSchema>;

export const TotpEnableRequestSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

export const MeSchema = z.object({
  user: z.object({ id: z.uuid(), email: z.string(), fullName: z.string() }),
  isSuperAdmin: z.boolean(),
  /** Etkin izinler; arayüz menü ve butonları buna göre gösterir (güvenlik API'dedir). */
  permissions: z.array(z.string()),
  authzVersion: z.number().int(),
  /** Public sitenin adresi (üst çubuktaki "Siteyi görüntüle"); ayarlı değilse null. Yalnız GET /me'de. */
  siteUrl: z.string().nullable().optional(),
  /** Paneldeki konum haritasının uydu katmanı anahtarı (ArcGIS); yoksa uydu görünümü kapalı. */
  mapSatelliteKey: z.string().nullable().optional(),
  /** Fotoğraftan fiyat okuma açık mı (sunucuda anahtar tanımlı). */
  photoReader: z.boolean().optional(),
  /** Drive'dan fotoğraf aktarma; `ready` sunucuda Google anahtarı tanımlı. */
  driveImport: z
    .object({
      allowed: z.boolean(),
      enabled: z.boolean(),
      ready: z.boolean(),
      whatsapp: z.string().nullable(),
    })
    .optional(),
  /** Mesajdan / fotoğraftan fiyat: `allowed` bu kullanıcı kullanabilir, `enabled` herkese açık. */
  priceImport: z
    .object({ allowed: z.boolean(), enabled: z.boolean(), whatsapp: z.string().nullable() })
    .optional(),
  /** WhatsApp gruplarından takvim kapatma sayfası. */
  whatsappCalendar: z
    .object({ allowed: z.boolean(), enabled: z.boolean(), whatsapp: z.string().nullable() })
    .optional(),
});
export type Me = z.infer<typeof MeSchema>;

export const TotpEnableResponseSchema = z.object({
  me: MeSchema,
  /** Yalnız bu yanıtta bir kez gösterilir; saklanmaz. */
  recoveryCodes: z.array(z.string()),
});

export const SessionVerifiedResponseSchema = z.object({
  me: MeSchema,
  /** Kurtarma koduyla girildiyse kalan kod sayısı (azaldığında uyarı için). */
  remainingRecoveryCodes: z.number().int().optional(),
});

export const PasswordChangeRequestSchema = z.object({
  currentPassword: password,
  newPassword: password,
});

export const PasswordResetRequestSchema = z.object({ email });
export const TokenPasswordRequestSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: password,
});

export const RecoveryCodesRegenerateRequestSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
export const RecoveryCodesResponseSchema = z.object({ recoveryCodes: z.array(z.string()) });

export const SessionInfoSchema = z.object({
  id: z.uuid(),
  current: z.boolean(),
  createdAt: z.string(),
  lastUsedAt: z.string(),
  expiresAt: z.string(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
});
export type SessionInfo = z.infer<typeof SessionInfoSchema>;

export const ProfileUpdateRequestSchema = z.object({ fullName: z.string().trim().min(1).max(120) });
