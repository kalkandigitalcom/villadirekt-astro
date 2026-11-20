# Şifreleme Anahtarı (`DATA_ENCRYPTION_KEY`) — Yedekleme ve Kurtarma Prosedürü

## 1. Bu anahtar neyi korur?

Uygulama seviyesinde AES-256-GCM ile şifrelenen alanlar:

| Alan                       | Tablo.kolon                              | Anahtar kaybolursa                    |
| -------------------------- | ---------------------------------------- | ------------------------------------- |
| 2FA secret'ları            | `users.totp_secret`                      | Tüm kullanıcılar 2FA'yı yeniden kurar |
| Mülk sahibi IBAN'ları      | `property_owners.iban_encrypted`         | IBAN'lar yeniden girilir              |
| Misafir kimlik/pasaport no | `reservations.identity_number_encrypted` | Bilgi kalıcı olarak kaybolur          |

Veritabanı yedeği tek başına bu alanları **açmaz**; anahtar tek başına da işe yaramaz. Bu yüzden anahtar ve
veritabanı yedekleri **asla aynı yerde** saklanmaz.

Güncel liste kodda `ENCRYPTED_COLUMNS` (`apps/api/src/cli.ts`); test, listenin şemadaki tüm şifreli
kolonlarla aynı olduğunu doğrular.

## 2. Anahtar biçimi ve ortam değişkenleri

| Değişken                        | Değer                                                               |
| ------------------------------- | ------------------------------------------------------------------- |
| `DATA_ENCRYPTION_KEY`           | Geçerli anahtar: 32 rastgele bayt, base64                           |
| `DATA_ENCRYPTION_KEY_ID`        | Geçerli anahtarın kimliği (1–255). Her yeni anahtarda bir artar     |
| `DATA_ENCRYPTION_PREVIOUS_KEYS` | Yalnız anahtar değişimi sırasında: `1:base64,2:base64` (okuma için) |

Her şifreli değerin ilk baytı anahtar kimliğidir: hangi anahtarla yazıldığı her zaman bellidir.

**Parmak izi:** veritabanındaki `encryption_keys` tablosu her anahtar kimliği için
`HMAC-SHA256(anahtar, "villa:encryption-key-check:v1")` saklar; anahtarın kendisini saklamaz. API açılırken
ortamdaki anahtarların parmak izini karşılaştırır, **yanlış anahtarla açılmaz** (okunamayacak veri yazmaya
başlamadan önce durur).

## 3. Anahtar oluşturma (ilk kurulum)

```sh
openssl rand -base64 32          # anahtar
```

1. Değeri Coolify'da `api` servisinin ortam değişkeni olarak girin (`DATA_ENCRYPTION_KEY`, `DATA_ENCRYPTION_KEY_ID=1`).
2. Hemen **bölüm 4**'e göre yedekleyin; yedeklemeden üretime almayın.
3. API ilk açılışta parmak izini kaydeder. `node dist/cli.js verify-encryption` çalıştırın ve çıktıyı
   (parmak izi doğrulandı, okunamayan 0) kurulum kaydına not edin.

## 4. Yedekleme (zorunlu)

| Kopya      | Yer                                                                            | Erişim                     |
| ---------- | ------------------------------------------------------------------------------ | -------------------------- |
| Birincil   | Kurumsal şifre yöneticisi (ör. 1Password/Bitwarden), "Altyapı — Sırlar" kasası | En az **iki** yetkili kişi |
| Çevrimdışı | Kâğıda basılı, mühürlü zarf, şirket kasası (veya banka kasası)                 | Kasa sorumlusu             |

Her kopyada şu bilgiler bulunur: anahtar (base64), **anahtar kimliği**, oluşturma tarihi, parmak izinin ilk 16
karakteri. Parmak izi, hangi kopyanın hangi anahtar olduğunu anahtarı denemeden anlamayı sağlar:

```sh
node -e 'const c=require("crypto");console.log(c.createHmac("sha256",Buffer.from(process.argv[1],"base64")).update("villa:encryption-key-check:v1").digest("hex").slice(0,16))' "<base64-anahtar>"
```

**Asla:** repoya, sohbet/e-postaya, issue/PR'a, ekran görüntüsüne, veritabanı yedeklerinin bulunduğu R2 kovasına
veya sunucu diskine düz dosya olarak yazılmaz. Anahtara erişen kişi ayrıldığında **bölüm 6.C** uygulanır.

## 5. Düzenli doğrulama (3 ayda bir — geri yükleme tatbikatı)

