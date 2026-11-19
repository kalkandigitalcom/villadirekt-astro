# Mimari Karar Kayıtları (ADR)

Her önemli ve geri dönmesi pahalı karar burada kısa bir kayıtla tutulur: bağlam, karar, sonuçlar.
Bir karar değişirse eski kayıt silinmez; "Yerini aldı: 00XX" olarak işaretlenir.

| No                                    | Karar                                             | Durum                          |
| ------------------------------------- | ------------------------------------------------- | ------------------------------ |
| [0001](0001-teknoloji-yigini.md)      | Teknoloji yığını                                  | Kabul                          |
| [0002](0002-paket-sinirlari.md)       | Paket sınırları ve bağımlılık yönü                | Kabul                          |
| [0003](0003-para-ve-tarih-temsili.md) | Para (kuruş) ve tarih (takvim günü) temsili       | Kabul                          |
| [0004](0004-veritabani-gecisi.md)     | Yeni şema + ETL ile veritabanı geçişi             | Kabul                          |
| [0005](0005-doluluk-modeli.md)        | Tek tablo doluluk modeli (`villa_blocks`)         | Önerildi — Faz 2'de kesinleşir |
| [0006](0006-iletisim-modeli.md)       | API tek yazma noktası, aynı origin, çerez oturumu | Kabul                          |
| [0007](0007-zamanlanmis-isler.md)     | Zamanlanmış işler HTTP değil CLI                  | Kabul                          |
