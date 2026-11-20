# Mimari Karar Kayıtları (ADR)

Her önemli ve geri dönmesi pahalı karar burada kısa bir kayıtla tutulur: bağlam, karar, sonuçlar.
Bir karar değişirse eski kayıt silinmez; "Yerini aldı: 00XX" olarak işaretlenir.

| No                                           | Karar                                                               | Durum             |
| -------------------------------------------- | ------------------------------------------------------------------- | ----------------- |
| [0001](0001-teknoloji-yigini.md)             | Teknoloji yığını                                                    | Kabul             |
| [0002](0002-paket-sinirlari.md)              | Paket sınırları ve bağımlılık yönü                                  | Kabul             |
| [0003](0003-para-ve-tarih-temsili.md)        | Para (kuruş) ve tarih (takvim günü) temsili                         | Kabul             |
| [0004](0004-veritabani-gecisi.md)            | Yeni şema + ETL ile veritabanı geçişi                               | Yerini aldı: 0008 |
| [0005](0005-doluluk-modeli.md)               | Tek tablo doluluk modeli (`villa_blocks`)                           | Kabul             |
| [0006](0006-iletisim-modeli.md)              | API tek yazma noktası, aynı origin, çerez oturumu                   | Kabul             |
| [0007](0007-zamanlanmis-isler.md)            | Zamanlanmış işler HTTP değil CLI                                    | Kabul             |
| [0008](0008-bagimsiz-urun.md)                | Bağımsız ürün; veri taşıma yok                                      | Kabul             |
| [0009](0009-hiyerarsik-bolgeler.md)          | Hiyerarşik bölgeler (materialized path)                             | Kabul             |
| [0010](0010-rbac.md)                         | Rol ve izin tabanlı yetkilendirme (RBAC)                            | Kabul             |
| [0011](0011-kimlik-dogrulama-ve-oturum.md)   | Kimlik doğrulama, zorunlu 2FA ve oturum modeli                      | Kabul             |
| [0012](0012-gorsel-isleme.md)                | Görsel yükleme ve işleme (R2, WebP, silme kuyruğu)                  | Kabul             |
| [0013](0013-rezervasyon-ve-odeme-defteri.md) | Rezervasyon, takvim kilidi, ödeme defteri, KRR-22                   | Kabul             |
| [0014](0014-entegrasyonlar-ve-isler.md)      | Zamanlanmış işler, mail, SSRF korumalı dış istekler, entegrasyonlar | Kabul             |
| [0015](0015-admin-paneli.md)                 | Admin paneli, döviz kuru kaynağı (Manuel/TCMB), yönetim raporları   | Kabul             |
| [0016](0016-icerik-ve-public-site.md)        | İçerik, site görselleri, menü, public site (SSR, SEO, yönlendirme)  | Kabul             |
