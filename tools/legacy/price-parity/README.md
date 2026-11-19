# Fiyat motoru eşdeğerlik testi

Eski sistemin fiyat motorunu gerçek olarak çalıştırıp sonuçlarını sabit bir dosyaya
(`packages/domain/test/fixtures/legacy-price-parity.json`) yazar. Yeni motor
(`quoteStay`) aynı senaryolarda bu sonuçlarla karşılaştırılır.

```bash
cd tools/legacy/price-parity
LEGACY_ROOT=~/tatilin-yeri-next TZ=Europe/Istanbul \
  node --experimental-strip-types --import ./register.mjs run-legacy.mjs \
  ../../../packages/domain/test/fixtures/legacy-price-parity.json
```

Eski proje yalnız okunur. Bilinçli farklar (bkz. docs/domain-kurallari.md):
yeni motor kuruşu tek noktada yuvarlar (gece başına `toFixed(2)` yok); bu yüzden
yabancı para birimli senaryolarda gece başına en fazla 1 kuruş fark kabul edilir.
