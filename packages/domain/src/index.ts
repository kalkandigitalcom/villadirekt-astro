/**
 * @villa/domain — saf iş kuralları.
 *
 * Bu paket framework, veritabanı, ağ veya saat dilimi bilmez. Girdi alır,
 * sonuç döner; yan etkisi yoktur. Bu sayede her kural milisaniyeler içinde,
 * altyapı kurmadan test edilir ve API, admin ve public web aynı kuralı paylaşır.
 *
 * Faz 1'de eklenecek modüller (bkz. docs/domain-kurallari.md):
 *   calendar/      CalendarDate, gece aralıkları [giriş, çıkış)
 *   money/         Money (kuruş cinsinden tam sayı), kur dönüşümü
 *   pricing/       gecelik fiyat, indirim, temizlik, havuz ısıtma, ön ödeme
 *   availability/  doluluk birleştirme, çakışma, fiyat kapsaması
 *   stay-rules/    minimum konaklama, orphan-gap, kısa boşluklar
 *   reservation/   durum makinesi, onay kuralı, snapshot'lar
 */
export {};
