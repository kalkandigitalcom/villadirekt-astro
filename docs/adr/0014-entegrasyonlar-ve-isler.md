# ADR 0014 — Zamanlanmış işler, mail gönderimi ve dış entegrasyonlar

**Durum:** Kabul (Faz 6) · **Tarih:** 2026-11-20 · ADR 0007'yi uygular.

## Bağlam

Eski sistemde cron uçları paylaşılan sırla korunan public HTTP uçlarıydı; dış istekler (iCal, KTB, TCMB, Kiraligim)
farklı yerlerde farklı korumalarla yapılıyordu; mail istekle aynı akışta gönderiliyor, hata olunca kayboluyordu.

## Karar

1. **İş giriş noktası** `node dist/jobs.js <iş>` (Coolify Scheduled Tasks). HTTP'ye açık değil.
   - Aynı işin ikinci kopyası çalışmaz: ayrılmış bağlantıda oturum düzeyinde `pg_try_advisory_lock`; süreç çökerse
     bağlantıyla kilit de bırakılır. Kilit alınamazsa "atlandı" (hata değil).
   - Her çalışma `job_runs`'a yazılır (durum, özet, yalnız hata **kodu** — mesajlar sır/kişisel veri içerebilir).
   - Admin `/system/jobs` ile son çalışmaları görür (`system.view`), elle başlatır (`integrations.update`, denetlenir).
2. **Dış istek istemcisi** (SSRF korumalı, `integrations/http.ts`): yalnız https/443; kullanıcı bilgisi yok; bağlantı
   anında DNS çözümlenip **her adres** denetlenir (özel, loopback, link-local, CGNAT, metadata, IPv6 eşdeğerleri,
   IPv4-eşlemeli IPv6) — doğrulanan adrese bağlanılır (DNS rebinding kapalı); yönlendirme elle ve her adımda denetimle;
   zaman aşımı; yanıt boyutu akış okunurken sınırlanır. Tüm entegrasyonlar bu istemciyi kullanır.
3. **Mail**: iş akışı aynı transaction'da outbox'a yazar; API süreci 10 sn'de bir gönderir (`MAIL_WORKER_ENABLED`),
   `mail-send` işi yedek yoldur.
   - `FOR UPDATE SKIP LOCKED` + 10 dk kiralama: çok kopya güvenli, çöken süreçteki mail yeniden alınır.
   - Sağlayıcıya (Resend) outbox kimliği **idempotency anahtarı** olarak gider: yeniden deneme çift mail üretmez.
   - Geçici hata (429/5xx/ağ) → 1 dk … 12 sa artan bekleme, en fazla 8 deneme; kalıcı hata (4xx, bilinmeyen şablon,
     silinmiş kayıt) yeniden denenmez; admin tek tek yeniden kuyruğa alabilir.
   - Bağlantı/token içeren yükler (davet, şifre sıfırlama) gönderim ya da kalıcı hatadan sonra silinir.
   - Şablonlar tr/en, her değer HTML kaçışlı, yalnız http(s) bağlantı; tutarlar kuruştan, tarihler saat diliminden bağımsız.
   - Rezervasyon maili veriyi gönderim anında okur; misafir paylaşım bağlantısı o anda üretilir (ham token yalnız
     maile girer, DB'de SHA-256).
4. **iCal**: hata güvenli senkron — indirme/ayrıştırma hatasında olaylara dokunulmaz (geçici kanal hatası takvimi
   açmaz); `VCALENDAR` yoksa yanıt takvim sayılmaz; UTC saatli olay İstanbul gününe çevrilir; `STATUS:CANCELLED`
   alınmaz; açıklama alanı saklanmaz (veri minimizasyonu); başka kaynağın UID'si ezilmez; elle kapatma korunur;
   bitmiş olaylar silinir. 2 saatte bir + admin "şimdi senkronize et".
5. **TCMB**: `ForexSelling`, yalnız birim 1 EUR/USD/GBP; XML varlık işleme kapalı; değişmeyen kur geçmişe yazılmaz;
   bir önceki kurdan %20'den fazla sapan kur **uygulanmaz** ve iş başarısız işaretlenir (yanlış yayın koruması).
6. **Kiraligim**: eski eklentinin davranışı korunarak taşındı (cursor + sayfa tek transaction, 410'da yeniden
   snapshot, duraklatılan bağlantı korunur, kesilende doluluk kalkar, webhook yalnız tetikleyici, olay tekrar
   koruması, ±5 dk imza penceresi). Farklar: webhook sırrı ayrı anahtar yerine uygulama anahtarıyla şifreli
   (anahtar değişimine dahil); Kiraligim kayıtları iCal uçlarından değiştirilemez (409).
7. **KTB**: eski durum makinesi ve ayrıştırıcı kuralları aynen; aynı numara taramada bir kez sorgulanır; 403/429/
   CAPTCHA veya art arda 3 yapısal hata taramayı durdurur (işlenmeyenlerin durumu değişmez); sonuç otomatik işlem
   yapmaz, "inceleme gerekli" işaretler; KTB kaydındaki kişisel veriler okunmaz/saklanmaz.
8. **Saklama süreleri** (`cleanup` işi): mail 180 gün, iş geçmişi 180, webhook olayları 30, süresi dolmuş oturum ve
   token 30, paylaşım bağlantısı (süre bitiminden) 90, KTB taramaları 365, denetim kaydı 730 gün. Denetim kaydı yalnız
   bu iş tarafından, saklama bayrağıyla silinebilir.

## Zamanlama (Coolify Scheduled Tasks, UTC)

| İş                      | Cron            | Komut                                       |
| ----------------------- | --------------- | ------------------------------------------- |
| expire-pending-requests | `*/10 * * * *`  | `node dist/jobs.js expire-pending-requests` |
| mail-send (yedek)       | `*/5 * * * *`   | `node dist/jobs.js mail-send`               |
| ical-sync               | `0 */2 * * *`   | `node dist/jobs.js ical-sync`               |
| kiraligim-sync (yedek)  | `*/5 * * * *`   | `node dist/jobs.js kiraligim-sync`          |
| tcmb-rates              | `15 6,13 * * *` | `node dist/jobs.js tcmb-rates`              |
| short-gaps              | `20 */2 * * *`  | `node dist/jobs.js short-gaps`              |
| ktb-license-check       | `30 2 * * 1`    | `node dist/jobs.js ktb-license-check`       |
| cleanup                 | `40 1 * * *`    | `node dist/jobs.js cleanup`                 |

## Sonuçlar

- İnternete açık cron ucu ve paylaşılan cron sırrı yok; tek dış giriş `/webhooks/kiraligim` (imzalı).
- Dış servis kesintisi veri kaybı veya yanlış "boş takvim" üretmez; hata `job_runs`/kaynak kaydında görünür.
