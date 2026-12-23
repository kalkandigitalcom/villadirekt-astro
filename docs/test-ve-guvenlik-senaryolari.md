# Test ve Güvenlik Senaryoları

Bölge ağacı ve yetkilendirme için senaryo kataloğu. Her senaryo bir katmana bağlıdır:
**D** domain (saf fonksiyon), **DB** veritabanı entegrasyonu, **API** HTTP uçları (Faz 3–5),
**UI** admin arayüzü (Faz 7). ✅ yazılmış ve yeşil · 📋 ilgili fazda yazılacak.

## 1. Bölgeler

| #    | Senaryo                                                                                  | Beklenen                                       | Katman | Durum                               |
| ---- | ---------------------------------------------------------------------------------------- | ---------------------------------------------- | ------ | ----------------------------------- |
| B-01 | Kök ve alt bölge oluşturma                                                               | `path`/`depth` üst bölgeden hesaplanır         | D, DB  | ✅                                  |
| B-02 | `path` veya `depth` doğrudan güncelleme / elle verilen değer                             | Reddedilir (`42501`) / yok sayılır             | DB     | ✅                                  |
| B-03 | Bölgeyi başka üst bölgeye, köke taşıma                                                   | Tüm alt ağacın yolu aynı transaction'da güncel | D, DB  | ✅                                  |
| B-04 | Kendisinin veya kendi alt bölgesinin altına taşıma                                       | Döngü reddi (`23514`)                          | D, DB  | ✅                                  |
| B-05 | 7. seviye oluşturma; 2 seviyeli alt ağacı 5. seviyeye taşıma                             | Derinlik reddi (`23514`)                       | D, DB  | ✅                                  |
| B-06 | Olmayan üst bölge                                                                        | `23503`                                        | D, DB  | ✅                                  |
| B-07 | Varsayılan dilde adı olmadan bölge / adı silme / adı eksikken varsayılan dili değiştirme | `23514`                                        | DB     | ✅                                  |
| B-08 | Alt bölgesi veya villası olan bölgeyi silme                                              | `23503`; yaprak silinebilir                    | DB     | ✅                                  |
| B-09 | Aynı dilde aynı slug; geçersiz slug biçimi; farklı dilde aynı slug                       | `23505`; `23514`; izinli                       | D, DB  | ✅                                  |
| B-10 | Üst bölge araması                                                                        | Alt ağaçtaki tüm villalar, başka bölge yok     | DB     | ✅                                  |
| B-11 | Pasif üst bölgenin alt bölgesi                                                           | Etkin aktif değil                              | D, DB  | ✅                                  |
| B-12 | Eşzamanlı çapraz taşıma (A→B altına, B→A altına)                                         | Yalnız biri başarılı, ağaç geçerli             | DB     | ✅                                  |
| B-13 | Taşıma sonrası arama sonuçları, menü ve site haritası güncel                             | Önbellek geçersiz kılınır                      | API    | ✅ (önbellek sürümü) · 📋 public F8 |
| B-14 | `regions.manage` olmadan oluşturma/taşıma/silme                                          | `403`                                          | API    | ✅                                  |
| B-15 | Bölge slug'ı değişince eski URL                                                          | 301 yeni adrese                                | API    | ✅ (kayıt) · 📋 yönlendirme F8      |
| B-16 | Admin ağacında taşıma sonrası sıra ve görünüm                                            | Ağaç yeniden çizilir, hata alan bazında        | UI     | 📋 F7                               |

## 2. Yetkilendirme — etkin izin

| #    | Senaryo                                                   | Beklenen                                         | Katman | Durum |
| ---- | --------------------------------------------------------- | ------------------------------------------------ | ------ | ----- |
| Y-01 | Rolü olmayan kullanıcı                                    | Hiçbir izin (varsayılan ret)                     | D, DB  | ✅    |
| Y-02 | Super Admin                                               | Tüm izinler, katalogda sonradan eklenenler dahil | D, DB  | ✅    |
| Y-03 | Birden çok rol                                            | İzinlerin birleşimi                              | D, DB  | ✅    |
| Y-04 | Ek izin + kısıtlama aynı izinde                           | Kısıtlama kazanır                                | D, DB  | ✅    |
| Y-05 | Süresi dolmuş ek izin/kısıtlama                           | Yok sayılır                                      | D, DB  | ✅    |
| Y-06 | Pasif kullanıcı                                           | Hiçbir izin (Super Admin olsa bile)              | D, DB  | ✅    |
| Y-07 | Katalogda olmayan izin anahtarı                           | Yok sayılır / FK reddi                           | D, DB  | ✅    |
| Y-08 | Domain kataloğu ile DB `permissions` ve başlangıç rolleri | Birebir aynı                                     | DB     | ✅    |

## 3. Yetkilendirme — değişiklik kuralları (güvenlik)

