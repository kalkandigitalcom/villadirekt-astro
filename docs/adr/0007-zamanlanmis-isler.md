# 0007 — Zamanlanmış işler HTTP değil CLI

**Durum:** Kabul · **Tarih:** 2026-11-20

## Bağlam

Eski sistemde cron işleri bearer secret korumalı public HTTP uçlarıydı ve zamanlama kurulmamıştı.

## Karar

İşler API imajındaki ayrı bir giriş noktasıyla (`node dist/jobs.js <iş>`) çalışır ve Coolify
Scheduled Tasks ile container içinden tetiklenir. Her iş idempotent yazılır, aynı anda ikinci kopyası
çalışmasın diye PostgreSQL advisory lock alır, sonucunu `job_runs` tablosuna yazar.
Mail gönderimi outbox tablosu üzerinden API süreci içinde yapılır.

## Sonuçlar

- İnternete açık cron ucu ve paylaşılan cron sırrı yok.
- İşlerin son çalışma zamanı ve sonucu admin panelinden izlenebilir.
