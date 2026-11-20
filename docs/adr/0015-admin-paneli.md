# ADR 0015 — Admin paneli, döviz kuru kaynağı ve yönetim raporları (Faz 7)

- **Durum:** Kabul (2026-11-20)
- **İlgili:** ADR 0010 (RBAC), 0011 (oturum), 0013 (rezervasyon, KRR-22), 0014 (işler ve entegrasyonlar)

## Bağlam

Faz 7 admin panelinin ana modüllerini tamamlar. Kullanıcı kararları (2026-11-20):

1. Manuel girilen kur TCMB otomatik güncellemesiyle **ezilmez**; kur kaydında kaynak (Manuel/TCMB) ayrılır; admin
   manuel kuru kaldırarak TCMB kuruna döner; bu işlemler denetlenir ve test edilir.
2. KRR-22: admin tarafından yeniden açılan reddedilmiş talepte otomatik son tarih kaldırılır; talep admin yönetimindedir
   (mevcut uygulama onaylandı — ADR 0013 madde 8).
3. R2, Resend (SPF/DKIM + gerçek gönderim) ve TCMB/KTB/Kiraligim erişim testleri Faz 7'yi engellemez; **canlıya geçiş
   ön koşulu** olarak izlenir (`guvenlik-ve-deployment.md`).

## Karar

### Döviz kuru kaynağı

- `exchange_rates` satırı **etkin kuru** (`rate`, `source ∈ {manual, tcmb}`) ve **son TCMB kurunu** (`tcmb_rate`,
  `tcmb_fetched_at`) ayrı tutar. Manuel kuru giren kullanıcı `manual_set_by_user_id`'dedir.
  CHECK: kaynak `tcmb` ise etkin kur = son TCMB kuru (`exchange_rates_tcmb_consistent`).
- TCMB işi: kaynak `manual` iken **yalnız** `tcmb_rate`/`tcmb_fetched_at` günceller (etkin kura dokunmaz); işin özeti
  `manualKept` listesinde hangi kurların korunduğunu gösterir. %20 sapma koruması son TCMB kuruna göre yapılır (manuel
  kur yanlışlıkla "sapma" sayılıp TCMB yayınını engellemez).
- `PUT /exchange-rates/:currency` (`settings.update`) manuel kur yazar → denetim `exchange_rate.manual_set` (not ile).
  `DELETE /exchange-rates/:currency/manual` etkin kuru son TCMB kuruna döndürür → `exchange_rate.manual_removed`.
  Hiç TCMB kuru alınmamışsa kaldırma **409** (fiyatlama kursuz kalmaz). Her iki işlem `exchange_rate_history`'ye yazılır.
- Mevcut rezervasyonlar oluşturma anındaki kuru saklar (ADR 0013); kur değişikliği yalnız yeni hesaplamaları etkiler.

### Panel mimarisi

- İş mantığı arayüzde değil: hesaplar domain'de (`financeReport`, `quoteStay`, durum makinesi), yetki ve tutarlılık API'de.
  Arayüz yalnız gösterir ve API'nin alan bazlı hatalarını (`issues[].path`) ilgili form alanına bağlar.
- **Yetki iki katmanlı:** menü ve butonlar `me.permissions` ile gizlenir (kolaylık); her uç API'de `access.*` ile
  korunur (güvenlik). Sayfa bileşeni `guarded(perms, Page)` ile sarılır: izin yoksa sayfanın sorguları hiç çalışmaz.
  API 403 dönerse (ör. izin oturum sırasında alındı) ekran "yetkiniz yok" durumuna geçer.
- Ortak ekran durumları (`QueryView`): yükleniyor, boş, hata (tekrar dene), yetkisiz, bulunamadı.
- Eşzamanlılık: villa (`expectedRevision`), rezervasyon (`expectedRevision`) ve site ayarları (`expectedUpdatedAt`)
  iyimser kilitli; çakışmada 409 → "güncel veriyi yükle" uyarısı, kullanıcının girdisi sessizce ezilmez.
- Mobil: ≤ 960 px menü çekmece, ≤ 720 px tablolar kart düzeni. Tablolar açık ARIA rolleri taşır (tarayıcılar `display`
  değişen tabloda tablo anlamını düşürür; ekran okuyucu mobilde de satır/hücre bilgisini alır).
- E-postalardaki bağlantılar (`/rezervasyonlar/:id`, `/teklif-talepleri/:id`, `/mesajlar/:id`) tekil kayıt sayfalarına
  açılır; bunun için `GET /inquiries/offers/:id` ve `GET /inquiries/messages/:id` eklendi (aynı kişisel veri maskeleme).

### Raporlar

- `GET /reports/dashboard` (`dashboard.view`): her bölüm ilgili izne bağlı; izin yoksa bölüm `null` (veri sızmaz).
- `GET /reports/finance` ve `.csv` (`finance.view`): giriş tarihi aralıkta olan onaylı/iptal/ret rezervasyonlar; toplamlar
  domain'de kuruş tamsayıyla; misafir kişisel verisi yok; aralık en fazla 2 yıl. CSV Excel uyumlu (UTF-8 BOM, `;`) ve
  formül enjeksiyonuna karşı kaçışlı.

## Sonuçlar

- Manuel kur bir "kilit"tir: kaldırılana kadar TCMB yayını etkin kuru değiştirmez; panel TCMB'nin güncel değerini yan
  yana gösterir, yönetici farkı görerek karar verir.
- Panelde bir yetki hatası en kötü ihtimalle buton gizleme hatasıdır; veri ve işlem güvenliği API'ye bağlıdır.
