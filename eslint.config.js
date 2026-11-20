// @ts-check
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Paket sınırları burada ZORLANIR (bkz. docs/adr/0002-paket-sinirlari.md).
 * Bir sınır ihlali lint hatasıdır; CI'da build'i kırar.
 *
 *   domain    → hiçbir şeye bağımlı değil (saf iş kuralları)
 *   contracts → yalnız zod + domain
 *   db        → yalnız drizzle/postgres + domain
 *   api       → hepsi
 *   web/admin → contracts + domain (veritabanına ve API iç koduna ERİŞEMEZ)
 */
const restrict = (/** @type {string[]} */ patterns, /** @type {string} */ message) => ({
  "no-restricted-imports": ["error", { patterns: [{ group: patterns, message }] }],
});

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.astro/**",
      "**/coverage/**",
      "**/routeTree.gen.ts",
      "packages/db/migrations/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      eqeqeq: ["error", "always"],
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    files: ["packages/domain/src/**"],
    rules: restrict(
      [
        "@villa/*",
        "zod",
        "drizzle-orm",
        "drizzle-orm/*",
        "postgres",
        "hono",
        "hono/*",
        "react",
        "node:*",
      ],
      "domain paketi saf kalmalı: framework, veritabanı veya Node API'si içe aktaramaz.",
    ),
  },
  {
    files: ["packages/contracts/src/**"],
    rules: restrict(
      [
        "@villa/db",
        "@villa/api",
        "drizzle-orm",
        "drizzle-orm/*",
        "postgres",
        "hono",
        "hono/*",
        "react",
      ],
      "contracts yalnız zod ve @villa/domain kullanabilir.",
    ),
  },
  {
    files: ["packages/db/src/**"],
    rules: restrict(
      ["@villa/contracts", "@villa/api", "hono", "hono/*", "react"],
      "db paketi HTTP veya UI katmanını bilemez.",
    ),
  },
  {
    files: ["apps/web/src/**", "apps/admin/src/**"],
    languageOptions: { globals: { ...globals.browser } },
    rules: restrict(
      ["@villa/db", "@villa/api", "drizzle-orm", "drizzle-orm/*", "postgres"],
      "Arayüz uygulamaları veritabanına doğrudan erişemez; yalnız API üzerinden konuşur.",
    ),
  },
  {
    // Testlerde sorgu sonrası satırın var olduğunu varsaymak kabul edilir; beklenti yanlışsa test zaten kırılır.
    files: ["**/test/**"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
  {
    files: ["apps/api/src/server.ts", "apps/api/src/jobs.ts", "apps/api/build.mjs", "tools/**"],
    rules: { "no-console": "off" },
  },
);
