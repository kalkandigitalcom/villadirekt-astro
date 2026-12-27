import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEATURE_ICON,
  FEATURE_ICON_KEYS,
  FEATURE_ICONS,
  featureIconFor,
  featureIconSvg,
  suggestFeatureIcon,
} from "../src/feature-icons.ts";

describe("özellik ikonları", () => {
  it("her ikonun adı ve çizimi var", () => {
    expect(FEATURE_ICON_KEYS.length).toBeGreaterThan(60);
    for (const k of FEATURE_ICON_KEYS) {
      expect(FEATURE_ICONS[k].label.length, k).toBeGreaterThan(1);
      expect(FEATURE_ICONS[k].svg, k).toMatch(
        /^<(path|circle|rect|line|polyline|polygon|ellipse) /,
      );
    }
  });

  it("addan öneri: en uzun anahtar kelime kazanır; Türkçe büyük harf; eşleşme yoksa genel ikon", () => {
    expect(suggestFeatureIcon("Özel Havuz")).toBe("waves-ladder");
    expect(suggestFeatureIcon("Isıtmalı Havuz")).toBe("waves-arrow-up");
    expect(suggestFeatureIcon("Deniz Manzarası")).toBe("waves-horizontal");
    expect(suggestFeatureIcon("Şehir Manzarası")).toBe("building");
    expect(suggestFeatureIcon("Doğa Manzarası")).toBe("tree-pine");
    expect(suggestFeatureIcon("Barbekü (Mangal)")).toBe("flame");
    expect(suggestFeatureIcon("Çocuk Oyun Alanı")).toBe("face-slightly-smiling");
    expect(suggestFeatureIcon("Full Eşyalı ve Mobilyalı")).toBe("armchair");
    expect(suggestFeatureIcon("Havuz ve Bahçe Bakımı")).toBe("sprout");
    expect(suggestFeatureIcon("WiFi")).toBe("wifi");
    expect(suggestFeatureIcon("Klima")).toBe("air-vent");
    expect(suggestFeatureIcon("Beyaz Eşya")).toBe("refrigerator");
    expect(suggestFeatureIcon("Bilinmeyen şey")).toBe(DEFAULT_FEATURE_ICON);
    // Fiyata dahil / ev kuralları
    expect(suggestFeatureIcon("Elektrik & Su & Gaz Giderleri")).toBe("zap");
    expect(suggestFeatureIcon("Günlük Havuz Temizliği")).toBe("sparkles");
    expect(suggestFeatureIcon("7/24 Destek")).toBe("headset");
    expect(suggestFeatureIcon("Sigara İçilmez")).toBe("cigarette-off");
    expect(suggestFeatureIcon("Parti yapılmaz")).toBe("party-popper");
    expect(suggestFeatureIcon("Evcil hayvan kabul edilmez")).toBe("dog");
    expect(suggestFeatureIcon("Giriş saati 16:00")).toBe("clock");
    expect(suggestFeatureIcon("Tüpgaz", "check")).toBe("zap");
    expect(suggestFeatureIcon("Havlu değişimi", "check")).toBe("bed");
    expect(suggestFeatureIcon("Bilinmeyen", "check")).toBe("check");
    // Mesafe yerleri
    expect(suggestFeatureIcon("Şehir Merkezi", "map-pin")).toBe("map-pin");
    expect(suggestFeatureIcon("Market", "map-pin")).toBe("shopping-cart");
    expect(suggestFeatureIcon("Plaj", "map-pin")).toBe("waves-horizontal");
    expect(suggestFeatureIcon("Havalimanı", "map-pin")).toBe("plane");
    expect(suggestFeatureIcon("Hastane", "map-pin")).toBe("hospital");
    expect(suggestFeatureIcon("Restoran", "map-pin")).toBe("utensils-crossed");
    expect(suggestFeatureIcon("Kalkan Marina", "map-pin")).toBe("anchor");
  });

  it("kayıtlı geçerli ikon önce; geçersiz ikon addan öneriye düşer", () => {
    expect(featureIconFor("flame", "Klima")).toBe("flame");
    expect(featureIconFor("yok-boyle", "Klima")).toBe("air-vent");
    expect(featureIconFor(null, "Klima")).toBe("air-vent");
  });

  it("SVG: renk ve boyut uygulanır; geçersiz renk varsayılana döner; dekoratif", () => {
    const svg = featureIconSvg("wifi", { color: "#112233", size: 28 });
    expect(svg).toContain('width="28"');
    expect(svg).toContain('stroke="#112233"');
    expect(svg).toContain('aria-hidden="true"');
    expect(featureIconSvg("wifi", { color: "red;x", size: 20 })).toContain('stroke="#5f5a54"');
  });
});

describe("Almanca ve İngilizce adlar", () => {
  it.each([
    ["WLAN", "wifi"],
    ["Haartrockner", "wind"],
    ["Türkisches Bad", "bath"],
    ["Kinderspielplatz", "face-slightly-smiling"],
    ["Tischfußball", "table-2"],
    ["Tischtennis", "table-2"],
    ["Fitnessraum", "dumbbell"],
    ["Whirlpool", "bath"],
    ["Generator", "zap"],
    ["Geräumiger Garten", "flower-2"],
    ["Zentrale Lage", "map-pin"],
    ["Außenparkplatz", "car"],
    ["Sauna", "thermometer-sun"],
    ["Kinoraum", "monitor-play"],
    ["Grill", "flame"],
    ["Billard", "table-2"],
    ["Blickgeschützter Pool", "eye-off"],
    ["Doppel-Whirlpool", "bath"],
    ["Handtücher / Bettwäsche", "bed"],
    ["Beheizter Innenpool", "waves-arrow-up"],
    ["Haushaltsgeräte", "refrigerator"],
    ["Reinigung bei Ankunft", "sparkles"],
    ["Pool- & Gartenpflege", "sprout"],
    ["Internet", "wifi"],
    ["Wasserverbrauch", "droplet"],
    ["Stromverbrauch", "zap"],
    ["Gas", "flame"],
    ["Rauchen in Innenräumen nicht erlaubt", "cigarette-off"],
    ["Keine Haustiere erlaubt", "dog"],
    ["Keine Partys erlaubt", "party-popper"],
    ["Keine zusätzlichen Gäste erlaubt", "users"],
    ["Für Babys geeignet (0–2)", "baby"],
    ["Kinderfreundlich (2–12)", "baby"],
    ["Keine Männergruppen erlaubt", "users"],
    ["Hair dryer", "wind"],
    ["Barrierefrei", "accessibility"],
    ["Havaalanı (Dalaman)", "plane"],
    ["Otobüs Terminali", "bus"],
    ["Busbahnhof", "bus"],
  ])("%s → %s", (name, icon) => {
    expect(featureIconFor("", name)).toBe(icon);
  });
});
