import { z } from "zod";

export const HealthCheckStatusSchema = z.enum(["ok", "fail"]);

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  version: z.string(),
  /** Bağımlılık kontrolleri (ör. database, redis). Biri "fail" ise status "degraded". */
  checks: z.record(z.string(), HealthCheckStatusSchema),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
