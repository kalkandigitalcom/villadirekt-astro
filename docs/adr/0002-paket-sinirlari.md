# 0002 — Paket sınırları ve bağımlılık yönü

**Durum:** Kabul · **Tarih:** 2026-11-20

## Bağlam

Eski projede aynı kural (ör. fiyat hesabı) public ve admin için farklı yerlerde yazılmış,
`server-only` kısıtı yüzünden kopyalanmak zorunda kalınmıştı.

## Karar

Bağımlılık yönü tek yönlüdür: `domain` ← `contracts`, `db` ← `api`; `web` ve `admin` yalnız
`contracts` ve `domain` kullanır. `domain` hiçbir pakete bağımlı değildir.
Kurallar ESLint `no-restricted-imports` ile ve domain için ayrıca mimari testle zorlanır.
Ayrıntı: [monorepo-yapisi.md](../monorepo-yapisi.md).

## Sonuçlar

- Bir iş kuralı tek yerde yazılır, her yerde aynı çalışır.
- Arayüzden veritabanına kısa yol açılamaz; tüm yazma işlemleri API'den geçer.
- Yeni bir bağımlılık yönü gerekirse önce bu ADR güncellenir.