1. Son veritabanı yedeğini staging'e geri yükleyin.
2. Anahtarı **şifre yöneticisindeki kopyadan** alıp staging ortamına girin (üretim ortamından kopyalamayın: amaç yedeğin doğruluğunu sınamaktır).
3. `node dist/cli.js verify-encryption` → her kolon için "okunamayan 0" görülmeli.
4. Sonucu tarih ve yapan kişiyle tatbikat kaydına yazın. Başarısızsa yedek kopya hemen düzeltilir.

## 6. Kurtarma senaryoları

### A. Sunucu kayboldu; veritabanı yedeği ve anahtar yedeği var

1. Yeni ortamı kurun, veritabanını geri yükleyin.
2. Anahtarı ve **aynı anahtar kimliğini** şifre yöneticisinden girin.
3. API açılışta parmak izini doğrular. Ardından `verify-encryption` → okunamayan 0.

### B. API açılmıyor: "Şifreleme anahtarı uyuşmuyor"

Ortama yanlış anahtar (veya yanlış kimlik) girilmiş. Veri bozulmadı; API bunu önlemek için durdu.
Şifre yöneticisindeki kopyanın parmak izini (bölüm 4) veritabanındakiyle karşılaştırın
(`SELECT key_id, left(fingerprint,16) FROM encryption_keys`), doğru anahtarı girin.

### C. Anahtarın sızdığından şüpheleniliyor / erişimi olan kişi ayrıldı / yıllık değişim

1. Yeni anahtar üretin; kimliği bir artırın (ör. 1 → 2). Bölüm 4'e göre yedekleyin.
2. Ortam: `DATA_ENCRYPTION_KEY=<yeni>`, `DATA_ENCRYPTION_KEY_ID=2`, `DATA_ENCRYPTION_PREVIOUS_KEYS=1:<eski>`. Yayınlayın.
   API bu andan itibaren yeni anahtarla yazar, eski kayıtları eski anahtarla okur.
3. `node dist/cli.js rotate-encryption-key` → tüm eski kayıtlar tek transaction'da yeni anahtarla yeniden
   şifrelenir (yarıda kalırsa hiçbir şey değişmez; tekrar çalıştırmak güvenlidir). Eski anahtar `retired_at`
   ile işaretlenir.
4. `verify-encryption` → tüm kayıtlar anahtar 2'de, okunamayan 0.
5. `DATA_ENCRYPTION_PREVIOUS_KEYS`'i kaldırıp yayınlayın; eski anahtarın tüm kopyalarını imha edin.
6. **Hem anahtar hem veritabanı sızdıysa** şifreli veriler ifşa olmuş sayılır: tüm kullanıcıların 2FA'sı
   sıfırlanır (panelden "2FA sıfırla"; Super Admin'ler için `recover-super-admin --reset-mfa`), mülk sahiplerine
   ve gerekiyorsa KVKK kapsamında ilgililere bildirim yapılır.

### D. Anahtar kalıcı olarak kayboldu (hiçbir yedek yok) — son çare

Şifreli veriler kurtarılamaz. Sistemi kullanılabilir hale getirmek için:

1. Yeni anahtar üretin, **yeni bir kimlikle** (eskisini tekrar kullanmayın), yedekleyin, ortama girin.
2. `node dist/cli.js purge-unreadable-encrypted-data --confirm` → okunamayan değerler temizlenir:
   - 2FA'sı okunamayan kullanıcıların 2FA'sı sıfırlanır, oturumları kapanır; bir sonraki girişte yeniden kurarlar.
   - IBAN ve kimlik numaraları boşalır; yeniden girilmeleri gerekir.
     İşlem denetim kaydına `cli.encryption.purged_unreadable` olarak yazılır.
3. Super Admin şifresini de bilmiyorsa: `recover-super-admin --email … --reset-mfa`.
4. Olayı ve kök nedenini kayda geçirin; bölüm 4'ün neden işlemediğini düzeltin.

## 7. Sorumluluklar

| İş                                  | Sorumlu                         | Sıklık                            |
| ----------------------------------- | ------------------------------- | --------------------------------- |
| Yedek kopyaların varlığı ve erişimi | Teknik sorumlu + işletme sahibi | Sürekli                           |
| Geri yükleme tatbikatı (bölüm 5)    | Teknik sorumlu                  | 3 ayda bir                        |
| Anahtar değişimi (bölüm 6.C)        | Teknik sorumlu                  | Yılda bir ve personel değişiminde |
