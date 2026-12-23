import type { Context } from "hono";
import type { z } from "zod";
import { AppError } from "./errors.ts";
import { turkishIssue } from "./messages.ts";

function toIssues(error: z.ZodError) {
  return error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

/** Türkçe mesaj yalnız panel uçlarında (public site kendi dilinde mesaj gösterir). */
const parseOptions = (c: Context) =>
  c.req.path.includes("/admin/") ? { error: turkishIssue } : undefined;

/** JSON gövdeyi şemaya göre doğrular; geçersizse alan bazlı VALIDATION_FAILED. */
export async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new AppError("VALIDATION_FAILED", "İstek gövdesi geçerli JSON değil.");
  }
  const result = schema.safeParse(raw, parseOptions(c));
  if (!result.success)
    throw new AppError("VALIDATION_FAILED", "Geçersiz istek.", toIssues(result.error));
  return result.data;
}

export function parseQuery<S extends z.ZodType>(c: Context, schema: S): z.infer<S> {
  const result = schema.safeParse(c.req.query(), parseOptions(c));
  if (!result.success)
    throw new AppError("VALIDATION_FAILED", "Geçersiz sorgu.", toIssues(result.error));
  return result.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Yol parametresi uuid değilse 404 (veritabanına geçersiz değer gitmez). */
export function uuidParam(c: Context, name: string): string {
  const value = c.req.param(name);
  if (!value || !UUID.test(value)) throw new AppError("NOT_FOUND", "Kaynak bulunamadı.");
  return value.toLowerCase();
}
