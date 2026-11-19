# 0005 — Tek tablo doluluk modeli

**Durum:** Kabul (Faz 2, testlerle doğrulandı) · **Tarih:** 2026-11-20

## Bağlam

Doluluk üç tabloya (rezervasyon, manuel, harici takvim) dağılmıştı; çakışma koruması 2 EXCLUDE
constraint, 2 trigger ve villa bazlı advisory lock ile sağlanıyordu. Kullanıcı şartı: çakışma
kontrolü mümkün olduğunca veritabanı seviyesinde garanti altında olmalı.

## Karar

Tek `villa_blocks` tablosu: `period daterange [)`, `kind` (reservation | owner | external).

- reservation + owner blokları birbiriyle çakışamaz → tek `EXCLUDE USING gist`.
- reservation/owner bloğu aktif external blokla çakışamaz → trigger, villa bazlı işlem kilidiyle
  (eşzamanlı istekler sıralanır). External bloklar kendi aralarında çakışabilir.
- reservation ve external blokları **veritabanı trigger'ları** yönetir: rezervasyonun durumu veya
  tarihi değiştiğinde, harici olay aktif/pasif olduğunda blok aynı transaction'da güncellenir.
  Uygulama bu blokları doğrudan yazamaz (tutarlılık kontrolü reddeder).
- owner blokları (eski manuel rezervasyonlar) doğrudan yazılır; eski id'ler korunur.

İlk öneride blok senkronu servis katmanındaydı; kullanıcı şartı üzerine veritabanına alındı:
uygulamadaki bir hata bile takvimi tutarsız bırakamaz.

## Sonuçlar

- "Bu gece dolu mu?" tek tablodan, tek GiST indeksiyle yanıtlanır.
- Yeni doluluk kaynağı = yeni `kind` değeri.
- Çakışma her zaman SQLSTATE 23P01 ile döner; API bunu tek yerde kullanıcı mesajına çevirir.
- Testler: `packages/db/test/availability.integration.test.ts` (eşzamanlı istek testi dahil).
