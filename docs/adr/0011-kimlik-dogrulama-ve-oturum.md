# 0011 — Kimlik doğrulama ve oturum modeli

**Durum:** Kabul · **Tarih:** 2026-11-20

## Bağlam

Admin paneli kişisel ve finansal veriye erişir. 2FA zorunludur (karar 2026-11-20). Yetki değişiklikleri,
pasife alma ve şifre/2FA sıfırlama **anında** etkili olmalıdır. Önceki taslak (güvenlik belgesi)
Argon2id ve JWT access token öngörüyordu; uygulamada iki noktada daha basit ve daha güvenli seçenek seçildi.

## Karar

- **Şifre:** scrypt (Node yerleşik; N=2^15, r=8, p=3 — OWASP). Argon2id için native modül gerekir
  (derleme ve imaj karmaşıklığı); scrypt aynı sınıfta bellek-zor bir algoritmadır. Biçim parametre
  taşır; parametreler artırılırsa eski hash'ler girişte otomatik yükseltilir. Politika: en az 12 karakter,
  yaygın şifre / e-posta içeren / tekrarlı şifre reddi (NIST 800-63B; karakter sınıfı zorunluluğu yok).
- **Oturum: opak token, JWT yok.** 256 bit rastgele token yalnız `__Host-` önekli, HttpOnly, Secure,
  SameSite=Strict çerezde; veritabanında yalnız SHA-256 hash'i. Her istekte oturum + kullanıcı tek indeksli
  sorguyla okunur: pasife alma/şifre/2FA değişikliği beklemeden etkili olur (JWT'de 15 dk gecikme olurdu).
  - Mutlak süre 12 saat (beni hatırla: 14 gün), hareketsizlik 2 saat (beni hatırla: 3 gün).
  - Token 15 dakikada bir yenilenir; eski token 60 sn daha kabul edilir (eşzamanlı istekler), sonra gelirse
    çalınma sayılır ve oturum ailesinin tamamı kapatılır (denetim kaydı `auth.session.reuse_detected`).
- **Giriş iki adım, 2FA zorunlu:** şifre adımı oturum açmaz; Redis'te 10 dakikalık, en fazla 5 denemelik
  doğrulama kaydı oluşturur. 2FA kurulu değilse yalnız kurulum yapılabilir; kurulmadan oturum açılmaz.
  TOTP (RFC 6238, ±1 adım); kabul edilen adım saklanır, aynı kod ikinci kez kullanılamaz (eşzamanlı bile).
  10 kurtarma kodu, hash'li, tek kullanımlık. 2FA secret AES-256-GCM ile şifreli (`DATA_ENCRYPTION_KEY`).
- **Kaba kuvvet:** IP (30/15 dk) ve e-posta (10/15 dk) hız sınırı (Redis, fail-closed) + kalıcı katman:
  10 hatalı şifre → 30 dk kilit, 5 hatalı 2FA kodu → 15 dk kilit. Kayıtlı/kayıtsız e-posta aynı yanıtı
  ve yaklaşık aynı süreyi alır (kullanıcı tahmini yok).
- **CSRF:** SameSite=Strict + durum değiştiren her istekte `Origin` = admin origin (yoksa ret).
- **Davet ve şifre sıfırlama:** tek kullanımlık, hash'li, süreli bağlantı (davet 72 saat, sıfırlama 1 saat);
  e-posta outbox'a iş akışıyla aynı transaction'da yazılır. Şifre değişince tüm oturumlar ve bekleyen
  bağlantılar kapanır. **Super Admin "şifremi unuttum" kullanamaz** (KRR-20): başka bir Super Admin
  sıfırlatır; tek Super Admin ise sunucu kabuğundan `recover-super-admin` komutu (denetlenir).
- **İlk kurulum:** `create-super-admin` komutu (aktif Super Admin varsa reddeder) davet bağlantısı yazdırır.

## Sonuçlar

- Her admin isteği bir PK sorgusu + (önbellekte yoksa) yetki sorgusu yapar; admin trafiği için önemsiz.
- Redis erişilemezse giriş ve admin uçları hata verir (fail-closed); sağlık kontrolü bunu gösterir.
- `DATA_ENCRYPTION_KEY` kaybı 2FA secret'larını okunamaz kılar: anahtar yedeklenir; kaybında tüm
  kullanıcılar için 2FA sıfırlama gerekir.
