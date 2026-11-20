# 0003 — Para ve tarih temsili

**Durum:** Kabul · **Tarih:** 2026-11-20

## Bağlam

Eski sistemde para `number` (float), her gece ayrı `toFixed(2)` ile yuvarlanıyor; kur bulunamazsa
sessizce 1:1 çevriliyor. Tarihler yerel saat dilimli `Date`'e çevriliyor ve doğruluk sunucunun
`Europe/Istanbul` saat diliminde çalışmasına bağlı. Fiyat aralıkları kapalı, konaklamalar yarı açık.

## Karar

- Para: `Money { minor: number (güvenli tam sayı), currency }`; veritabanında `bigint`.
  Yuvarlama tek noktada, belgelenmiş kuralla. Kur yoksa hata.
- Tarih: `CalendarDate` ("YYYY-MM-DD"), saf takvim aritmetiği; veritabanında `date`, sürücü
  `Date`'e çevirmez. Tüm aralıklar yarı açık `[başlangıç, bitiş)`.
- "Bugün" dışarıdan verilir (Europe/Istanbul takvim günü).
- Testler UTC'de koşar; kod saat diliminden bağımsız olmak zorundadır.

## Sonuçlar

- Kuruş kaymaları ve gün kaymaları yapısal olarak ortadan kalkar.
- Eski sistemle 1–2 kuruşluk yuvarlama farkları olabilir; fiyat eşdeğerlik testi bunu belgelenmiş tolerans içinde kontrol eder.
