# Mevcut Sistem Analizi (tatilin-yeri-next)

> Referans proje: `~/tatilin-yeri-next` (paket adı `villa-kiralama`), son commit `7dd4f4f`.
> İnceleme salt-okunur yapıldı; referans projede hiçbir dosya değiştirilmedi.
> Tarih: 2026-11-20

## 1. Genel görünüm

| Ölçü                                | Değer                                                          |
| ----------------------------------- | -------------------------------------------------------------- |
| Çatı                                | Next.js 16.3 (App Router), React 19.2, Node ≥ 22               |
| Veritabanı                          | Native PostgreSQL (Hetzner), `pg` sürücüsü + özel sorgu kurucu |
| Depolama                            | Cloudflare R2 (S3 API, presigned upload)                       |
| Rate limit                          | Upstash Redis (env yoksa **limit uygulanmıyor**)               |
| Deploy                              | Hetzner VPS + Coolify (`next start`)                           |
| Kaynak dosyalar                     | `app/` 710, `lib/` 292, `db/` 102                              |
| `lib/` satır sayısı                 | ~47.000                                                        |
| `app/services/` satır sayısı        | ~17.000                                                        |
| API route dosyası                   | 91                                                             |
| `"use server"` içeren dosya         | 60                                                             |
| Admin bölümü (izinli sayfa grubu)   | 31                                                             |
| Test dosyası                        | 315 `*.test.ts(x)` (+ fixture/veri = ~335)                     |
| Dil                                 | tr (varsayılan), en, de                                        |
| Villa sayısı (kod yorumlarına göre) | ~1.600                                                         |

## 2. Modüller

### 2.1 Katalog (villa ve sınıflandırmalar)

- **Villa**: temel bilgiler, gerçek başlık / arama başlığı, slug, sıralama, aktif/pasif, soft delete,
  özel erişim token'ı (gizli villa sayfası), konaklama düzeni (yatak odası/banyo yerleşimi),
  havuz bilgileri (ana/kapalı/çocuk havuzu, korunaklı, ısıtma + ısıtma ayları), hasar depozitosu
  (para birimiyle), temizlik ücreti ve limiti, komisyon oranı, minimum konaklama, YouTube videoları,
  KTB turizm belge numarası, konum (harita), mülk sahibi.
- **Sınıflandırmalar**: villa tipleri (kapak görseli, anasayfada göster, sıralama), özellikler,
  kurallar, fiyata dahil olanlar, lokasyonlar (bölge, filtre kürasyonu, kapak), mesafeler.
  Hepsi villa ile çoka-çok ilişki tablolarıyla bağlı (`replace_*` PL/pgSQL fonksiyonlarıyla atomik değiştirme).
- **Görseller**: `villa_images` (kapak, sıra), R2'ye doğrudan yükleme, ZIP indirme bağlantıları (süreli).
- **Fiyatlar**: `villa_prices` — tarih aralığı + gecelik fiyat + para birimi.
- **İndirimler**: `villa_discounts` — tarih aralığı, `percent` (yüzde indirim) veya `fixed` (o gecenin **özel fiyatı**).
- **Yorumlar**: `villa_reviews` (admin girer; anasayfada en yeni 10).
- **Çeviriler**: her içerik varlığı için `*_translations` tablosu.

### 2.2 Rezervasyon ve doluluk

- **Rezervasyon** (`reservations`): web'den gelen talep veya admin girişi. Durumlar:
  `pending`, `confirmed`, `rejected`, `cancelled`. Finansal alanlar **snapshot** olarak saklanır
  (orijinal para birimi, kur, TRY karşılıkları, temizlik, havuz ısıtma, indirim, depozito, komisyon).
  Ön ödeme / tam ödeme tercihi, ödeme linki ve durumu, misafir listesi, kimlik/pasaport, ikinci telefon.
- **Manuel rezervasyon** (`manual_reservations`): admin'in takvimi kapatması (sahibin kendi kullanımı vb.).
- **Harici takvim** (`external_calendar_sources/events`): iCal senkronu; olay bazında aktif/pasif,
  manuel geçersiz kılma. **Kiraligim** eklentisi de bu tablolara `source_type='kiraligim'` ile yazar.
