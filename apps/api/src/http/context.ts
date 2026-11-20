import type { Database } from "@villa/db";
import type { EffectiveAuthorization } from "@villa/domain";
import type { Redis } from "ioredis";
import type { DataCipher } from "../security/crypto.ts";
import type { IntegrationConfig } from "../integrations/config.ts";
import type { HttpClient } from "../integrations/http.ts";
import type { MailTransport } from "../mail/transport.ts";
import type { ObjectStorage } from "../storage/storage.ts";

/** Admin uçlarının ihtiyaç duyduğu servisler. Giriş noktası (server.ts) kurar; testler gerçek PG/Redis verir. */
export interface AdminServices {
  db: Database;
  redis: Redis;
  cipher: DataCipher;
  storage: ObjectStorage;
  adminOrigin: string;
  trustProxy: boolean;
  totpIssuer: string;
  /** Test edilebilir saat. */
  now: () => Date;
  /** Dış istekler (SSRF korumalı). */
  http: HttpClient;
  mailer: MailTransport;
  integrations: IntegrationConfig;
}

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  sessionId: string;
  familyId: string;
  rememberMe: boolean;
  authzVersion: number;
  authz: EffectiveAuthorization;
}

export interface AppVariables {
  requestId: string;
  services: AdminServices;
  ip: string | null;
  auth: AuthContext;
}

export type AppEnv = { Variables: AppVariables };
