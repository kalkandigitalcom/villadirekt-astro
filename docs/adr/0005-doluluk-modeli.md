# 0005 — Tek tablo doluluk modeli

**Durum:** Önerildi (Faz 2'de testlerle kesinleşir) · **Tarih:** 2026-11-20

## Bağlam

Doluluk üç tabloya (rezervasyon, manuel, harici takvim) dağılmış; çakışma koruması 2 EXCLUDE
constraint, 2 trigger ve villa bazlı advisory lock ile sağlanıyor.

## Karar (öneri)

Tek `villa_blocks` tablosu: `stay daterange [)`, `kind` (reservation | owner | external | maintenance),
kaynak kayda referans. Kendi aralarında çakışamayan bloklar tek EXCLUDE constraint ile korunur.
Harici takvim blokları (birbiriyle çakışabilir) constraint dışında tutulur; rezervasyon oluşturma
servisi villa satırını `FOR UPDATE` ile kilitleyip onları da kontrol eder.
Rezervasyon durumu takvimi kapatmayan bir duruma geçince bloğu aynı transaction'da kaldırılır.

## Sonuçlar

- "Bu gece dolu mu?" tek tablodan, tek indeksle yanıtlanır (arama ve takvim hızlanır).
- Yeni bir doluluk kaynağı eklemek yeni tablo + trigger değil, yeni bir `kind` değeridir.
- Rezervasyon ile blok arasındaki senkron servis katmanındadır; testlerle korunmalıdır.