- **Çakışma koruması**: 2 EXCLUDE constraint + 2 trigger + villa bazlı advisory lock (bkz. §4).
- **Kısa boşluklar** (`villa_short_gaps`): 2–6 gecelik boş aralıklar, 6 ay ufkunda; public "kısa süreli tarihler" sayfaları.
- **Paylaşım**: rezervasyon paylaşım linki, voucher (PDF/HTML), "rezervasyon kontrol" sayfası.
- **Teklif talepleri** (`offer_requests`) ve **iletişim mesajları** (`contact_messages`).

### 2.3 Ödeme ve finans

- Ödeme yöntemleri (kredi kartı / banka havalesi / Western Union) ve çevirileri.
- Ödeme hesapları (banka), Western Union hesapları.
- Ödeme linki akışı: `pending → sent → paid | expired`; "Ödemeyi onayla" rezervasyonu `confirmed` yapar.
- Finans ekranı: komisyon toplamları, rezervasyon bazlı komisyon snapshot'ı.
- Döviz kurları: TCMB'den günlük çekim (`exchange_rates`).

### 2.4 İçerik (CMS) ve site

- Sayfalar (premium layout, bölümler), blog, menü (kaynak tipleri, hiyerarşi), SSS,
  anasayfa koleksiyonları, indirim koleksiyonu (seçili tarih aralıkları), site popup'ı,
  site ayarları (hero, footer, iletişim, çalışma saatleri, takip kodları), URL yönlendirmeleri.
- Çok dilli içerik: `site_locales` (dil aç/kapat), varsayılan dil değişimi, dil bazlı slug'lar,
  "simetrik içerik" altyapısı (TR ana kayıt + çeviri satırları, trigger korumalı).
- SEO: sitemap, hreflang, robots, structured data (JSON-LD), canonical.

### 2.5 Arama

- Filtreli arama (tarih, kişi, lokasyon, tip, özellik, havuz, fiyat kapsaması).
- **AI arama**: doğal dil metnini (TR/EN/DE) filtrelere çeviren kural tabanlı ayrıştırıcı
  (`lib/ai-search`, ~2.800 satır sözlük + parser) ve sesli arama.
- Favoriler (tarayıcıda) ve paylaşılabilir favori listesi; admin'in hazırladığı paylaşımlı villa listeleri.

### 2.6 Yönetim ve güvenlik

- Native auth: e-posta + şifre (scrypt/argon2/bcrypt hash'leri), JWT access (15 dk) + refresh (30 gün,
  DB'de SHA-256 hash), başarısız denemede kilit (5 deneme / 15 dk), TOTP 2FA (AES-256-GCM ile şifreli
  secret, kurtarma kodları).
- Yetki: `admin_users.sidebar_permissions` dizisi; 31 izin anahtarı (bölüm bazlı).
- Aktivite logları, sistem/mail logları, CSP raporlama, SSRF koruması.

### 2.7 Entegrasyonlar ve zamanlanmış işler

| İş                             | Sıklık                | Not                                |
| ------------------------------ | --------------------- | ---------------------------------- |
| Harici takvim senkronu         | 4 saatte bir          | iCal, SSRF korumalı                |
| Kiraligim senkronu             | zamanlanmış + webhook | imzalı webhook, şifreli secret     |
| Kur güncelleme (TCMB)          | günlük                | fiyat dönüşümü buna bağlı          |
| Mail/aktivite log temizliği    | günlük                |                                    |
| Kısa boşluk yenileme           | (eksik)               | doküman "henüz yok" diyor          |
| Geçmiş fiyat/indirim temizliği | periyodik             |                                    |
| KTB belge kontrolü             | admin tetikli         | Kültür ve Turizm Bakanlığı sorgusu |

Coolify dokümanına göre bu işler **şu an otomatik çalışmıyor** (zamanlama kurulmamış).

## 3. Modüller arası bağımlılıklar

