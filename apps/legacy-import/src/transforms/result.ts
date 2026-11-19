/**
 * Dönüşüm sonucu. Dönüştürülemeyen değer SESSİZCE atlanmaz veya uydurulmaz:
 * `issue` olarak döner ve aktarım raporuna yazılır (çalışma prensibi 10).
 *
 *   error   → kayıt bu haliyle aktarılamaz; aktarım başarısız sayılır (insan kararı gerekir)
 *   warning → kayıt aktarılır ama değer değişti (ör. kuruş yuvarlaması); raporda görünür
 */
export type IssueSeverity = "error" | "warning";

export interface Issue {
  readonly severity: IssueSeverity;
  readonly code: string;
  readonly message: string;
  readonly value?: unknown;
}

export type Transformed<T> =
  | { readonly ok: true; readonly value: T; readonly warnings: readonly Issue[] }
  | { readonly ok: false; readonly error: Issue };

export const ok = <T>(value: T, warnings: readonly Issue[] = []): Transformed<T> => ({
  ok: true,
  value,
  warnings,
});

export const fail = (code: string, message: string, value?: unknown): Transformed<never> => ({
  ok: false,
  error: { severity: "error", code, message, value },
});

export const warning = (code: string, message: string, value?: unknown): Issue => ({
  severity: "warning",
  code,
  message,
  value,
});
