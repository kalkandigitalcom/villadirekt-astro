/**
 * VİLLA ÖZELLİK İKONLARI — Lucide ikon setinden (https://lucide.dev, v1.82.0) villaya uygun seçki.
 * Lucide: ISC lisansı © Lucide Icons and Contributors; "lock", "tv", "table-2" Feather'dan türetilmiştir (MIT ©
 * Cole Bemis). Lisans metinlerinin tamamı: feature-icons.LICENSE.txt. Yalnız ikonların SVG çizim verisi buraya
 * kopyalanmıştır; projeye paket eklenmez.
 *
 * Katalogda özelliğe ikon anahtarı kaydedilir (`features.icon`). Boşsa ad üzerinden `suggestFeatureIcon` önerir;
 * hiçbir anahtar kelime tutmazsa genel onay ikonu kullanılır. Renk ve boyut site ayarlarındandır.
 */

export interface FeatureIcon {
  /** Seçicide görünen Türkçe ad. */
  readonly label: string;
  /** Otomatik öneri için anahtar kelimeler (küçük harf, Türkçe/İngilizce). */
  readonly keywords: readonly string[];
  /** 24×24 görünüm kutusundaki çizim öğeleri (stroke ile çizilir). */
  readonly svg: string;
}

export const FEATURE_ICONS = {
  "waves-horizontal": {
    label: "Deniz / dalga",
    keywords: ["deniz", "sea", "dalga", "plaj", "sahil", "beach"],
    svg: '<path d="M2 12q2.5 2 5 0t5 0 5 0 5 0"/><path d="M2 19q2.5 2 5 0t5 0 5 0 5 0"/><path d="M2 5q2.5 2 5 0t5 0 5 0 5 0"/>',
  },
  "waves-ladder": {
    label: "Havuz",
    keywords: ["havuz", "pool", "yüzme"],
    svg: '<path d="M19 5a2 2 0 0 0-2 2v11"/><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M7 13h10"/><path d="M7 9h10"/><path d="M9 5a2 2 0 0 0-2 2v11"/>',
  },
  "waves-arrow-up": {
    label: "Isıtmalı havuz",
    keywords: ["ısıtmalı", "heated"],
    svg: '<path d="M12 3v6"/><path d="M2 14c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 20c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="m9 6 3-3 3 3"/>',
  },
  bath: {
    label: "Jakuzi / küvet",
    keywords: ["jakuzi", "küvet", "jacuzzi", "spa", "bath", "hamam"],
    svg: '<path d="M10 4 8 6"/><path d="M17 19v2"/><path d="M2 12h20"/><path d="M7 19v2"/><path d="M9 5 7.621 3.621A2.121 2.121 0 0 0 4 5v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  },
  "shower-head": {
    label: "Duş",
    keywords: ["duş", "shower"],
    svg: '<path d="m4 4 2.5 2.5"/><path d="M13.5 6.5a4.95 4.95 0 0 0-7 7"/><path d="M15 5 5 15"/><path d="M14 17v.01"/><path d="M10 16v.01"/><path d="M13 13v.01"/><path d="M16 10v.01"/><path d="M11 20v.01"/><path d="M17 14v.01"/><path d="M20 11v.01"/>',
  },
  droplets: {
    label: "Su",
    keywords: ["su", "water"],
    svg: '<path d="M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z"/><path d="M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97"/>',
  },
  "thermometer-sun": {
    label: "Sauna",
    keywords: ["sauna", "buhar"],
    svg: '<path d="M12 2v2"/><path d="M12 8a4 4 0 0 0-1.645 7.647"/><path d="M2 12h2"/><path d="M20 14.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0z"/><path d="m4.93 4.93 1.41 1.41"/><path d="m6.34 17.66-1.41 1.41"/>',
  },
  "tree-pine": {
    label: "Doğa / orman",
    keywords: ["doğa", "orman", "nature", "çam", "yeşil"],
    svg: '<path d="m17 14 3 3.3a1 1 0 0 1-.7 1.7H4.7a1 1 0 0 1-.7-1.7L7 14h-.3a1 1 0 0 1-.7-1.7L9 9h-.2A1 1 0 0 1 8 7.3L12 3l4 4.3a1 1 0 0 1-.8 1.7H15l3 3.3a1 1 0 0 1-.7 1.7H17Z"/><path d="M12 22v-3"/>',
  },
  trees: {
    label: "Ağaçlar",
    keywords: ["ağaç", "trees"],
    svg: '<path d="M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0Z"/><path d="M7 16v6"/><path d="M13 19v3"/><path d="M12 19h8.3a1 1 0 0 0 .7-1.7L18 14h.3a1 1 0 0 0 .7-1.7L16 9h.2a1 1 0 0 0 .8-1.7L13 3l-1.4 1.5"/>',
  },
  "flower-2": {
    label: "Bahçe",
    keywords: ["bahçe", "garden", "çiçek"],
    svg: '<path d="M12 5a3 3 0 1 1 3 3m-3-3a3 3 0 1 0-3 3m3-3v1M9 8a3 3 0 1 0 3 3M9 8h1m5 0a3 3 0 1 1-3 3m3-3h-1m-2 3v-1"/><circle cx="12" cy="8" r="2"/><path d="M12 10v12"/><path d="M12 22c4.2 0 7-1.667 7-5-4.2 0-7 1.667-7 5Z"/><path d="M12 22c-4.2 0-7-1.667-7-5 4.2 0 7 1.667 7 5Z"/>',
  },
  sprout: {
    label: "Bahçe bakımı",
    keywords: ["bahçe bakımı", "havuz bakımı", "bahçıvan", "peyzaj"],
    svg: '<path d="M14 9.536V7a4 4 0 0 1 4-4h1.5a.5.5 0 0 1 .5.5V5a4 4 0 0 1-4 4 4 4 0 0 0-4 4c0 2 1 3 1 5a5 5 0 0 1-1 3"/><path d="M4 9a5 5 0 0 1 8 4 5 5 0 0 1-8-4"/><path d="M5 21h14"/>',
  },
  mountain: {
    label: "Dağ manzarası",
    keywords: ["dağ", "mountain"],
    svg: '<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>',
  },
  building: {
    label: "Şehir manzarası",
    keywords: ["şehir", "city"],
    svg: '<path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M12 6h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M16 6h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/><path d="M8 6h.01"/><path d="M9 22v-3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/><rect x="4" y="2" width="16" height="20" rx="2"/>',
  },
  sunrise: {
    label: "Gün batımı / doğumu",
    keywords: ["gün batımı", "gün doğumu", "sunset", "sunrise"],
    svg: '<path d="M12 3v6"/><path d="M16 17a4 4 0 00-8 0"/><path d="m19.07 9.93-1.41 1.41"/><path d="M2 17h2"/><path d="M20 17h2"/><path d="M22 21H2"/><path d="m4.93 9.93 1.41 1.41"/><path d="m9 6 3-3 3 3"/>',
  },
  sun: {
    label: "Güneş / teras",
    keywords: ["güneş", "sun", "teras", "terrace"],
    svg: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  },
  umbrella: {
    label: "Şemsiye",
    keywords: ["şemsiye", "umbrella"],
    svg: '<path d="M12 13v7a2 2 0 0 0 4 0"/><path d="M12 2v2"/><path d="M20.992 13a1 1 0 0 0 .97-1.274 10.284 10.284 0 0 0-19.923 0A1 1 0 0 0 3 13z"/>',
  },
  armchair: {
    label: "Mobilya",
    keywords: ["mobilya", "eşyalı", "furnished", "koltuk"],
    svg: '<path d="M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3"/><path d="M3 16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/><path d="M5 18v2"/><path d="M19 18v2"/>',
  },
  sofa: {
    label: "Oturma alanı",
    keywords: ["oturma", "salon", "sofa", "kanepe"],
    svg: '<path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3"/><path d="M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/><path d="M4 18v2"/><path d="M20 18v2"/><path d="M12 4v9"/>',
  },
  lamp: {
    label: "Veranda / aydınlatma",
    keywords: ["veranda", "lamba", "aydınlatma"],
    svg: '<path d="M12 12v6"/><path d="M4.077 10.615A1 1 0 0 0 5 12h14a1 1 0 0 0 .923-1.385l-3.077-7.384A2 2 0 0 0 15 2H9a2 2 0 0 0-1.846 1.23Z"/><path d="M8 20a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z"/>',
  },
  "lamp-floor": {
    label: "Lambader",
    keywords: ["lambader"],
    svg: '<path d="M12 10v12"/><path d="M17.929 7.629A1 1 0 0 1 17 9H7a1 1 0 0 1-.928-1.371l2-5A1 1 0 0 1 9 2h6a1 1 0 0 1 .928.629z"/><path d="M9 22h6"/>',
  },
  fence: {
    label: "Çit / balkon",
    keywords: ["çit", "korunaklı", "fence"],
    svg: '<path d="M4 3 2 5v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z"/><path d="M6 8h4"/><path d="M6 18h4"/><path d="m12 3-2 2v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z"/><path d="M14 8h4"/><path d="M14 18h4"/><path d="m20 3-2 2v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z"/>',
  },
  "panels-top-left": {
    label: "Balkon",
    keywords: ["balkon", "balcony"],
    svg: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>',
  },
  flame: {
    label: "Barbekü / mangal",
    keywords: ["barbekü", "mangal", "bbq", "barbecue", "ızgara"],
    svg: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
  },
  "fire-extinguisher": {
    label: "Yangın söndürücü",
    keywords: ["yangın", "söndürücü"],
    svg: '<path d="M15 6.5V3a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v3.5"/><path d="M9 18h8"/><path d="M18 3h-3"/><path d="M11 3a6 6 0 0 0-6 6v11"/><path d="M5 13h4"/><path d="M17 10a4 4 0 0 0-8 0v10a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2Z"/>',
  },
  heater: {
    label: "Isıtıcı",
    keywords: ["ısıtıcı", "kalorifer", "heater", "ısıtma"],
    svg: '<path d="M11 8c2-3-2-3 0-6"/><path d="M15.5 8c2-3-2-3 0-6"/><path d="M6 10h.01"/><path d="M6 14h.01"/><path d="M10 16v-4"/><path d="M14 16v-4"/><path d="M18 16v-4"/><path d="M20 6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3"/><path d="M5 20v2"/><path d="M19 20v2"/>',
  },
  "air-vent": {
    label: "Klima",
    keywords: ["klima", "air", "havalandırma"],
    svg: '<path d="M18 17.5a2.5 2.5 0 1 1-4 2.03V12"/><path d="M6 12H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 8h12"/><path d="M6.6 15.572A2 2 0 1 0 10 17v-5"/>',
  },
  fan: {
    label: "Vantilatör",
    keywords: ["vantilatör", "fan"],
    svg: '<path d="M10.827 16.379a6.082 6.082 0 0 1-8.618-7.002l5.412 1.45a6.082 6.082 0 0 1 7.002-8.618l-1.45 5.412a6.082 6.082 0 0 1 8.618 7.002l-5.412-1.45a6.082 6.082 0 0 1-7.002 8.618l1.45-5.412Z"/><path d="M12 12v.01"/>',
  },
  snowflake: {
    label: "Soğutma",
    keywords: ["soğutma", "buz", "dondurucu"],
    svg: '<path d="m10 20-1.25-2.5L6 18"/><path d="M10 4 8.75 6.5 6 6"/><path d="m14 20 1.25-2.5L18 18"/><path d="m14 4 1.25 2.5L18 6"/><path d="m17 21-3-6h-4"/><path d="m17 3-3 6 1.5 3"/><path d="M2 12h6.5L10 9"/><path d="m20 10-1.5 2 1.5 2"/><path d="M22 12h-6.5L14 15"/><path d="m4 10 1.5 2L4 14"/><path d="m7 21 3-6-1.5-3"/><path d="m7 3 3 6h4"/>',
  },
  wifi: {
    label: "Wi-Fi / internet",
    keywords: ["wifi", "wi-fi", "internet", "kablosuz"],
    svg: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
  },
  tv: {
    label: "Televizyon",
    keywords: ["tv", "televizyon", "uydu"],
    svg: '<path d="m17 2-5 5-5-5"/><rect width="20" height="15" x="2" y="7" rx="2"/>',
  },
  "monitor-play": {
    label: "Netflix / medya",
    keywords: ["netflix", "medya", "sinema", "projeksiyon"],
    svg: '<path d="M15.033 9.44a.647.647 0 0 1 0 1.12l-4.065 2.352a.645.645 0 0 1-.968-.56V7.648a.645.645 0 0 1 .967-.56z"/><path d="M12 17v4"/><path d="M8 21h8"/><rect x="2" y="3" width="20" height="14" rx="2"/>',
  },
  "gamepad-2": {
    label: "Oyun konsolu",
    keywords: ["oyun konsolu", "playstation", "konsol"],
    svg: '<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/>',
  },
  baby: {
    label: "Çocuk / bebek",
    keywords: ["bebek", "baby", "mama sandalyesi", "bebek yatağı", "beşik"],
    svg: '<path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><path d="M15 12h.01"/><path d="M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"/><path d="M9 12h.01"/>',
  },
  "face-slightly-smiling": {
    label: "Çocuk oyun alanı",
    keywords: ["çocuk", "oyun alanı", "kids", "child"],
    svg: '<path d="M15 10V9"/><path d="M16.472 15a6 6 0 01-8.943 0"/><path d="M9 10V9"/><circle cx="12" cy="12" r="10"/>',
  },
  "toy-brick": {
    label: "Oyuncak",
    keywords: ["oyuncak", "lego"],
    svg: '<rect width="18" height="12" x="3" y="8" rx="1"/><path d="M10 8V5c0-.6-.4-1-1-1H6a1 1 0 0 0-1 1v3"/><path d="M19 8V5c0-.6-.4-1-1-1h-3a1 1 0 0 0-1 1v3"/>',
  },
  dumbbell: {
    label: "Spor salonu",
    keywords: ["spor", "fitness", "gym"],
    svg: '<path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z"/><path d="m2.5 21.5 1.4-1.4"/><path d="m20.1 3.9 1.4-1.4"/><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z"/><path d="m9.6 14.4 4.8-4.8"/>',
  },
  bike: {
    label: "Bisiklet",
    keywords: ["bisiklet", "bike"],
    svg: '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
  },
  "table-2": {
    label: "Masa tenisi / bilardo",
    keywords: ["bilardo", "masa tenisi", "langırt"],
    svg: '<path d="M3 9h18"/><path d="M9 3v18"/><rect x="3" y="3" width="18" height="18" rx="2"/>',
  },
  car: {
    label: "Otopark",
    keywords: ["otopark", "park", "araç", "parking", "garaj"],
    svg: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  },
  "plug-zap": {
    label: "Elektrikli araç şarjı",
    keywords: ["şarj", "elektrikli araç", "ev charger"],
    svg: '<path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z"/><path d="m2 22 3-3"/><path d="M7.5 13.5 10 11"/><path d="M10.5 16.5 13 14"/><path d="m18 3-4 4h6l-4 4"/>',
  },
  "key-round": {
    label: "Anahtar / giriş",
    keywords: ["anahtar", "giriş", "self check-in"],
    svg: '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
  },
  lock: {
    label: "Güvenlik / kilit",
    keywords: ["kilit", "güvenlik", "kasa", "safe"],
    svg: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  },
  "shield-check": {
    label: "Güvenlik",
    keywords: ["güvenlik", "security", "alarm"],
    svg: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  },
  cctv: {
    label: "Kamera",
    keywords: ["kamera", "güvenlik kamerası", "cctv"],
    svg: '<path d="M16.75 12h3.632a1 1 0 0 1 .894 1.447l-2.034 4.069a1 1 0 0 1-1.708.134l-2.124-2.97"/><path d="M17.106 9.053a1 1 0 0 1 .447 1.341l-3.106 6.211a1 1 0 0 1-1.342.447L3.61 12.3a2.92 2.92 0 0 1-1.3-3.91L3.69 5.6a2.92 2.92 0 0 1 3.92-1.3z"/><path d="M2 19h3.76a2 2 0 0 0 1.8-1.1L9 15"/><path d="M2 21v-4"/><path d="M7 9h.01"/>',
  },
  "bed-double": {
    label: "Çift kişilik yatak",
    keywords: ["yatak", "yatak odası", "bed"],
    svg: '<path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M12 4v6"/><path d="M2 18h20"/>',
  },
  "bed-single": {
    label: "Tek kişilik yatak",
    keywords: ["tek kişilik"],
    svg: '<path d="M3 20v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8"/><path d="M5 10V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4"/><path d="M3 18h18"/>',
  },
  utensils: {
    label: "Mutfak",
    keywords: ["mutfak", "kitchen", "yemek"],
    svg: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  },
  "cooking-pot": {
    label: "Ocak / pişirme",
    keywords: ["ocak", "fırın", "pişirme"],
    svg: '<path d="M2 12h20"/><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="m4 8 16-4"/><path d="m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8"/>',
  },
  microwave: {
    label: "Mikrodalga",
    keywords: ["mikrodalga", "microwave"],
    svg: '<rect width="20" height="15" x="2" y="4" rx="2"/><rect width="8" height="7" x="6" y="8" rx="1"/><path d="M18 8v7"/><path d="M6 19v2"/><path d="M18 19v2"/>',
  },
  refrigerator: {
    label: "Buzdolabı",
    keywords: ["buzdolabı", "fridge", "beyaz eşya"],
    svg: '<path d="M5 6a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6Z"/><path d="M5 10h14"/><path d="M15 7v6"/>',
  },
  coffee: {
    label: "Kahve makinesi",
    keywords: ["kahve", "coffee", "çay"],
    svg: '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>',
  },
  wine: {
    label: "İçecek / bar",
    keywords: ["bar", "şarap", "wine"],
    svg: '<path d="M8 22h8"/><path d="M7 10h10"/><path d="M12 15v7"/><path d="M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5Z"/>',
  },
  "washing-machine": {
    label: "Çamaşır makinesi",
    keywords: ["çamaşır", "washing", "kurutma"],
    svg: '<path d="M3 6h3"/><path d="M17 6h.01"/><rect width="18" height="20" x="3" y="2" rx="2"/><circle cx="12" cy="13" r="5"/><path d="M12 18a2.5 2.5 0 0 0 0-5 2.5 2.5 0 0 1 0-5"/>',
  },
  shirt: {
    label: "Ütü",
    keywords: ["ütü", "iron"],
    svg: '<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>',
  },
  wind: {
    label: "Saç kurutma makinesi",
    keywords: ["fön", "saç kurutma", "hair dryer"],
    svg: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
  },
  sparkles: {
    label: "Temizlik",
    keywords: ["temizlik", "temizli", "cleaning", "hijyen"],
    svg: '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
  },
  "spray-can": {
    label: "Dezenfeksiyon",
    keywords: ["dezenfeksiyon"],
    svg: '<path d="m12 19 8-3"/><path d="M14 6h-2"/><path d="M18 8.172V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v3.172"/><path d="m20 11-8 3"/><path d="M20 20a2 2 0 01-2 2h-4a2 2 0 01-2-2v-9a3 3 0 013-3h2a3 3 0 013 3z"/><path d="M4 10h.01"/><path d="M4 2h.01"/><path d="M4 6h.01"/><path d="M8 4h.01"/><path d="M8 8h.01"/>',
  },
  bed: {
    label: "Nevresim / havlu",
    keywords: ["nevresim", "havlu", "çarşaf", "towel", "linen"],
    svg: '<path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/>',
  },
  "door-open": {
    label: "Ayrı giriş",
    keywords: ["ayrı giriş", "kapı", "door"],
    svg: '<path d="M10 21H2"/><path d="M10 3H7a2 2 0 00-2 2v16"/><path d="M14 12h.01"/><path d="M19 21V5a2 2 0 00-1.675-1.974l-6.163-1.013A1 1 0 0010 3v18a1 1 0 001.124.992z"/><path d="M22 21h-3"/>',
  },
  house: {
    label: "Müstakil villa",
    keywords: ["müstakil", "villa", "ev", "house"],
    svg: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  },
  "eye-off": {
    label: "Korunaklı / mahremiyet",
    keywords: ["korunaklı", "muhafazakar", "mahremiyet", "privacy", "gözden ırak"],
    svg: '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  },
  accessibility: {
    label: "Engelli erişimi",
    keywords: ["engelli", "erişilebilir", "accessible"],
    svg: '<circle cx="16" cy="4" r="1"/><path d="m18 19 1-7-6 1"/><path d="m5 8 3-3 5.5 3-2.36 3.5"/><path d="M4.24 14.5a5 5 0 0 0 6.88 6"/><path d="M13.76 17.5a5 5 0 0 0-6.88-6"/>',
  },
  dog: {
    label: "Evcil hayvan",
    keywords: ["evcil", "pet", "köpek", "kedi"],
    svg: '<path d="M11.25 16.25h1.5L12 17z"/><path d="M16 14v.5"/><path d="M4.42 11.247A13.152 13.152 0 0 0 4 14.556C4 18.728 7.582 21 12 21s8-2.272 8-6.444a11.702 11.702 0 0 0-.493-3.309"/><path d="M8 14v.5"/><path d="M8.5 8.5c-.384 1.05-1.083 2.028-2.344 2.5-1.931.722-3.576-.297-3.656-1-.113-.994 1.177-6.53 4-7 1.923-.321 3.651.845 3.651 2.235A7.497 7.497 0 0 1 14 5.277c0-1.39 1.844-2.598 3.767-2.277 2.823.47 4.113 6.006 4 7-.08.703-1.725 1.722-3.656 1-1.261-.472-1.855-1.45-2.239-2.5"/>',
  },
  "cigarette-off": {
    label: "Sigara içilmez",
    keywords: ["sigara", "smoking"],
    svg: '<path d="M12 12H3a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h13"/><path d="M18 8c0-2.5-2-2.5-2-5"/><path d="m2 2 20 20"/><path d="M21 12a1 1 0 0 1 1 1v2a1 1 0 0 1-.5.866"/><path d="M22 8c0-2.5-2-2.5-2-5"/><path d="M7 12v4"/>',
  },
  "volume-x": {
    label: "Sessiz / sakin",
    keywords: ["sessiz", "sakin", "quiet"],
    svg: '<path d="M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z"/><path d="m16.5 14.5 5-5"/><path d="m16.5 9.5 5 5"/>',
  },
  ship: {
    label: "Tekne / iskele",
    keywords: ["tekne", "boat", "yat"],
    svg: '<path d="M12 2v2"/><path d="M12 9.189V13"/><path d="M19 12V6a2 2 0 00-2-2H7a2 2 0 00-2 2v6"/><path d="M19.38 19A11.6 11.6 0 0021 13l-8.188-3.639a2 2 0 00-1.624 0L3 13.001a11.6 11.6 0 002.81 7.76"/><path d="M2 20c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1s1.2 1 2.5 1c2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>',
  },
  fish: {
    label: "Balık",
    keywords: ["balık", "fishing"],
    svg: '<path d="M6.5 12c.94-3.46 4.94-6 8.5-6 3.56 0 6.06 2.54 7 6-.94 3.47-3.44 6-7 6s-7.56-2.53-8.5-6Z"/><path d="M18 12v.5"/><path d="M16 17.93a9.77 9.77 0 0 1 0-11.86"/><path d="M7 10.67C7 8 5.58 5.97 2.73 5.5c-1 1.5-1 5 .23 6.5-1.24 1.5-1.24 5-.23 6.5C5.58 18.03 7 16 7 13.33"/><path d="M10.46 7.26C10.2 5.88 9.17 4.24 8 3h5.8a2 2 0 0 1 1.98 1.67l.23 1.4"/><path d="m16.01 17.93-.23 1.4A2 2 0 0 1 13.8 21H9.5a5.96 5.96 0 0 0 1.49-3.98"/>',
  },
  "tree-palm": {
    label: "Tatil / tropik",
    keywords: ["palmiye", "tropik"],
    svg: '<path d="M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4"/><path d="M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3"/><path d="M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35"/><path d="M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14"/>',
  },
  "map-pin": {
    label: "Merkeze yakın",
    keywords: ["merkez", "konum", "yakın", "center"],
    svg: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  },
  "shopping-cart": {
    label: "Market",
    keywords: ["market", "alışveriş", "süpermarket"],
    svg: '<path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18"/><path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25"/><circle cx="18" cy="20" r="2"/><circle cx="8" cy="20" r="2"/>',
  },
  plane: {
    label: "Havalimanı transferi",
    keywords: ["havalimanı", "havaalanı", "transfer", "airport"],
    svg: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  },
  bus: {
    label: "Ulaşım",
    keywords: ["ulaşım", "otobüs", "otogar", "dolmuş", "bus", "busbahnhof"],
    svg: '<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>',
  },
  phone: {
    label: "Telefon",
    keywords: ["telefon", "phone"],
    svg: '<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>',
  },
  zap: {
    label: "Jeneratör",
    keywords: ["jeneratör", "generator", "elektrik", "gaz"],
    svg: '<path d="M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z"/>',
  },
  "sun-medium": {
    label: "Güneş enerjisi",
    keywords: ["güneş enerjisi", "solar"],
    svg: '<circle cx="12" cy="12" r="4"/><path d="M12 3v1"/><path d="M12 20v1"/><path d="M3 12h1"/><path d="M20 12h1"/><path d="m18.364 5.636-.707.707"/><path d="m6.343 17.657-.707.707"/><path d="m5.636 5.636.707.707"/><path d="m17.657 17.657.707.707"/>',
  },
  "glass-water": {
    label: "İçme suyu",
    keywords: ["içme suyu", "arıtma"],
    svg: '<path d="M5.116 4.104A1 1 0 0 1 6.11 3h11.78a1 1 0 0 1 .994 1.105L17.19 20.21A2 2 0 0 1 15.2 22H8.8a2 2 0 0 1-2-1.79z"/><path d="M6 12a5 5 0 0 1 6 0 5 5 0 0 0 6 0"/>',
  },
  "briefcase-medical": {
    label: "İlk yardım",
    keywords: ["ilk yardım", "first aid"],
    svg: '<path d="M12 11v4"/><path d="M14 13h-4"/><path d="M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M18 6v14"/><path d="M6 6v14"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
  },
  briefcase: {
    label: "Çalışma alanı",
    keywords: ["çalışma", "ofis", "masa", "work"],
    svg: '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
  },
  "book-open": {
    label: "Kitaplık",
    keywords: ["kitap", "kütüphane"],
    svg: '<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z"/>',
  },
  speaker: {
    label: "Müzik sistemi",
    keywords: ["müzik", "ses sistemi", "hoparlör"],
    svg: '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M12 6h.01"/><circle cx="12" cy="14" r="4"/><path d="M12 14h.01"/>',
  },
  "chef-hat": {
    label: "Şef / aşçı",
    keywords: ["şef", "aşçı", "chef"],
    svg: '<path d="M10 11v5"/><path d="M14 11v5"/><path d="M6 12.65c0-.457-.316-.844-.727-1.041A4 4 0 017.52 4.034a1.53 1.53 0 001.367-.547 4 4 0 016.225 0 1.53 1.53 0 001.367.547 4 4 0 012.248 7.575c-.411.197-.727.584-.727 1.04V19a2 2 0 01-2 2H8a2 2 0 01-2-2z"/><path d="M6 16h12"/>',
  },
  "hand-platter": {
    label: "Kahvaltı / servis",
    keywords: ["kahvaltı", "servis", "breakfast"],
    svg: '<path d="M12 3V2"/><path d="m15.4 17.4 3.2-2.8a2 2 0 1 1 2.8 2.9l-3.6 3.3c-.7.8-1.7 1.2-2.8 1.2h-4c-1.1 0-2.1-.4-2.8-1.2l-1.302-1.464A1 1 0 0 0 6.151 19H5"/><path d="M2 14h12a2 2 0 0 1 0 4h-2"/><path d="M4 10h16"/><path d="M5 10a7 7 0 0 1 14 0"/><path d="M5 14v6a1 1 0 0 1-1 1H2"/>',
  },
  "concierge-bell": {
    label: "Hizmet",
    keywords: ["hizmet", "concierge", "resepsiyon"],
    svg: '<path d="M3 20a1 1 0 0 1-1-1v-1a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1Z"/><path d="M20 16a8 8 0 1 0-16 0"/><path d="M12 4v4"/><path d="M10 4h4"/>',
  },
  "calendar-check": {
    label: "Esnek rezervasyon",
    keywords: ["esnek", "iptal"],
    svg: '<path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="m9 15 2 2 4-4"/>',
  },
  star: {
    label: "Öne çıkan",
    keywords: ["öne çıkan", "lüks", "premium"],
    svg: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  },
  heart: {
    label: "Balayı",
    keywords: ["balayı", "romantik", "honeymoon"],
    svg: '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>',
  },
  check: {
    label: "Tik (dahil)",
    keywords: ["dahil"],
    svg: '<path d="M20 6 9 17l-5-5"/>',
  },
  x: {
    label: "Çarpı",
    keywords: ["hariç", "dahil değil"],
    svg: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  },
  ban: {
    label: "Yasak",
    keywords: ["yasak", "girilmez"],
    svg: '<circle cx="12" cy="12" r="10"/><path d="M4.929 4.929 19.07 19.071"/>',
  },
  clock: {
    label: "Saat",
    keywords: ["saat", "giriş saati", "çıkış saati", "check-in", "check-out"],
    svg: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  },
  users: {
    label: "Kişi sayısı / ziyaretçi",
    keywords: ["kişi", "misafir", "ziyaretçi", "kapasite"],
    svg: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
  },
  "party-popper": {
    label: "Parti / etkinlik",
    keywords: ["parti", "eğlence", "etkinlik", "düğün"],
    svg: '<path d="M5.8 11.3 2 22l10.7-3.79"/><path d="M4 3h.01"/><path d="M22 8h.01"/><path d="M15 2h.01"/><path d="M22 20h.01"/><path d="m22 2-2.24.75a2.9 2.9 0 0 0-1.96 3.12c.1.86-.57 1.63-1.45 1.63h-.38c-.86 0-1.6.6-1.76 1.44L14 10"/><path d="m22 13-.82-.33c-.86-.34-1.82.2-1.98 1.11c-.11.7-.72 1.22-1.43 1.22H17"/><path d="m11 2 .33.82c.34.86-.2 1.82-1.11 1.98C9.52 4.9 9 5.52 9 6.23V7"/><path d="M11 13c1.93 1.93 2.83 4.17 2 5-.83.83-3.07-.07-5-2-1.93-1.93-2.83-4.17-2-5 .83-.83 3.07.07 5 2Z"/>',
  },
  headset: {
    label: "Destek",
    keywords: ["destek", "7/24", "support"],
    svg: '<path d="M3 11h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm0 0a9 9 0 1 1 18 0m0 0v5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3Z"/><path d="M21 16v2a4 4 0 0 1-4 4h-5"/>',
  },
  droplet: {
    label: "Su gideri",
    keywords: ["su gideri", "su &", "su,"],
    svg: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
  },
  info: {
    label: "Bilgi",
    keywords: ["bilgi", "not"],
    svg: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  },
  "ear-off": {
    label: "Gürültü",
    keywords: ["gürültü", "ses", "yüksek ses"],
    svg: '<path d="M6 18.5a3.5 3.5 0 1 0 7 0c0-1.57.92-2.52 2.04-3.46"/><path d="M6 8.5c0-.75.13-1.47.36-2.14"/><path d="M8.8 3.15A6.5 6.5 0 0 1 19 8.5c0 1.63-.44 2.81-1.09 3.76"/><path d="M12.5 6A2.5 2.5 0 0 1 15 8.5M10 13a2 2 0 0 0 1.82-1.18"/><line x1="2" x2="22" y1="2" y2="22"/>',
  },
  hospital: {
    label: "Hastane / sağlık",
    keywords: ["hastane", "sağlık", "doktor", "hospital", "klinik"],
    svg: '<path d="M12 7v4"/><path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M14 9h-4"/><path d="M18 11h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 21V5a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16"/>',
  },
  pill: {
    label: "Eczane",
    keywords: ["eczane", "pharmacy"],
    svg: '<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>',
  },
  store: {
    label: "Mağaza / çarşı",
    keywords: ["çarşı", "mağaza", "dükkan", "pazar"],
    svg: '<path d="M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5"/><path d="M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244"/><path d="M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05"/>',
  },
  landmark: {
    label: "Tarihi yer",
    keywords: ["antik", "tarihi", "müze", "kale", "ören"],
    svg: '<path d="M10 18v-7"/><path d="M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/>',
  },
  "utensils-crossed": {
    label: "Restoran",
    keywords: ["restoran", "lokanta", "restaurant", "yemek yeri"],
    svg: '<path d="m16 2-2.3 2.3a3 3 0 0 0 0 4.2l1.8 1.8a3 3 0 0 0 4.2 0L22 8"/><path d="M15 15 3.3 3.3a4.2 4.2 0 0 0 0 6l7.3 7.3c.7.7 2 .7 2.8 0L15 15Zm0 0 7 7"/><path d="m2.1 21.8 6.4-6.3"/><path d="m19 5-7 7"/>',
  },
  fuel: {
    label: "Akaryakıt",
    keywords: ["benzin", "akaryakıt", "petrol"],
    svg: '<path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0v-6.998a2 2 0 0 0-.59-1.42L18 5"/><path d="M14 21V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16"/><path d="M2 21h13"/><path d="M3 9h11"/>',
  },
  anchor: {
    label: "Marina / liman",
    keywords: ["marina", "liman", "iskele"],
    svg: '<path d="M12 6v16"/><path d="m19 13 2-1a9 9 0 0 1-18 0l2 1"/><path d="M9 11h6"/><circle cx="12" cy="4" r="2"/>',
  },
  "car-taxi-front": {
    label: "Taksi",
    keywords: ["taksi", "taxi"],
    svg: '<path d="M10 2h4"/><path d="m21 8-2 2-1.5-3.7A2 2 0 0 0 15.646 5H8.4a2 2 0 0 0-1.903 1.257L5 10 3 8"/><path d="M7 14h.01"/><path d="M17 14h.01"/><rect width="18" height="8" x="3" y="10" rx="2"/><path d="M5 18v2"/><path d="M19 18v2"/>',
  },
  sailboat: {
    label: "Tekne turu",
    keywords: ["tekne turu", "koy", "gulet"],
    svg: '<path d="M10 2v15"/><path d="M7 22a4 4 0 0 1-4-4 1 1 0 0 1 1-1h16a1 1 0 0 1 1 1 4 4 0 0 1-4 4z"/><path d="M9.159 2.46a1 1 0 0 1 1.521-.193l9.977 8.98A1 1 0 0 1 20 13H4a1 1 0 0 1-.824-1.567z"/>',
  },
  "circle-check": {
    label: "Genel (onay)",
    keywords: [],
    svg: '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>',
  },
} as const satisfies Record<string, FeatureIcon>;

export type FeatureIconKey = keyof typeof FEATURE_ICONS;
export const FEATURE_ICON_KEYS = Object.keys(FEATURE_ICONS) as FeatureIconKey[];
export const DEFAULT_FEATURE_ICON: FeatureIconKey = "circle-check";

export const isFeatureIconKey = (value: unknown): value is FeatureIconKey =>
  typeof value === "string" && Object.hasOwn(FEATURE_ICONS, value);

/** Almanca ve İngilizce adlar için ek anahtar kelimeler (katalog adları dile göre gelir; ikon her dilde aynı olsun). */
const FOREIGN_KEYWORDS: Partial<Record<FeatureIconKey, readonly string[]>> = {
  "waves-horizontal": ["meer", "strand", "meerblick", "sea view"],
  "waves-arrow-up": [
    "beheizt",
    "beheizter innenpool",
    "beheizter pool",
    "heated pool",
    "heated indoor pool",
    "poolheizung",
  ],
  "waves-ladder": ["schwimmbad"],
  bath: [
    "whirlpool",
    "jacuzzi",
    "hamam",
    "hammam",
    "badewanne",
    "hot tub",
    "türkisches bad",
    "turkish bath",
    "türk hamamı",
  ],
  "shower-head": ["dusche", "shower"],
  droplet: ["wasser", "water", "wasserverbrauch", "su kullanımı"],
  "thermometer-sun": ["dampfbad", "steam room"],
  "tree-pine": ["naturblick", "wald", "forest", "nature view"],
  "flower-2": ["garten", "garden"],
  sprout: ["gartenpflege", "garden maintenance", "garden care"],
  mountain: ["bergblick", "mountain view"],
  sun: ["terrasse", "terrace"],
  umbrella: ["sonnenschirm"],
  armchair: ["gartenmöbel", "möbel", "furniture"],
  sofa: ["wohnzimmer", "sitzecke", "living room"],
  "panels-top-left": ["balcony"],
  flame: ["grill", "barbecue", "gas", "gaz kullanımı", "tüp gaz"],
  heater: ["heizung", "kamin", "heating", "fireplace"],
  "air-vent": ["klimaanlage", "air conditioning"],
  wifi: ["wlan", "internet"],
  tv: ["fernseher", "television"],
  "monitor-play": ["kino", "kinoraum", "cinema", "sinema"],
  "gamepad-2": ["spielkonsole", "playstation"],
  baby: [
    "baby",
    "babys",
    "kinderbett",
    "hochstuhl",
    "kinderfreundlich",
    "child friendly",
    "child-friendly",
  ],
  "face-slightly-smiling": ["kinderspielplatz", "spielplatz", "playground"],
  "toy-brick": ["spielzeug", "toys"],
  dumbbell: ["fitness", "fitnessraum", "gym"],
  bike: ["fahrrad", "bicycle"],
  "table-2": [
    "tischtennis",
    "tischfußball",
    "billard",
    "billiard",
    "langırt",
    "foosball",
    "table tennis",
    "pool table",
    "table football",
  ],
  car: ["parkplatz", "parking", "garage"],
  "plug-zap": ["wallbox", "ladestation", "ev charger"],
  zap: ["tüpgaz", "strom", "stromverbrauch", "electricity", "generator", "elektrik kullanımı"],
  "shield-check": ["sicherheit", "security"],
  cctv: ["überwachungskamera"],
  utensils: ["küche", "kitchen", "geschirrspüler", "dishwasher"],
  microwave: ["mikrowelle"],
  refrigerator: ["kühlschrank", "fridge", "haushaltsgeräte", "appliances", "beyaz eşya"],
  coffee: ["kaffeemaschine", "kaffee"],
  "washing-machine": ["waschmaschine", "washing machine"],
  shirt: ["bügeleisen", "bügelbrett"],
  wind: ["haartrockner", "föhn", "hair dryer", "hairdryer"],
  sparkles: ["reinigung", "endreinigung", "cleaning"],
  bed: ["handtücher", "bettwäsche", "towels", "linen"],
  "eye-off": [
    "blickgeschützt",
    "blickgeschützter",
    "sichtgeschützt",
    "sichtgeschützter",
    "secluded",
    "privatsphäre",
  ],
  accessibility: ["barrierefrei", "rollstuhl", "wheelchair"],
  dog: ["haustier", "haustiere", "pets"],
  "cigarette-off": ["rauchen", "raucher", "smoking"],
  "volume-x": ["ruhig", "ruhige", "quiet"],
  "map-pin": ["zentral", "zentrale lage", "central location"],
  plane: ["flughafen", "airport"],
  "ear-off": ["lärm", "noise"],
  hospital: ["krankenhaus"],
  pill: ["apotheke"],
  "shopping-cart": ["supermarkt", "supermarket"],
  anchor: ["hafen", "harbour"],
  heart: ["flitterwochen"],
  "party-popper": ["party", "partys", "parties", "veranstaltung"],
  users: ["gäste", "guests", "männergruppen", "gruppen", "groups"],
};

/** Küçük harf; "I" ile "ı/i" ayrımı atılır ("Internet" ile "internet" aynı sayılır). */
const norm = (s: string) => s.toLocaleLowerCase("tr").normalize("NFC").replaceAll("ı", "i");

/** Kısa kelimeler ("gaz", "ses", "bar") yalnız sözcük başında aranır; uzunlar birleşik sözcüğün içinde de bulunur. */
const contains = (name: string, keyword: string) =>
  /^\p{L}{1,3}$/u.test(keyword)
    ? ` ${name.replace(/[^\p{L}\p{N}]+/gu, " ")}`.includes(` ${keyword}`)
    : name.includes(keyword);

/**
 * Özellik adından ikon önerisi: adın içinde geçen EN UZUN anahtar kelimenin ikonu (ör. "Isıtmalı havuz" →
 * ısıtmalı havuz, "Havuz" → havuz). Eşleşme yoksa genel onay ikonu.
 */
export function suggestFeatureIcon(
  name: string,
  fallback: FeatureIconKey = DEFAULT_FEATURE_ICON,
): FeatureIconKey {
  const n = norm(name);
  let best: FeatureIconKey = fallback;
  let bestLen = 0;
  for (const key of FEATURE_ICON_KEYS)
    for (const kw of [...FEATURE_ICONS[key].keywords, ...(FOREIGN_KEYWORDS[key] ?? [])]) {
      const k = norm(kw);
      if (k.length > bestLen && contains(n, k)) {
        best = key;
        bestLen = k.length;
      }
    }
  return best;
}

/** Kayıtlı ikon geçerliyse o; değilse addan öneri. */
export const featureIconFor = (
  icon: string | null | undefined,
  name: string,
  fallback: FeatureIconKey = DEFAULT_FEATURE_ICON,
): FeatureIconKey => (isFeatureIconKey(icon) ? icon : suggestFeatureIcon(name, fallback));

/** Katalog türüne göre eşleşme yoksa kullanılan ikon: fiyata dahil → tik, ev kuralı → bilgi, özellik → onay. */
export const CATALOG_ICON_FALLBACK = {
  features: "circle-check",
  "price-inclusions": "check",
  "house-rules": "info",
  "distance-places": "map-pin",
} as const satisfies Record<string, FeatureIconKey>;

export interface FeatureIconStyle {
  /** #rrggbb */
  readonly color: string;
  /** Piksel (16–48). */
  readonly size: number;
}
export const DEFAULT_FEATURE_ICON_STYLE: FeatureIconStyle = { color: "#5f5a54", size: 24 };

/** Tam SVG etiketi (dekoratif: aria-hidden). Renk ve boyut site ayarından. */
export function featureIconSvg(key: FeatureIconKey, style: FeatureIconStyle): string {
  const s = Math.round(style.size);
  const color = /^#[0-9a-f]{6}$/i.test(style.color)
    ? style.color
    : DEFAULT_FEATURE_ICON_STYLE.color;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${FEATURE_ICONS[key].svg}</svg>`;
}