```
                    ┌──────────────┐
                    │  Ayarlar &   │◄───────────── her şey (kur, dil, kurallar)
                    │  Döviz kuru  │
                    └──────┬───────┘
                           │
┌────────────┐     ┌───────▼──────┐     ┌──────────────┐
│ Sınıflandır│────►│    Villa     │◄────│ Mülk sahibi  │
│ (tip, özel.)│    │ (fiyat, ind.)│     └──────────────┘
└────────────┘     └───┬───────┬──┘
                       │       │
          ┌────────────▼─┐   ┌─▼──────────────────────────┐
          │  Fiyat motoru │   │  Doluluk                   │
          │  (saf)        │   │  rezervasyon + manuel +    │
          └──────┬────────┘   │  harici takvim (+Kiraligim)│
                 │            └─┬───────────┬──────────────┘
                 │              │           │
          ┌──────▼──────────────▼──┐   ┌────▼───────────┐
          │      Rezervasyon       │   │ Kısa boşluklar │
          │ (snapshot, durum, ödeme)│  │ İndirim kolek. │
          └──────┬─────────────────┘   └────────────────┘
                 │
     ┌───────────┼───────────────┬──────────────┐
┌────▼────┐ ┌────▼─────┐  ┌──────▼─────┐  ┌─────▼─────┐
│  Mail   │ │ Voucher  │  │  Finans    │  │ Paylaşım  │
└─────────┘ └──────────┘  └────────────┘  └───────────┘

 İçerik (sayfa, blog, menü, SSS, koleksiyon) ──► i18n/çeviri ──► Public site + SEO
 Arama (filtre + AI) ──► Villa + Doluluk + Fiyat motoru + Sınıflandırmalar
 Auth/Yetki ──► tüm admin işlemleri
```

En kritik bağımlılık zinciri: **Ayarlar/Kur → Fiyat motoru → Doluluk → Rezervasyon**.
Yeni sistemde bu zincir `@villa/domain` içinde saf fonksiyonlar olarak toplanır.

## 4. Korunması gereken güçlü yanlar

1. **Sunucu otoriter fiyat doğrulaması** (`price-verify.ts`): istemcinin gönderdiği tutarlara güvenilmez,
   fiyat sunucuda yeniden hesaplanır. Yeni sistemde bu kural mimarinin kendisidir: istemci tutar göndermez.
2. **Veritabanı seviyesinde çakışma koruması** (EXCLUDE + trigger). Konsept doğru; uygulama sadeleştirilecek.
3. **Fail-closed fiyat**: fiyatı olmayan tek bir gece bile varsa hesap geçersiz. Korunacak.
4. **Rezervasyonda finansal snapshot**: kur, indirim, depozito, komisyon rezervasyon anında dondurulur.
5. **Native auth tasarımı**: refresh token hash'i, kilit, TOTP secret şifreleme, anahtar ayrımı.
6. **SSRF koruması**, CSP, JSON-LD kaçışlama, cron'da fail-closed yetkilendirme.
7. **Kiraligim izolasyonu**: dış kaynak yalnız harici takvim tablolarına yazar.

## 5. Teknik borç ve riskler (yeni tasarımın düzelttiği noktalar)

