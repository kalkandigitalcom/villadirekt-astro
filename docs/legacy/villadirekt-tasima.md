# villadirekt.com → yeni sistem veri taşıma

Araç: `packages/db/scripts/import-villadirekt.ts` (`pnpm --filter @villa/db import:villadirekt`).

```
LEGACY_DATABASE_URL=<eski veritabanı> DATABASE_URL=<yeni, boş veritabanı> pnpm --filter @villa/db import:villadirekt            # deneme
LEGACY_DATABASE_URL=… DATABASE_URL=… pnpm --filter @villa/db import:villadirekt -- --apply                                        # kalıcı
```

## Güvenlik kuralları

- Eski veritabanı oturumu **salt-okunur** açılır (`default_transaction_read_only = on`); doğrulanamazsa araç durur.
- Hedef, migration'ları uygulanmış **boş** bir veritabanı olmalı; içerik varsa araç hiçbir şey yazmadan durur.
- Tek transaction. Varsayılan **deneme** modunda her şey sonda geri alınır; yalnız `--apply` kalıcı yazar.
- Kimlikler korunur (villa, bölge, tip, sayfa, menü, fiyat, yorum…).
- Dönüştürülemeyen değer atlanır ve raporda gerekçesiyle yazılır.

## Dil modeli

Eski sistemde kaynak dil **Almanca**dır (migration 099): ana kolonlar DE değeridir, tr/en `*_translations` satırlarında.
Dil geçişinde eksik TR satırları ana kolonun kopyasıyla doldurulmuştu; bunlar gerçek çeviri sayılmaz.

| Dil | Kaynak                                         |
| --- | ---------------------------------------------- |
| de  | `de` çeviri satırı, yoksa ana kolon            |
| tr  | çeviri satırı varsa ve DE değerinden farklıysa |
| en  | aynı kural                                     |

Katalogda (tip, özellik, kural, fiyata dahil, menü, ödeme yöntemi) ad zorunlu olduğundan eksik dil DE değeriyle doldurulur
(eski site de öyle gösteriyordu). Bölge adları tek dildir (yer adı); üç dile aynı yazılır.

## Eşleme

| Eski                                                            | Yeni                                                          | Not                                                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `villa_locations`                                               | `regions` (+ çeviriler)                                       | "Kalkan / Çavdır" → Kalkan'ın alt bölgesi "Çavdır" (grup adı = üst bölge)                        |
| `villa_types` (+ çeviriler)                                     | `villa_types` (+ çeviriler)                                   | dil slug'ı yoksa ana slug                                                                        |
| `villa_features`, `rule_items`, `price_include_items`           | `features`, `house_rules`, `price_inclusions`                 |                                                                                                  |
| `villa_distances` (serbest başlık)                              | `distance_places` katalog + `villa_distances` (sayı+birim)    |                                                                                                  |
| `villa`                                                         | `villas`, `villa_translations`, `villa_pools`, `villa_videos` | tutarlar ×100 (kuruş); oranlar ×100 (baz puan); `cleaning_limit` → `cleaning_waived_from_nights` |
| bedroom/bathroom layout                                         | yeni kart biçimi                                              | oda başına 1 kart; çift+tek yataklı oda → `double_single`                                        |
| `villa_*_relations`                                             | `villa_*_links`                                               | yinelenen bağlantılar tekilleşir                                                                 |
| `villa_prices` (bitiş günü dahil)                               | `villa_prices` `[başlangıç, bitiş+1)`                         | hafta sonu fiyatı yeni sistemde yok (veride kullanılmıyor)                                       |
| `villa_discounts`                                               | `villa_discounts`                                             |                                                                                                  |
| `manual_reservations` (yarı açık)                               | `villa_blocks` kind `owner`                                   |                                                                                                  |
| `reservations`                                                  | —                                                             | eski sistemde 0 kayıt; kayıt varsa araç durur                                                    |
| `villa_reviews`                                                 | `villa_reviews`                                               |                                                                                                  |
| `pages`, `faqs`, `menu`                                         | `pages`, `faqs`, `menu_items` (+ çeviriler)                   | menü: category → villa_type, region → region, "/blog" → blog; diğer bağlantılar aynen            |
| `homepage_collections`, `discount_collections`                  | aynı adlar                                                    | özel kapak görseli görsel adımında                                                               |
| `payment_methods`, `payment_accounts`, `western_union_accounts` | `payment_methods`, `bank_accounts`, `western_union_accounts`  | "Western Union" türü düzeltilir; şube/SWIFT → not alanı                                          |
| `exchange_rates`                                                | `exchange_rates` (kaynak TCMB)                                | ilk TCMB işi günceller                                                                           |
| `contact_messages`                                              | `contact_messages`                                            |                                                                                                  |
| `shared_favorite_lists`, `shared_villa_lists`                   | aynı adlar, token SHA-256                                     | yalnız mevcut villa içeren listeler                                                              |
| `settings`, `settings_translations`                             | `site_settings`, `site_settings_translations`                 | varsayılan dil `de`; yasal sayfalar slug ile bağlanır                                            |
| `site_popup` (+ çeviriler)                                      | `site_popup` (+ çeviriler)                                    |                                                                                                  |

## Taşınmayanlar

- Yönetici hesapları, oturumlar, kurtarma kodları — 2FA zorunlu ve şifre biçimi farklı; yöneticiler yeniden davet edilir.
- Denetim/mail kayıtları, KTB lisans kontrol geçmişi, kısa boşluk önbelleği, dil geçişi yedeği.
- Eski Supabase şemaları (`auth`, `storage`, `realtime`) — kullanılmıyor.
- Sosyal medya bağlantıları, özel head/analytics betikleri, doğrulama kodları — yeni sistemde karşılığı yok (raporda listelenir).
- **Görseller** — dosyalar `assets.villadirekt.com` deposunda; ayrı görsel taşıma adımı.

## Deneme sonucu (döküm 2026-12-23 16:43)

811 villa, 67 bölge (7 kök + 60 alt), 15 tip, 21 özellik, 7 kural, 6 fiyata dahil, 24 fiyat dönemi, 7 elle kapatma, 5 sayfa,
2 SSS, 22 menü, 2 yorum, 3 ödeme yöntemi, 1 banka hesabı, 3 kur, 3 mesaj, popup ve site ayarları. Tip başına villa sayıları
eski sistemdeki tekil sayılarla aynı ("Deniz manzaralı" eski sitede yinelenen bağlantı yüzünden 324 görünüyordu; gerçek 249).

## Eski adreslerin yönlendirmesi

- Bölüm adları: `apps/web/src/lib/legacy.ts` (tablo eski deponun `lib/i18n/routes.ts` dosyasından), `middleware.ts` 301 verir.
- Dile göre değişen slug veya çevirisi olmayan kayıt: API `/redirects` — başka dildeki slug → doğru dil (301); bu dilde
  çeviri yoksa varsayılan dil (302).
- 2026-12-24 denemesi: eski sitemap'teki 2686 adresin (villa, bölge, tip, sayfa, statik, menü; de/en/tr) hepsi 200'e ulaştı.
