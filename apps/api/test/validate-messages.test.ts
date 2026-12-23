import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError } from "../src/http/errors.ts";
import { parseBody } from "../src/http/validate.ts";

const schema = z.strictObject({
  title: z.string().min(1).max(5),
  mail: z.email(),
  count: z.number().int().min(1).max(9),
  kind: z.enum(["a", "b"]),
  custom: z.string().max(1, "Özel mesaj"),
});
const app = new Hono();
for (const path of ["/api/admin/v1/x", "/api/v1/x"])
  app.post(path, async (c) => c.json(await parseBody(c, schema)));
app.onError((err, c) => c.json(err instanceof AppError ? err.issues : [], 400));

const send = async (path: string, body: unknown) => {
  const res = await app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const issues = (await res.json()) as { path: string; message: string }[];
  return Object.fromEntries(issues.map((i) => [i.path, i.message]));
};

describe("doğrulama mesajları", () => {
  it("panel uçlarında Türkçe; şemadaki özel mesaj korunur", async () => {
    expect(
      await send("/api/admin/v1/x", {
        title: "uzun metin",
        mail: "yok",
        count: 12,
        kind: "c",
        custom: "xx",
      }),
    ).toEqual({
      title: "En fazla 5 karakter olabilir (şu an 10)",
      mail: "Geçerli bir e-posta adresi girin",
      count: "En fazla 9 olabilir",
      kind: "Geçersiz seçim",
      custom: "Özel mesaj",
    });
  });
  it("eksik ve boş alan", async () => {
    expect(await send("/api/admin/v1/x", { title: "", count: 1.5, custom: "" })).toEqual({
      title: "Boş bırakılamaz",
      mail: "Bu alan zorunlu",
      count: "Tam sayı girin",
      kind: "Seçim yapın",
    });
  });
  it("public uçlarda mesaj değişmez", async () => {
    const r = await send("/api/v1/x", {
      title: "uzun metin",
      mail: "a@b.co",
      count: 1,
      kind: "a",
      custom: "",
    });
    expect(r["title"]).not.toContain("karakter olabilir");
  });
});
