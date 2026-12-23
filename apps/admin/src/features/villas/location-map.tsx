import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_CENTER, fmtCoord, type LatLng } from "./location.ts";

/**
 * KONUM HARİTASI (Leaflet) — sürükle-bırak iğne. Yalnız villa formu açılınca yüklenir (React.lazy).
 *
 * - Harita: OpenStreetMap (anahtar gerektirmez).
 * - Uydu: Esri World Imagery + yer adları; yalnız ArcGIS anahtarı (ARCGIS_API_KEY) tanımlıysa görünür.
 * - İğne sürüklenir; haritaya tıklayınca iğne oraya taşınır. Konum 6 ondalıkla bildirilir.
 * - Tam ekran düğmesi (Esc ile çıkılır). Klavyeyle kullanım için konum metin kutusu formda ayrıca var.
 */
const OSM_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';
const ESRI_ATTR =
  'Powered by <a href="https://www.esri.com" target="_blank" rel="noopener noreferrer">Esri</a> | Esri, Maxar, Earthstar Geographics, and the GIS User Community';

const PIN = L.divIcon({
  className: "loc-pin",
  html: `<svg viewBox="0 0 28 40" width="28" height="40" aria-hidden="true"><path d="M14 1C7 1 1.5 6.4 1.5 13.3 1.5 22.6 14 39 14 39s12.5-16.4 12.5-25.7C26.5 6.4 21 1 14 1Z" fill="#e53935" stroke="#ffffff" stroke-width="1.5"/><circle cx="14" cy="13.5" r="4.8" fill="#7f1d1d"/></svg>`,
  iconSize: [28, 40],
  iconAnchor: [14, 39],
});

const round = (p: L.LatLng): LatLng => ({
  lat: Number(fmtCoord(p.lat)),
  lng: Number(fmtCoord(p.lng)),
});

/** Sürüklenebilir iğne; bırakılınca yeni konum bildirilir. */
function pinAt(p: LatLng, onDrop: (p: LatLng) => void) {
  const m = L.marker([p.lat, p.lng], {
    draggable: true,
    icon: PIN,
    title: "Villa konumu (sürükleyin)",
    alt: "Villa konumu",
    autoPan: true,
  });
  m.on("dragend", () => onDrop(round(m.getLatLng())));
  return m;
}

export default function LocationMap({
  value,
  onChange,
  satelliteKey,
}: {
  value: LatLng | null;
  onChange: (p: LatLng) => void;
  satelliteKey: string | null;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const layersRef = useRef<{ map: L.Layer; sat: L.Layer[] } | null>(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const [mode, setMode] = useState<"map" | "sat">("map");
  const [full, setFull] = useState(false);

  // Haritayı bir kez kur.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const start = value ?? DEFAULT_CENTER;
    const map = L.map(el, { zoomControl: true, attributionControl: true }).setView(
      [start.lat, start.lng],
      value ? 16 : 13,
    );
    map.attributionControl.setPrefix(false);
    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: OSM_ATTR,
    }).addTo(map);
    const sat = satelliteKey
      ? [
          L.tileLayer(
            `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(satelliteKey)}`,
            { maxZoom: 19, attribution: ESRI_ATTR },
          ),
          L.tileLayer(
            `https://ibasemaps-api.arcgis.com/arcgis/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(satelliteKey)}`,
            { maxZoom: 19 },
          ),
        ]
      : [];
    layersRef.current = { map: osm, sat };
    const drop = (p: LatLng) => changeRef.current(p);
    if (value) markerRef.current = pinAt(value, drop).addTo(map);
    // Haritaya tıklama: iğne oraya taşınır (yoksa yerleştirilir).
    map.on("click", (e: L.LeafletMouseEvent) => {
      const next = round(e.latlng);
      if (markerRef.current) markerRef.current.setLatLng([next.lat, next.lng]);
      else markerRef.current = pinAt(next, drop).addTo(map);
      drop(next);
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // Yalnız ilk kurulum; değer değişimi aşağıdaki etkide işlenir.
  }, [satelliteKey]);

  // Dışarıdan (metin kutusundan) gelen konumu iğneye uygula.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!value) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    const cur = markerRef.current?.getLatLng();
    if (
      cur &&
      fmtCoord(cur.lat) === fmtCoord(value.lat) &&
      fmtCoord(cur.lng) === fmtCoord(value.lng)
    )
      return;
    if (markerRef.current) markerRef.current.setLatLng([value.lat, value.lng]);
    else markerRef.current = pinAt(value, (p) => changeRef.current(p)).addTo(map);
    map.setView([value.lat, value.lng], Math.max(map.getZoom(), 15));
  }, [value]);

  // Harita / Uydu geçişi.
  useEffect(() => {
    const map = mapRef.current;
    const l = layersRef.current;
    if (!map || !l) return;
    if (mode === "sat" && l.sat.length) {
      map.removeLayer(l.map);
      for (const x of l.sat) x.addTo(map);
    } else {
      for (const x of l.sat) map.removeLayer(x);
      if (!map.hasLayer(l.map)) l.map.addTo(map);
    }
  }, [mode]);

  /* Tam ekran: tarayıcının Fullscreen API'si (her katmanın üstünde açılır, Esc ile kapanır). Desteklemeyen
     tarayıcılarda (ör. iPhone Safari) sayfayı kaplayan sabit konum yedeği kullanılır. */
  const native = typeof document !== "undefined" && Boolean(document.fullscreenEnabled);
  const toggleFull = () => {
    const el = wrapRef.current;
    if (native && el) {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void el.requestFullscreen().catch(() => setFull(true));
    } else setFull((f) => !f);
  };
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => mapRef.current?.invalidateSize(), 80);
    if (!full || document.fullscreenElement) return () => window.clearTimeout(t);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    document.body.classList.add("loc-map-lock");
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("loc-map-lock");
    };
  }, [full]);

  return (
    <div ref={wrapRef} className={`loc-map ${full ? "is-full" : ""}`}>
      <div ref={boxRef} className="loc-map-canvas" aria-label="Konum haritası" />
      {satelliteKey ? (
        <div className="loc-map-modes" role="group" aria-label="Harita görünümü">
          <button
            type="button"
            aria-pressed={mode === "map"}
            className={mode === "map" ? "is-on" : ""}
            onClick={() => setMode("map")}
          >
            Harita
          </button>
          <button
            type="button"
            aria-pressed={mode === "sat"}
            className={mode === "sat" ? "is-on" : ""}
            onClick={() => setMode("sat")}
          >
            Uydu
          </button>
        </div>
      ) : null}
      <button
        type="button"
        className="loc-map-full"
        aria-label={full ? "Tam ekrandan çık" : "Tam ekran"}
        aria-pressed={full}
        onClick={toggleFull}
      >
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
          {full ? (
            <path
              d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
          ) : (
            <path
              d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
          )}
        </svg>
      </button>
    </div>
  );
}
