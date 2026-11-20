# Test ve Güvenlik Senaryoları

Bölge ağacı ve yetkilendirme için senaryo kataloğu. Her senaryo bir katmana bağlıdır:
**D** domain (saf fonksiyon), **DB** veritabanı entegrasyonu, **API** HTTP uçları (Faz 3–5),
**UI** admin arayüzü (Faz 7). ✅ yazılmış ve yeşil · 📋 ilgili fazda yazılacak.

## 1. Bölgeler

| #    | Senaryo                                                                                  | Beklenen                                       | Katman | Durum |
| ---- | ---------------------------------------------------------------------------------------- | ---------------------------------------------- | ------ | ----- |
| B-01 | Kök ve alt bölge oluşturma                                                               | `path`/`depth` üst bölgeden hesaplanır         | D, DB  | ✅    |
| B-02 | `path` veya `depth` doğrudan güncelleme / elle verilen değer                             | Reddedilir (`42501`) / yok sayılır             | DB     | ✅    |
| B-03 | Bölgeyi başka üst bölgeye, köke taşıma                                                   | Tüm alt ağacın yolu aynı transaction'da güncel | D, DB  | ✅    |
| B-04 | Kendisinin veya kendi alt bölgesinin altına taşıma                                       | Döngü reddi (`23514`)                          | D, DB  | ✅    |
| B-05 | 7. seviye oluşturma; 2 seviyeli alt ağacı 5. seviyeye taşıma                             | Derinlik reddi (`23514`)                       | D, DB  | ✅    |
| B-06 | Olmayan üst bölge                                                                        | `23503`                                        | D, DB  | ✅    |
| B-07 | Varsayılan dilde adı olmadan bölge / adı silme / adı eksikken varsayılan dili değiştirme | `23514`                                        | DB     | ✅    |
| B-08 | Alt bölgesi veya villası olan bölgeyi silme                                              | `23503`; yaprak silinebilir                    | DB     | ✅    |
| B-09 | Aynı dilde aynı slug; geçersiz slug biçimi; farklı dilde aynı slug                       | `23505`; `23514`; izinli                       | D, DB  | ✅    |
| B-10 | Üst bölge araması                                                                        | Alt ağaçtaki tüm villalar, başka bölge yok     | DB     | ✅    |
| B-11 | Pasif üst bölgenin alt bölgesi                                                           | Etkin aktif değil                              | D, DB  | ✅    |
| B-12 | Eşzamanlı çapraz taşıma (A→B altına, B→A altına)                                         | Yalnız biri başarılı, ağaç geçerli             | DB     | ✅    |
| B-13 | Taşıma sonrası arama sonuçları, menü ve site haritası güncel                             | Önbellek geçersiz kılınır                      | API    | 📋 F4 |
| B-14 | `regions.manage` olmadan oluşturma/taşıma/silme                                          | `403`                                          | API    | 📋 F4 |
| B-15 | Bölge slug'ı değişince eski URL                                                          | 301 yeni adrese                                | API    | 📋 F4 |
| B-16 | Admin ağacında taşıma sonrası sıra ve görünüm                                            | Ağaç yeniden çizilir, hata alan bazında        | UI     | 📋 F7 |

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

| #    | Saldırı / hata senaryosu                                                   | Beklenen                                                                | Katman     | Durum       |
| ---- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------- | ----------- |
| Y-10 | İşlemi yapan bilinmeden yetki tablosuna yazma (API'de `actor` unutuldu)    | `42501`                                                                 | DB         | ✅          |
| Y-11 | `users.manage` olmadan rol atama                                           | `42501` / `403`                                                         | D, DB, API | ✅ · 📋 API |
| Y-12 | Kendine rol veya ek izin verme                                             | `authz_self_modification`                                               | D, DB      | ✅          |
| Y-13 | Sahip olmadığı izni ek izin olarak verme                                   | `authz_escalation`                                                      | D, DB      | ✅          |
| Y-14 | Sahip olmadığı izni içeren rolü atama                                      | `authz_escalation`                                                      | D, DB      | ✅          |
| Y-15 | Kendinde olmayan izni bir role ekleme                                      | `authz_escalation`                                                      | D, DB      | ✅          |
| Y-16 | Admin'in Super Admin rolü ataması / kaldırması                             | `authz_super_admin_only`                                                | D, DB      | ✅          |
| Y-17 | Super Admin'e kısıtlama; kısıtlaması olana Super Admin atama               | `authz_deny_on_super_admin`                                             | D, DB      | ✅          |
| Y-18 | Super Admin rolünü düzenleme, silme, izin ekleme; ikinci `grants_all` rolü | `authz_protected_role` / `23505`                                        | D, DB      | ✅          |
| Y-19 | Kullanıcıya atanmış rolü silme                                             | `23503`                                                                 | DB         | ✅          |
| Y-20 | Son Super Admin: rol kaldırma (kurulum modunda bile), pasife alma, silme   | `authz_last_super_admin`                                                | DB         | ✅          |
| Y-21 | İki Super Admin eşzamanlı olarak birbirini düşürür                         | Yalnız biri başarılı                                                    | DB         | ✅          |
| Y-22 | Her yetki değişikliği                                                      | Denetim kaydı (işlemi yapan, önce/sonra)                                | DB         | ✅          |
| Y-23 | Rol izni değişir                                                           | O role sahip kullanıcıların `authz_version`'ı artar, diğerleri değişmez | DB         | ✅          |
| Y-24 | İzin değişikliği sonrası açık oturumla istek                               | Yeni izinler hemen geçerli                                              | API        | 📋 F3       |
| Y-25 | İzin bildirmeyen rota                                                      | Test başarısız (rota tarama)                                            | API        | 📋 F3       |
| Y-26 | Arayüzde gizli butonun API ucunu doğrudan çağırma                          | `403`                                                                   | API        | 📋 F3       |
| Y-27 | `view_pii` olmadan rezervasyon detayı/listesi/dışa aktarım                 | Kimlik, telefon, e-posta maskeli                                        | API        | 📋 F5       |
| Y-28 | Rol/izin yönetimi istekleri CSRF korumasız                                 | Reddedilir                                                              | API        | 📋 F3       |
| Y-29 | Yetki değişikliği uçlarında kaba kuvvet / otomasyon                        | Rate limit                                                              | API        | 📋 F3       |
| Y-30 | `/me` yanıtı                                                               | Yalnız etkin izinler; başka kullanıcının bilgisi yok                    | API        | 📋 F3       |
| Y-31 | Kurulum CLI'ı ilk Super Admin'i oluşturur; ikinci çalıştırmada             | Mevcut Super Admin varsa reddeder                                       | API (CLI)  | 📋 F3       |

## 4. Diğer güvenlik senaryoları (bu fazda değişenler)

| #    | Senaryo                                                  | Beklenen              | Katman | Durum |
| ---- | -------------------------------------------------------- | --------------------- | ------ | ----- |
| G-01 | Rezervasyon kodunu dışarıdan verme / sonradan değiştirme | Yok sayılır / `42501` | DB     | ✅    |
| G-02 | İkinci site ayarı satırı                                 | Reddedilir            | DB     | ✅    |
| G-03 | Veritabanında `SECURITY DEFINER` fonksiyon               | Yok                   | DB     | ✅    |
| G-04 | Denetim kaydını güncelleme/silme (saklama işi dışında)   | `42501`               | DB     | ✅    |