| #    | Saldırı / hata senaryosu                                                   | Beklenen                                                                | Katman     | Durum |
| ---- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------- | ----- |
| Y-10 | İşlemi yapan bilinmeden yetki tablosuna yazma (API'de `actor` unutuldu)    | `42501`                                                                 | DB         | ✅    |
| Y-11 | `users.assign_roles` olmadan rol atama                                     | `42501` / `403`                                                         | D, DB, API | ✅    |
| Y-12 | Kendine rol veya ek izin verme                                             | `authz_self_modification`                                               | D, DB      | ✅    |
| Y-13 | Sahip olmadığı izni ek izin olarak verme                                   | `authz_escalation`                                                      | D, DB      | ✅    |
| Y-14 | Sahip olmadığı izni içeren rolü atama                                      | `authz_escalation`                                                      | D, DB      | ✅    |
| Y-15 | Kendinde olmayan izni bir role ekleme                                      | `authz_escalation`                                                      | D, DB      | ✅    |
| Y-16 | Admin'in Super Admin rolü ataması / kaldırması                             | `authz_super_admin_only`                                                | D, DB      | ✅    |
| Y-17 | Super Admin'e kısıtlama; kısıtlaması olana Super Admin atama               | `authz_deny_on_super_admin`                                             | D, DB      | ✅    |
| Y-18 | Super Admin rolünü düzenleme, silme, izin ekleme; ikinci `grants_all` rolü | `authz_protected_role` / `23505`                                        | D, DB      | ✅    |
| Y-19 | Kullanıcıya atanmış rolü silme                                             | `23503`                                                                 | DB         | ✅    |
| Y-20 | Son Super Admin: rol kaldırma (kurulum modunda bile), pasife alma, silme   | `authz_last_super_admin`                                                | DB         | ✅    |
| Y-21 | İki Super Admin eşzamanlı olarak birbirini düşürür                         | Yalnız biri başarılı                                                    | DB         | ✅    |
| Y-22 | Her yetki değişikliği                                                      | Denetim kaydı (işlemi yapan, önce/sonra)                                | DB         | ✅    |
| Y-23 | Rol izni değişir                                                           | O role sahip kullanıcıların `authz_version`'ı artar, diğerleri değişmez | DB         | ✅    |
| Y-24 | İzin değişikliği sonrası açık oturumla istek                               | Yeni izinler hemen geçerli                                              | API        | ✅    |
| Y-25 | İzin bildirmeyen rota                                                      | Test başarısız (rota tarama)                                            | API        | ✅    |
| Y-26 | Arayüzde gizli butonun API ucunu doğrudan çağırma                          | `403`                                                                   | API        | ✅    |
| Y-27 | `guests.view_pii` olmadan rezervasyon/talep detayı, liste, dışa aktarım    | Kimlik, telefon, e-posta maskeli                                        | API        | 📋 F5 |
| Y-28 | Rol/izin yönetimi istekleri CSRF korumasız                                 | Reddedilir (403)                                                        | API        | ✅    |
| Y-29 | Yetki değişikliği uçlarında kaba kuvvet / otomasyon                        | Rate limit                                                              | API        | ✅    |
| Y-30 | `/me` yanıtı                                                               | Yalnız etkin izinler; başka kullanıcının bilgisi yok                    | API        | ✅    |
| Y-31 | Kurulum CLI'ı ilk Super Admin'i oluşturur; ikinci çalıştırmada             | Mevcut Super Admin varsa reddeder                                       | API (CLI)  | ✅    |

## 4. Diğer güvenlik senaryoları (bu fazda değişenler)

| #    | Senaryo                                                  | Beklenen              | Katman | Durum |
| ---- | -------------------------------------------------------- | --------------------- | ------ | ----- |
| G-01 | Rezervasyon kodunu dışarıdan verme / sonradan değiştirme | Yok sayılır / `42501` | DB     | ✅    |
| G-02 | İkinci site ayarı satırı                                 | Reddedilir            | DB     | ✅    |
| G-03 | Veritabanında `SECURITY DEFINER` fonksiyon               | Yok                   | DB     | ✅    |
| G-04 | Denetim kaydını güncelleme/silme (saklama işi dışında)   | `42501`               | DB     | ✅    |

## 5. Kimlik doğrulama ve oturum (Faz 3)

| #    | Senaryo                                                                       | Beklenen                                                   | Katman  | Durum                  |
| ---- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- | ------- | ---------------------- |
| K-01 | Şifre adımından sonra, 2FA tamamlanmadan korumalı uç                          | 401; yalnız doğrulama çerezi var                           | API     | ✅                     |
| K-02 | 2FA'sı kurulu olmayan kullanıcı girişi                                        | Yalnız kurulum adımı; kurulmadan oturum yok                | API     | ✅                     |
| K-03 | Yanlış şifre ve kayıtlı olmayan e-posta                                       | Aynı durum ve mesaj; sahte hash ile benzer süre            | API     | ✅                     |
| K-04 | Aynı e-postaya 11 deneme                                                      | 429 + `Retry-After`                                        | API     | ✅                     |
| K-05 | Art arda 10 hatalı şifre                                                      | 30 dk kilit; doğru şifre de 429; süre sonunda açılır       | API, DB | ✅                     |
| K-06 | Aynı TOTP kodu ikinci kez (eşzamanlı dahil)                                   | Reddedilir (adım atomik tüketilir)                         | API, DB | ✅                     |
| K-07 | 5 hatalı 2FA kodu                                                             | Doğrulama düşer; 2FA 15 dk kilitli                         | API     | ✅                     |
| K-08 | Kurtarma kodu ikinci kez                                                      | Reddedilir; kalan kod sayısı döner                         | API     | ✅                     |
| K-09 | Doğrulama kaydı süresi dolmuş                                                 | 401 "süresi doldu"                                         | API     | ✅                     |
| K-10 | Oturum çerezi öznitelikleri; yanıtta/DB'de düz token                          | `__Host-`, HttpOnly, Secure, Strict; DB'de hash            | API     | ✅                     |
| K-11 | 15 dk sonra token yenileme; eski token 60 sn sonra tekrar                     | Yenilenir; sonra tüm aile kapanır + denetim kaydı          | API     | ✅                     |
| K-12 | 2 saat hareketsizlik; "beni hatırla" mutlak süresi                            | Oturum düşer                                               | API     | ✅                     |
| K-13 | Çıkış sonrası aynı çerez                                                      | 401                                                        | API     | ✅                     |
| K-14 | Pasife alınan kullanıcının açık oturumu                                       | Bir sonraki istekte 401                                    | API, DB | ✅                     |
| K-15 | Şifre değişikliği                                                             | Diğer oturumlar kapanır, bu cihaz açık; bildirim e-postası | API, DB | ✅                     |
| K-16 | Şifre sıfırlama: kayıtlı/kayıtsız e-posta, tek kullanım, süre aşımı, politika | Hep 202; bağlantı bir kez ve 1 saat geçerli                | API     | ✅                     |
| K-17 | Super Admin "şifremi unuttum"                                                 | Bağlantı yerine bilgilendirme; DB de reddeder              | API, DB | ✅                     |
| K-18 | Kendi oturumlarını listeleme/kapatma; başkasının oturumu                      | Kapatılır; başkasınınki 404                                | API     | ✅                     |
| K-19 | Kurtarma kodu yenileme güncel kod ister; eski kodlar geçersiz                 | ✅                                                         | API     | ✅                     |
| K-20 | Yanıtlarda ve denetim kaydında şifre, hash, token, 2FA secret                 | Hiç bulunmaz                                               | API, DB | ✅                     |
| K-21 | 2FA kodu RFC 6238 test vektörleri; ±1 adım; base32; AES-GCM bozulma tespiti   | ✅                                                         | Birim   | ✅                     |
| K-22 | Hesap/2FA/şifre değişikliğinde yetki sürümü artışı ve oturum kapanması        | ✅                                                         | DB      | ✅                     |
| K-23 | Redis erişilemez                                                              | Giriş ve admin uçları hata verir (fail-closed)             | API     | 📋 F9 (yük/kaos testi) |

## 6. Katalog, villa, görsel, fiyat (Faz 4)

| #    | Senaryo                                                                     | Beklenen                                                 | Katman      | Durum |
| ---- | --------------------------------------------------------------------------- | -------------------------------------------------------- | ----------- | ----- |
| V-01 | Varsayılan dil olmadan villa/bölge/katalog kaydı; kapalı dil                | 400 alan bazlı                                           | API         | ✅    |
| V-02 | Villa belgesinde geçersiz referans (bölge, özellik…)                        | 400; hiçbir alan kaydedilmez (tek transaction)           | API         | ✅    |
| V-03 | İki kullanıcı aynı villayı eski revizyonla kaydeder                         | İkincisi 409; ilk değişiklik korunur                     | API         | ✅    |
| V-04 | Başka kaydın slug'ı elle verilir                                            | 409 alan bazlı; otomatik slug'da -2 eklenir              | API         | ✅    |
| V-05 | Slug değişir / eski slug'a dönülür                                          | 301 yönlendirme eklenir / kaldırılır                     | API         | ✅    |
| V-06 | Editör komisyonu veya mülk sahibini değiştirir                              | 403 alan bazlı                                           | API         | ✅    |
| V-07 | Eksik villayı yayınlama; Editör yayınlama                                   | 409 + eksik listesi; 403                                 | domain, API | ✅    |
| V-08 | Yayındaki villanın varsayılan dil çevirisini kaldırma                       | Reddedilir                                               | API, DB     | ✅    |
| V-09 | Soft delete: liste, düzenleme, fiyat girişi, geri yükleme                   | Listeden çıkar; yazma 404; geri yüklenince taslak        | API, DB     | ✅    |
| V-10 | Gizli bağlantı: DB'de düz token, yeniden üretim                             | Yalnız hash; eski token geçersiz                         | API         | ✅    |
| V-11 | Bölge filtresi alt bölgeleri kapsar; Türkçe karaktersiz arama               | ✅                                                       | API         | ✅    |
| R-01 | Bölge taşıma: döngü, 6 seviye, olmayan hedef; kardeş sıralaması eksik liste | 409 / 409 / 400 / 409                                    | API, DB     | ✅    |
| R-02 | Alt bölgesi veya (silinmiş dahil) villası olan bölgeyi silme                | 409                                                      | API, DB     | ✅    |
| C-01 | Kullanımdaki tip/özellik silme; sıralama eksik liste                        | 409                                                      | API         | ✅    |
| C-02 | Geçersiz IBAN; DB'de düz IBAN; listede açık IBAN; denetimde açık IBAN       | 400; yok; maskeli; maskeli. Açık görüntüleme denetlenir  | API, DB     | ✅    |
| C-03 | Editör/Görüntüleyici mülk sahiplerine erişim                                | 403                                                      | API         | ✅    |
| M-01 | Görsel olmayan dosya `image/jpeg` diye yüklenir                             | 400, kayıt `failed`, ham dosya silinir, denetim kaydı    | API         | ✅    |
| M-02 | SVG, 26 MB, 500 px, yüklenmeden tamamlama, Görüntüleyici yükleme            | 400 / 400 / 400 / 409 / 403                              | API         | ✅    |
| M-03 | Yayımlanan WebP'de EXIF/GPS                                                 | Yok                                                      | API         | ✅    |
| M-04 | İmzalı yüklemede farklı tip veya boyut                                      | Depo reddeder (imzalı başlık)                            | birim       | ✅    |
| M-05 | Görsel silme: depo dosyaları, kapak devri; depo erişilemez                  | Silinir; sıradaki kapak; kuyrukta kalır ve sonra silinir | API, DB     | ✅    |
| M-06 | Yayındaki villanın son görseli; 80 görsel sınırı                            | 409 / 409                                                | API         | ✅    |
| M-07 | Editör görsel silme; Super Admin rolle izin verince                         | 403; sonra 204 (KRR-21)                                  | API         | ✅    |
| M-08 | Filigran açık                                                               | Her boyutta seçilen köşede                               | API         | ✅    |
| P-01 | Strict modda çakışan dönem; uç uca dönem                                    | 409 + çakışan dönem; kabul                               | API, DB     | ✅    |
| P-02 | Overwrite ortaya/sınıra yazma                                               | Bölünür/kırpılır; aralık dışı fiyat değişmez             | domain, API | ✅    |
| P-03 | Eksik gece raporu; temizleme                                                | Fiyatsız geceler aralık olarak                           | domain, API | ✅    |
| P-04 | Ters aralık, 30 Şubat, 0 tutar, 2 yıldan uzun dönem                         | 400                                                      | API         | ✅    |
| P-05 | Üç eşzamanlı overwrite                                                      | Hepsi uygulanır, sonuç çakışmasız ve eksiksiz            | API, DB     | ✅    |
| P-06 | Editör fiyat girişi; yalnız `prices.create` ile overwrite                   | 403 / 403                                                | API         | ✅    |
| E-01 | Yanlış şifreleme anahtarıyla açılış                                         | Durdurulur (parmak izi)                                  | API, DB     | ✅    |
| E-02 | Anahtar değişimi: önceki anahtar olmadan; ile; tekrar                       | Başlamaz; tümü yeni anahtarda; 0 iş                      | CLI, DB     | ✅    |
| E-03 | Anahtar kaybı son çare temizliği                                            | 2FA sıfırlanır, oturumlar kapanır, IBAN boşalır          | CLI, DB     | ✅    |
| E-04 | Şifreli kolon listesi şemayla eşleşir                                       | ✅                                                       | DB          | ✅    |

## 7. Takvim, rezervasyon, ödeme (Faz 5)

| #     | Senaryo                                                                     | Beklenen                                                      | Katman          | Durum |
| ----- | --------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------- | ----- |
| RS-01 | Aynı tarihlere ikinci rezervasyon; uç uca; sahip bloğu üzerine              | 409 / kabul / 409                                             | API, DB         | ✅    |
| RS-02 | 6 eşzamanlı admin, 5 eşzamanlı public talep aynı tarihlere                  | Tam 1 kayıt, diğerleri 409, tek blok                          | API, DB         | ✅    |
| RS-03 | Ret/iptal → takvim; yeniden açma takvim doluysa                             | Aynı transaction'da açılır / 409                              | API, DB         | ✅    |
| RS-04 | Ret/iptal gerekçesiz                                                        | 400                                                           | API             | ✅    |
| RS-05 | Aktif harici olayla çakışan rezervasyon/sahip bloğu; olay pasifleşince      | 409 / kabul                                                   | API, DB         | ✅    |
| RS-06 | Mevcut rezervasyon üzerine sonradan harici olay                             | Takvimde `conflicts`; onay engellenmez; tarih değişikliği 409 | API, DB         | ✅    |
| RS-07 | Kaynak kapat/aç; elle kapatılan olay                                        | Elle kapatılan geri gelmez                                    | API             | ✅    |
| RS-08 | TRY ve EUR kuruş snapshot; sonradan kur değişimi                            | Tam kuruş; değişmez                                           | domain, API     | ✅    |
| RS-09 | Kur tanımsız; fiyatsız gece; azami gece aşımı                               | 409 / 409 / 400                                               | API             | ✅    |
| RS-10 | Min. konaklama ihlali: admin; admin bilerek aşar; public                    | 400 / kayıt + denetim / 400                                   | API             | ✅    |
| RS-11 | Geçersiz telefon, kimlik, kapasite aşımı                                    | 400; takvim değişmez                                          | API             | ✅    |
| RS-12 | Ödemesiz onay; RM onay/tahsilat; Finans ödeme onayı                         | 409 / 403 / tek işlemde tahsilat + onay + link ödendi + mail  | API, DB         | ✅    |
| RS-13 | Ödeme onayında hata                                                         | Hiçbir adım uygulanmaz                                        | API             | ✅    |
| RS-14 | İade > alınan; onaylıda tek tahsilatı void; ikinci void                     | 409 / 409 / 409                                               | domain, API, DB | ✅    |
| RS-15 | Depozito: alınmadan iade; iade + kesinti > alınan                           | 409 / 409                                                     | domain, API, DB | ✅    |
| RS-16 | Defter satırı silme/değiştirme; tutar alanına doğrudan yazma                | DB reddeder                                                   | DB              | ✅    |
| RS-17 | 8 eşzamanlı tahsilat                                                        | Toplam kaybolmaz, kilitlenme yok                              | DB              | ✅    |
| RS-18 | Onaylı rezervasyon iptali                                                   | Takvim açılır, iptal maili kuyrukta; iade defterden           | API             | ✅    |
| RS-19 | Eski revizyonla düzenleme; tarih değişikliği                                | 409 / yeniden fiyat + blok taşınır                            | API             | ✅    |
| RS-20 | Finans/Görüntüleyici kişisel veri; adla arama; kimlik görüntüleme           | Maskeli; sonuç yok; 403 (RM: açık + denetim)                  | API             | ✅    |
| RS-21 | Görüntüleyici/Editör rezervasyon/blok yazma; RM/Finans kur girişi           | 403                                                           | API             | ✅    |
| RS-22 | Public: pasif villa; doluluk yanıtında kişisel veri; istemci tutar gönderir | 404 / yok / yok sayılır                                       | API             | ✅    |
| RS-23 | Public: koşul onayı yok, bot tuzağı dolu, geçmiş tarih                      | 400                                                           | API             | ✅    |
| RS-24 | Public: aynı telefondan 4. talep                                            | 429                                                           | API             | ✅    |

## 8. Zamanlanmış işler, mail ve entegrasyonlar (Faz 6)

| #     | Senaryo                                                                                           | Beklenen                                                             | Katman               | Durum      |
| ----- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------- | ---------- |
| EX-01 | KRR-22: public talep 47. saat / 48. saat                                                          | Dokunulmaz / ret + takvim açılır + mail + denetim + gerekçeli geçmiş | domain, API, DB      | ✅         |
| EX-02 | İş ikinci kez çalışır; iki kopya aynı anda; kilitsiz iki çağrı                                    | Tekrar işlem yok; tek mail                                           | API, DB              | ✅         |
| EX-03 | Admin kaydı, ödemesi alınmış talep, onaylı talep                                                  | Etkilenmez                                                           | API                  | ✅         |
| EX-04 | Süre uzatma: geçmiş, mevcuttan önce, > 30 gün, gerekçesiz, yetkisiz, reddedilmiş talep            | 400 / 400 / 400 / 400 / 403 / 409; geçerli uzatma denetlenir         | domain, API          | ✅         |
| EX-05 | Yeniden açılan talep                                                                              | Süre kaldırılır, otomatik ret yok                                    | API                  | ✅         |
| EX-06 | Otomatik süre yalnız public talepte (DB)                                                          | Admin kaydında reddedilir                                            | DB                   | ✅         |
| J-01  | İş hatası mesajında sır                                                                           | DB'ye yalnız kod                                                     | API                  | ✅         |
| J-02  | Aynı iş iki kez başlatılır                                                                        | İkincisi "atlandı"                                                   | API, DB              | ✅         |
| S-01  | Özel/loopback/metadata/IPv6-eşlemeli adresler, http, port, kullanıcı bilgisi                      | Reddedilir                                                           | birim                | ✅         |
| S-02  | Ad iç adrese çözülür (rebinding)                                                                  | Bağlantı kurulmaz                                                    | birim (gerçek soket) | ✅         |
| S-03  | iCal kaynağı iç IP                                                                                | Senkron reddedilir, kayıt değişmez                                   | API                  | ✅         |
| M-01  | Misafir adında HTML; javascript: bağlantı                                                         | Kaçışlı; bağlantı girmez                                             | birim, API           | ✅         |
| M-02  | Geçici sağlayıcı hatası; kalıcı hata; yeniden deneme                                              | Artan bekleme; bırakılır; admin yeniden kuyruğa alır                 | API                  | ✅         |
| M-03  | Üç gönderici aynı anda                                                                            | Her mail bir kez (idempotency anahtarı tekil)                        | API, DB              | ✅         |
| M-04  | Davet bağlantısı gönderildikten sonra                                                             | Yük silinmiş                                                         | API                  | ✅         |
| M-05  | Paylaşım bağlantısı                                                                               | Mailde ham, DB'de hash; iptal edilince 404                           | API                  | ✅         |
| I-01  | iCal: ekleme, güncelleme, kaybolan, geçmiş, iptal, tekrar UID, tarih kayması                      | Doğru senkron                                                        | birim, API           | ✅         |
| I-02  | iCal: 500, hata sayfası                                                                           | Olaylar değişmez, hata kodu kaynağa                                  | API                  | ✅         |
| I-03  | Elle kapatılan olay; kaynak kapat/aç                                                              | Kapalı kalır                                                         | API                  | ✅         |
| T-01  | TCMB: ilk/aynı kur; %20 sapma; bozuk XML; XML varlık                                              | Yazılır/geçmiş şişmez; uygulanmaz; değişmez; işlenmez                | birim, API           | ✅         |
| K-01  | Kiraligim bağlama + snapshot; iCal uçlarından değişiklik                                          | Doluluk yazılır; 409                                                 | API                  | kaldırıldı |
| K-02  | Webhook: geçerli, yanlış imza, eski zaman, olay kimliği uyuşmaz, tekrar olay                      | 204 / 401 / 401 / 400 / tetiklemez                                   | API                  | ✅         |
| K-03  | Değişiklik uygulama (idempotent); cursor süresi doldu; bağlantı kesme                             | Aralık kuralı; yeniden snapshot; doluluk kalkar                      | birim, API           | ✅         |
| KT-01 | KTB: geçerli, bulunamadı, desteklenmeyen biçim, 403                                               | Durum makinesi; tarama durur, işlenmeyen değişmez                    | domain, birim, API   | ✅         |
| G-01  | Kısa boşluk yeniden hesap                                                                         | 2–6 gece aralıkları                                                  | API                  | ✅         |
| R-01  | Saklama temizliği; denetim kaydının bayraksız silinmesi                                           | Yalnız süresi dolanlar; reddedilir                                   | API, DB              | ✅         |
| Q-01  | Teklif/mesaj: bot tuzağı, ters tarih, iletişimsiz mesaj, yönetici bildirimi, maskeli liste, yetki | 400 / 400 / 400 / kuyrukta / maskeli / 403                           | API                  | ✅         |
| E-01  | Üretimde bellek mail taşıyıcısı; anahtarsız Resend; geçersiz bildirim adresi                      | Açılış reddedilir                                                    | birim                | ✅         |

## 9. Admin paneli (Faz 7)

Bileşen testleri: `apps/admin/test/screens.test.tsx` (jsdom, gerçek router, sahte ağ). E2E: `apps/admin/e2e/*.spec.ts`
(Playwright; gerçek API + tek kullanımlık veritabanı; `pnpm --filter @villa/admin e2e`).

| #     | Senaryo                                                                                | Beklenen                                                        | Katman  | Durum |
| ----- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------- | ----- |
| UI-01 | Oturum yok / `/me` 500                                                                 | Giriş sayfasına dönüş adresiyle (döngüsüz) / hata + tekrar dene | UI      | ✅    |
| UI-02 | Gerçek giriş: şifre + TOTP                                                             | Panel açılır; oturum çerezi HttpOnly                            | E2E     | ✅    |
| UI-03 | İzinsiz modül: menü, doğrudan adres, arayüz atlanıp API çağrısı                        | Gizli / "yetkiniz yok" ve sorgu yok / 403                       | UI, E2E | ✅    |
| UI-04 | Arayüz izin verse de API 403                                                           | Yetkisiz durumu                                                 | UI      | ✅    |
| UI-05 | Yükleniyor, boş, hata→tekrar dene, bulunamadı (silinmiş kayıt bağlantısı)              | Doğru durum ekranı                                              | UI      | ✅    |
| UI-06 | Rezervasyon oluştur (canlı fiyat) → ödeme onayı → iptal (gerekçe zorunlu) → denetim    | Durumlar ve denetim kaydı                                       | E2E     | ✅    |
| UI-07 | Çakışan tarihe rezervasyon                                                             | API reddeder, form sayfasında hata                              | E2E     | ✅    |
| UI-08 | İki yönetici aynı anda ayar kaydeder                                                   | İkinci 409 + güncel veriyi yükle; tekrar kaydedebilir           | UI, E2E | ✅    |
| UI-09 | Alan doğrulama hatası                                                                  | İlgili alanın altında                                           | UI      | ✅    |
| UI-10 | Manuel kur gir / TCMB'ye dön; TCMB kuru yokken dönüş                                   | "Manuel" rozeti, denetim / DELETE çağrısı / buton kapalı        | UI, E2E | ✅    |
| UI-11 | Görev listesi (başarısız, hiç çalışmamış), elle başlatma; mail yeniden deneme 409      | Durumlar; izinsiz buton yok; hata mesajı                        | UI      | ✅    |
| UI-12 | Okunmamış mesaj açılınca                                                               | Bir kez okundu işaretlenir                                      | UI      | ✅    |
| UI-13 | Finans: filtre, yalnız iptalde kalan tutar olan aralık, CSV                            | Aralık API'ye; boş sayılmaz; dosya iner                         | UI, E2E | ✅    |
| UI-14 | Kişisel veri izni olmayan rol                                                          | Misafir adı/telefonu açık görünmez                              | E2E     | ✅    |
| UI-15 | Mobil (Pixel 7): çekmece menü, kart tablolar, diyalog ekrana sığar, yatay kaydırma yok | Kullanılabilir                                                  | E2E     | ✅    |
| A7-01 | Kur kaynağı: TCMB işi manuel kuru ezmez; kaldırınca TCMB'ye döner; TCMB yokken 409     | Denetim `exchange_rate.manual_set/removed`                      | API     | ✅    |
| A7-02 | Ayarlar: eşzamanlı kayıt 409, kapalı dil varsayılan olamaz                             | 409                                                             | API     | ✅    |
| A7-03 | Ödeme: IBAN doğrulama, izne göre maskeleme, kullanılan yöntem silinemez                | 400 / maskeli / 409                                             | API     | ✅    |
| A7-04 | Panel özeti bölümleri izne göre; finans toplamları ve CSV formül kaçışı                | Yetkisiz bölüm `null`                                           | API     | ✅    |
| A7-05 | Tekil teklif/mesaj ucu: maskeleme, yetki, 404                                          | Aynı kurallar                                                   | API     | ✅    |

## 10. İçerik yönetimi ve public site (Faz 8)

API: `apps/api/test/admin/faz8.test.ts` (gerçek veritabanı + Redis). Admin bileşen testleri:
`apps/admin/test/content.test.tsx`. Site birim testleri: `apps/web/test/load.test.ts`. E2E: `apps/admin/e2e/content.spec.ts`
(admin → public site) ve `apps/web/e2e/*.spec.ts` (Playwright; masaüstü ve mobil; `e2e/run.sh` API, panel ve siteyi
tek kullanımlık veritabanıyla kurar).

| #      | Senaryo                                                                                                                | Beklenen                                                          | Katman                 | Durum |
| ------ | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------- | ----- |
| C8-01  | Site görseli: amaç izni, küçük görsel, yanlış amaçlı varlığı bağlama, değiştirince eskisinin silinmesi                 | 403 / 400 / 400 / silme kuyruğunda                                | API                    | ✅    |
| C8-02  | Hiçbir kayda bağlanmamış eski varlık; bağlı varlık                                                                     | Temizlik işi siler / dokunmaz; kuyruk boşaltılır                  | API                    | ✅    |
| C8-03  | Editör: taslak oluşturur; yayınlayamaz, yayındakini silemez; Görüntüleyici yazamaz                                     | 201 / 403 / 403 / 403; arayüzde kutu kapalı, buton yok            | API, UI, E2E           | ✅    |
| C8-04  | Zararlı HTML (`<script>`, `javascript:` bağlantı, olay öznitelikleri)                                                  | Kayıtta temizlenir; sitede yok                                    | API, E2E               | ✅    |
| C8-05  | Ayrılmış (`blog`, `villa` …) ve çakışan slug                                                                           | 400, ilgili dil sekmesinde alan hatası                            | API, UI, E2E           | ✅    |
| C8-06  | Slug değişir → eski adres; kayıt silinir                                                                               | 301 yeni adrese / yönlendirmeler silinir, 404                     | API, E2E               | ✅    |
| C8-07  | Eşzamanlı düzenleme                                                                                                    | 409 + "güncel hâli yükle"; okunan sürüm gönderilir                | API, UI                | ✅    |
| C8-08  | Kapalı dilin çevirisi kayıtta; dil listesi yüklenmeden kaydet                                                          | Korunur / buton kapalı                                            | API, UI                | ✅    |
| C8-09  | Blog: planlı yazı, pasif kategori, kategori filtresi, ilgili yazılar; admin arama/filtre/sıralama/toplam               | Planlı yazı tarihine kadar görünmez; doğru toplam                 | API, E2E               | ✅    |
| C8-10  | Menü: güvenli `href`, iki seviye, yayında olmayan hedef, kaynak silinince, sıralama                                    | 400 / 400 / gizli / öğe kalkar / tam liste şartı                  | API, UI                | ✅    |
| C8-11  | Villa sayfası: taslak/silinmiş/pasif bölge; iç bilgi sızıntısı (gerçek ad, komisyon, sahip)                            | 404; yanıtta yok                                                  | API, E2E               | ✅    |
| C8-12  | Gizli villa bağlantısı: taslak villa açılır; yenilenince eski token; yanlış token                                      | 200 noindex + no-store / 404 / 404                                | API, E2E               | ✅    |
| C8-13  | Paylaşım listesi: rol, yalnız yayındaki villalar, admin sırası, iptal ve süre dolumu; bağlantı bir kez görünür         | 403 Görüntüleyiciye / taslak yok / 404                            | API, UI, E2E           | ✅    |
| C8-14  | Rezervasyon kontrol: token adres parçasında; voucher; geçersiz token                                                   | Token sunucu isteğinde yok; voucher görünür; hata mesajı          | E2E                    | ✅    |
| C8-15  | Sitemap/robots: taslak, `noindex`, tokenlı yollar; hreflang                                                            | Girmez; yalnız çevirisi olan diller                               | API, E2E               | ✅    |
| C8-16  | API erişilemez / 5xx; bulunamayan sayfa; `?page=1`; aralık dışı sayfa                                                  | 503 (önbelleksiz) / 404 noindex / 301 kanonik / 404               | birim, E2E             | ✅    |
| C8-17  | Güvenlik başlıkları: CSP (`unsafe-inline` yok, ihlal yok), çerçeveleme yasak, nosniff; içerik sayfasında JS            | Var / betik yok                                                   | E2E                    | ✅    |
| C8-18  | Villa listesi gerçek toplam ve sayfalama; seçim kutularında 100'den fazla villa                                        | Toplam doğru; `/villas/options` tümü                              | API, UI, E2E           | ✅    |
| C8-19  | Mobil: site menüsü ve sayfalar; panel içerik ekranları yatay taşmaz                                                    | Kullanılabilir                                                    | E2E                    | ✅    |
| S8-01  | Arama: yalnız yayındaki villalar; bölge alt ağacı, tip, özellik, havuz, kişi, yatak odası                              | Doğru küme; taslak/iç başlık yok                                  | API                    | ✅    |
| S8-02  | Arama tarihi: dolu takvim, minimum konaklama, boş gün kuralı, fiyatsız gece                                            | Elenir (rezervasyonla aynı kural)                                 | domain, API            | ✅    |
| S8-03  | Aramadaki toplam = teklif ucunun konaklama + temizlik tutarı                                                           | Birebir aynı                                                      | API                    | ✅    |
| S8-04  | Fiyat aralığı, ters aralık, sıralamalar; fiyatsız villa fiyat sıralamasında sonda; kur tanımsız                        | Doğru sıra; tahmini kur yok                                       | domain, API            | ✅    |
| S8-05  | Geçersiz parametre, tek tarih, geçmiş tarih, azami gece aşımı                                                          | 400 yok; filtre yok sayılır; tarih hatası mesajı                  | API, birim             | ✅    |
| S8-06  | Boş alanlı form adresi; tarihli/tarihsiz önbellek; filtreli sayfada noindex                                            | 302 kanonik / no-store vs 60 sn / noindex                         | birim                  | ✅    |
| S8-07  | Kartlarda ve villa detayında "gecelik en düşük" fiyat (TRY)                                                            | Geçmiş dönem sayılmaz                                             | domain, API            | ✅    |
| T8-01  | Takvim seçimi: dolu gece, geçmiş, azami gece, minimum, boşluk doldurma istisnası, boş gün kuralı, fiyatsız gece        | Domain kararıyla birebir (evaluateStayRules ile tutarlılık testi) | domain, birim          | ✅    |
| T8-02  | Takvim verisi: dolu aralık, fiyatsız geceler, kurallar; kim/neden sızmaz; pasif villa                                  | Doğru veri / 404                                                  | API                    | ✅    |
| T8-03  | Teklif: sezon geçişi, indirimli gece, temizlik ayrı (7+ gecede düşer), depozito ayrı, havuz ısıtma ek ücreti           | Döküm ve toplamlar doğru                                          | API                    | ✅    |
| T8-04  | Teklif: dolu, minimum, boş gün, kapasite, fiyatsız gece, ısıtma sunulmayan tarih                                       | `bookable: false`, neden; TUTAR YOK                               | API, bileşen           | ✅    |
| T8-05  | Teklif sonrası fiyat değişir → talep                                                                                   | Talep yeni (sunucu) fiyatıyla; tarih artık dolu                   | API                    | ✅    |
| T8-06  | Ada: aramadan gelen tarih, takvimden seçim, minimum uyarısı, kişi/tarih değişince yeni teklif, istemci tutar göndermez | Doğru istekler ve görünüm                                         | bileşen, tarayıcı      | ✅    |
| T8-07  | Ada: yüklenme, takvim hatası + tekrar, teklif hatası, hız sınırı, uygun değil (CTA kapalı)                             | Anlaşılır durum                                                   | bileşen                | ✅    |
| T8-08  | Klavye (oklar, PageUp/Down, Enter), ARIA ızgarası, mobilde tek ay; CSP ihlali yok                                      | Kullanılabilir                                                    | bileşen, tarayıcı      | ✅    |
| T8-09  | Talep sayfası: sunucu teklifi, IP iletimi, önbelleksiz + noindex, geçersiz/taslak villa 404                            | Doğru                                                             | birim, tarayıcı        | ✅    |
| R8-01  | Başarılı talep: bekleyen kayıt, ödenen 0, tutar = teklif, voucher bağlantısı, mail, denetimde onaylar                  | Doğru                                                             | API, tarayıcı          | ✅    |
| R8-02  | Hatalı talep: e-posta yok/geçersiz, aydınlatma/koşul onayı yok, ad, telefon, kapasite, minimum gece, bot tuzağı        | 400 + alan; kayıt/blok yok                                        | API, bileşen           | ✅    |
| R8-03  | Dolu tarihe talep                                                                                                      | 409; kayıt yok                                                    | API, bileşen           | ✅    |
| R8-04  | Mükerrer: aynı anahtar sıralı / eşzamanlı; başka içerikle; başarısızdan sonra tekrar; çift tıklama                     | Tek kayıt; aynı kod; 409/400; tek istek                           | API, bileşen, tarayıcı | ✅    |
| R8-05  | Fiyat değişti                                                                                                          | 409, kayıt yok; yeni teklif gösterilir; aynı anahtarla onay       | API, bileşen           | ✅    |
| R8-06  | Yasal sayfa seçili değil / yayında değil; ayarlarda olmayan sayfa; gönderilmeyen alan değişmez                         | 409 / 400 / korunur                                               | API, bileşen           | ✅    |
| R8-07  | Form: zorunlu alanlar, odak ilk hatalı alanda, ödeme alınmadığı bilgisi, mobilde taşma yok, CSP ihlali yok             | Kullanılabilir                                                    | bileşen, tarayıcı      | ✅    |
| LS-01  | Yerel depo: imzalı PUT → tamamla → WebP diskte, açık adresten okunur; dosya API yeniden başlasa da kalır               | 200; 4 boyut WebP; orijinal yalnız kapalı klasörde                | API (gerçek DB), birim | ✅    |
| LS-02  | Yerel depo: bozuk/yabancı imza, süre dolmuş, farklı tip/boyut, açık kovaya yükleme denemesi                            | 403 / reddedilir; dosya oluşmaz                                   | birim, API             | ✅    |
| LS-03  | Yerel depo: `..`, kodlanmış yol, mutlak yol, `.meta.json`/`.tmp`, kapalı kova okuma; site `/media` köprüsü             | 404; API'ye gitmez                                                | birim, site            | ✅    |
| LS-04  | `local` üretimde, memory sürücüsünde tarayıcı yüklemesi; local/memory'de yerel uçlar                                   | açılış reddi / 409 yarım kayıt yok / uç yok                       | env, API               | ✅    |
| LS-05  | Admin: depoya gönderilemeyen dosya, yarım kalmış yükleme (otomatik silinmez), taslak uyarısı her sekmede               | Anlaşılır mesaj; villa taslakta kalır bilgisi                     | bileşen                | ✅    |
| F85-01 | İletişim/teklif: KVKK onayı ve (teklifte) e-posta zorunlu; geçmiş/ters tarih, bütçe sırası, telefon, dil; bot tuzağı   | 400, kayıt yok                                                    | API, bileşen           | ✅    |
| F85-02 | Hatalı istek ve tekrar gönderim limit tüketmez; geçerli 5 talepten sonra 429                                           | Gerçek misafirin hakkı korunur                                    | API                    | ✅    |
| F85-03 | Aynı anahtar + aynı içerik → aynı kayıt (yeni kayıt/mail yok); eşzamanlı → tek kayıt; farklı içerik 400                | Mükerrer kayıt yok                                                | API                    | ✅    |
| F85-04 | KVKK sayfası seçili/yayında değil                                                                                      | 409, kayıt yok, limit tüketilmez; sitede form yerine bilgi        | API, site              | ✅    |
| F85-05 | Misafir maili kendi dilinde, yalnız kendi bilgileri, HTML kaçışlı; e-postasız iletişimde misafir maili yok             | Sızıntı yok                                                       | API                    | ✅    |
| F85-06 | Migration 0007 mevcut kayıtlarla: satırlar ve eski alanlar aynı; geçersiz dil reddedilir; tekrar çalıştırma güvenli    | Veri korunur                                                      | geçici veritabanı      | ✅    |
| F85-07 | Formlar: odak ilk hatalı alanda, sunucu hatası alana, çift tıklamada tek istek, başarıda form kapanır; mobil, CSP      | Kullanılabilir                                                    | bileşen, tarayıcı      | ✅    |
| C8-20  | Görsel yükleme gerçek depolama ile (R2)                                                                                | Panelden yükle → sitede gör                                       | Canlı (CL-12)          | 📋    |