| #   | Bulgu                                                                                                                                                                                                                                                                           | Risk                                        | Yeni sistemde                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | Çekirdek tabloların (`villa`, `reservations`, `manual_reservations`, `villa_prices`, `settings`, `admin_users`, `pages`, `menu`, …) `CREATE TABLE` tanımı repoda **yok**; migration runner/ledger yok, migration'lar elle uygulanıyor; `_drafts` ve `auth.uid()` kalıntısı var. | Şemanın tek doğru kaynağı canlı veritabanı. | Drizzle şeması tek kaynak; migration'lar üretilir, commit edilir, deploy'da otomatik uygulanır. |
| 2   | Para JS `number` (float) ile tutuluyor, her gece `toFixed(2)` yuvarlaması.                                                                                                                                                                                                      | Kuruş kaymaları, toplam ≠ satır toplamı.    | `Money` = kuruş cinsinden tam sayı; yuvarlama tek ve belgelenmiş noktada.                       |
| 3   | Kur bulunamazsa `convertPrice` sessizce **1:1** çeviriyor.                                                                                                                                                                                                                      | Yanlış ama makul görünen fiyat.             | Kur yoksa hata; fiyat gösterilmez.                                                              |
| 4   | Tarihler yerel saat dilimli `Date`'e çevriliyor; doğruluk sunucu TZ'sine bağlı (testler `Europe/Istanbul`'a sabitlenmiş).                                                                                                                                                       | Sunucu UTC'ye geçerse gün kaymaları.        | `CalendarDate` ("YYYY-MM-DD") ile saf takvim aritmetiği; testler UTC'de koşar.                  |
| 5   | Fiyat aralıkları kapalı `[başlangıç, bitiş]`, konaklamalar yarı açık `[giriş, çıkış)`. Çakışan fiyat aralıklarında "dizideki ilk eşleşen" kazanıyor.                                                                                                                            | Belirsiz davranış.                          | Tümü yarı açık aralık; aynı villada çakışan fiyat/indirim aralığı veritabanında yasak.          |
| 6   | Doluluk 3 tabloya dağılmış; 2 EXCLUDE + 2 trigger + advisory lock.                                                                                                                                                                                                              | Karmaşık, yeni kaynak eklemek zor.          | Tek `villa_blocks` (doluluk) modeli; bkz. veritabanı geçişi.                                    |
| 7   | İş mantığı `lib/`, `app/services/`, admin sayfalarının `_helpers/` klasörleri ve bileşenler arasında dağınık; public/admin için benzer hesaplar iki kez yazılmış.                                                                                                               | Kural kayması.                              | Tüm kurallar `@villa/domain`'de tek kez.                                                        |
| 8   | `pg` üzerine elle yazılmış Supabase benzeri sorgu kurucu (`query-builder`, `query-compiler`, `relation-metadata`).                                                                                                                                                              | Bakım yükü, tip güvenliği zayıf.            | Drizzle ORM.                                                                                    |
| 9   | Testlerin önemli kısmı davranışı değil eski kablolamayı doğruluyor ("OrchestrationContract", "byte-identical").                                                                                                                                                                 | Yeniden yazımda değer taşımıyor.            | Testler davranış üzerinden yeniden yazılır (bkz. test envanteri).                               |
| 10  | Rate limit, Upstash env yoksa **açık mod**a düşüyor (fail-open).                                                                                                                                                                                                                | Brute-force koruması sessizce kapanabilir.  | Redis zorunlu bağımlılık; yoksa API açılmaz.                                                    |
| 11  | Cron işleri HTTP uçları + bearer secret; zamanlama kurulmamış.                                                                                                                                                                                                                  | Saldırı yüzeyi + işler çalışmıyor.          | İşler CLI komutları; Coolify Scheduled Tasks ile container içinden çalışır, HTTP'ye açık değil. |
| 12  | İzinler `text[]` kolonunda.                                                                                                                                                                                                                                                     | İlişkisel bütünlük yok.                     | `admin_user_permissions` tablosu + kodda izin kataloğu.                                         |
| 13  | Kimlik/pasaport numarası düz metin.                                                                                                                                                                                                                                             | KVKK riski.                                 | Alan bazlı şifreleme + erişim loglama (Faz 5).                                                  |
| 14  | Next.js'e özgü önbellek/revalidate mantığı (`cache.helpers.ts` 1.300 satır).                                                                                                                                                                                                    | Çatıya kilitli.                             | API tarafında Redis önbellek + HTTP önbellek başlıkları; Astro SSR.                             |

## 6. Mevcut testlerin dağılımı (özet)

Ayrıntılı dosya bazlı liste: [`legacy/test-envanteri.md`](legacy/test-envanteri.md) (`tools/legacy/classify-tests.py` ile üretilir).

| Hedef                                                                                                                                                                       |   Dosya | Test (yaklaşık) | Hedef faz |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------: | --------------: | --------- |
| **Domain** — fiyat motoru, kapsama, kur, depozito, havuz ısıtma, indirim, doluluk, konaklama kuralları, rezervasyon hesapları, KTB, Kiraligim aralıkları, arama ayrıştırıcı |      90 |           1.200 | Faz 1     |
| **Veritabanı** — çakışma tetikleyicisi (097), şema testleri                                                                                                                 |       3 |              32 | Faz 2     |
| **Güvenlik / API** — auth, TOTP, izinler, SSRF, CSP, upload                                                                                                                 |      16 |             183 | Faz 3     |
| **Servis (API + DB)** — rezervasyon, villa, çeviri, entegrasyon kullanım senaryoları                                                                                        |      44 |             573 | Faz 4–6   |
| **i18n / SEO** — dil yönlendirme, slug, hreflang, sitemap, sözlük, içerik okuma                                                                                             |      95 |           1.739 | Faz 4, 8  |
| **Arayüz** — admin (12) ve public (32) bileşen davranışları                                                                                                                 |      44 |             586 | Faz 7, 8  |
| **Taşınmaz** — eski kablolama/migration arkeolojisi (byte-identity, orchestration contract)                                                                                 |      23 |             271 | —         |
| **Toplam**                                                                                                                                                                  | **315** |      **~4.584** |           |
