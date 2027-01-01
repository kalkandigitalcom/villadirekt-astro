/**
 * @villa/contracts — API ile istemciler (admin, public web) arasındaki sözleşme.
 *
 * Her uç noktanın istek ve yanıt şeması burada Zod ile tanımlanır. API girdiyi
 * bu şemalarla doğrular; istemciler aynı şemalardan türetilen tipleri kullanır.
 * Böylece sözleşme tek yerde yaşar ve iki taraf birbirinden habersiz kayamaz.
 */
export * from "./errors.ts";
export * from "./health.ts";
export * from "./auth.ts";
export * from "./users.ts";
export * from "./catalog.ts";
export * from "./reservations.ts";
export * from "./inquiries.ts";
export * from "./settings.ts";
export * from "./tracking.ts";
export * from "./content.ts";
export * from "./reviews.ts";
export * from "./search.ts";
export * from "./feature-icons.ts";
export * from "./whatsapp.ts";
