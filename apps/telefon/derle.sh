#!/usr/bin/env bash
# Android programını derler ve panelin indirme klasörüne koyar. Gerekenler: aapt, dalvik-exchange, zipalign, apksigner,
# android-sdk-platform-23. İmza anahtarı depoda DURMAZ: TAKVIM_KEYSTORE ve TAKVIM_KEYPASS ile verilir.
set -euo pipefail
cd "$(dirname "$0")"
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT
mkdir "$OUT/gen" "$OUT/cls"
aapt package -f -m -J "$OUT/gen" -M AndroidManifest.xml -S res -I "$JAR" -F "$OUT/a.apk"
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath "$JAR" -d "$OUT/cls" $(find java "$OUT/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/cls"
(cd "$OUT" && aapt add a.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/a.apk" "$OUT/b.apk"
apksigner sign --ks "$TAKVIM_KEYSTORE" --ks-pass env:TAKVIM_KEYPASS --min-sdk-version 26 --out ../admin/public/takvim-baglantisi.apk "$OUT/b.apk"
rm -f ../admin/public/takvim-baglantisi.apk.idsig
ls -l ../admin/public/takvim-baglantisi.apk
