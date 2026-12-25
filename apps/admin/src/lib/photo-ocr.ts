import coreUrl from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import workerUrl from "tesseract.js/dist/worker.min.js?url";
import { assembleOcr, type OcrWord } from "./ocr-assemble.ts";

/**
 * Fotoğraftaki yazıyı tarayıcıda okur (Tesseract). Anahtar ve hesap gerekmez, fotoğraf bilgisayardan çıkmaz.
 * Basılı listede ve ekran görüntüsünde iyidir, el yazısında zorlanır. Bu yüzden fotoğraf iki ayrı temizlikle altı
 * kez okunur ve sayılar oylanır (bkz. `ocr-assemble.ts`). Okuyucu dosyaları (≈6 MB) yalnız kullanılınca iner.
 */
const EDGE = 2600;

/** Gölge ve kâğıt rengini siler: her nokta çevresinin ortalamasına göre değerlendirilir. */
function cleanUp(image: ImageData): { gray: ImageData; ink: ImageData } {
  const { width: w, height: h, data } = image;
  const g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++)
    g[i] =
      (299 * (data[i * 4] ?? 0) + 587 * (data[i * 4 + 1] ?? 0) + 114 * (data[i * 4 + 2] ?? 0)) /
      1000;
  const sum = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let line = 0;
    for (let x = 0; x < w; x++) {
      line += g[y * w + x] ?? 0;
      sum[(y + 1) * (w + 1) + x + 1] = (sum[y * (w + 1) + x + 1] ?? 0) + line;
    }
  }
  const R = 40;
  const gray = new ImageData(w, h);
  const ink = new ImageData(w, h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R);
    const y1 = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R);
      const x1 = Math.min(w, x + R + 1);
      const total =
        (sum[y1 * (w + 1) + x1] ?? 0) -
        (sum[y0 * (w + 1) + x1] ?? 0) -
        (sum[y1 * (w + 1) + x0] ?? 0) +
        (sum[y0 * (w + 1) + x0] ?? 0);
      const mean = Math.max(1, total / ((x1 - x0) * (y1 - y0)));
      const v = g[y * w + x] ?? 0;
      const i = (y * w + x) * 4;
      gray.data.fill(Math.min(255, (v / mean) * 200), i, i + 3);
      ink.data.fill(v < mean * 0.8 ? 0 : 255, i, i + 3);
      gray.data[i + 3] = ink.data[i + 3] = 255;
    }
  }
  return { gray, ink };
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) throw new Error("canvas");
  return { canvas, g };
}

/** `onProgress`: 0–1. */
export async function readPhotoLocally(
  file: Blob,
  onProgress: (done: number) => void,
): Promise<string> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = EDGE / Math.max(bitmap.width, bitmap.height);
  const { canvas, g } = canvasOf(
    Math.round(bitmap.width * scale),
    Math.round(bitmap.height * scale),
  );
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const cleaned = cleanUp(g.getImageData(0, 0, canvas.width, canvas.height));
  const draw = (data: ImageData) => {
    const target = canvasOf(data.width, data.height);
    target.g.putImageData(data, 0, 0);
    return target.canvas;
  };
  const gray = draw(cleaned.gray);
  const ink = draw(cleaned.ink);

  const { createWorker, PSM } = await import("tesseract.js");
  const absolute = (path: string) => new URL(path, window.location.origin).href;
  const worker = await createWorker("tur", 1, {
    workerPath: absolute(workerUrl),
    corePath: absolute(coreUrl),
    langPath: absolute("/assets/ocr-1"),
    workerBlobURL: false,
  });
  try {
    const runs = [
      [gray, PSM.AUTO],
      [gray, PSM.SINGLE_COLUMN],
      [gray, PSM.SINGLE_BLOCK],
      [ink, PSM.SINGLE_COLUMN],
      [ink, PSM.SINGLE_BLOCK],
      [ink, PSM.SPARSE_TEXT],
    ] as const;
    const passes: OcrWord[][] = [];
    for (const [image, mode] of runs) {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await worker.recognize(image, {}, { blocks: true });
      passes.push(
        (data.blocks ?? []).flatMap((b) =>
          b.paragraphs.flatMap((p) =>
            p.lines.flatMap((l) =>
              l.words.map((x) => ({
                text: x.text,
                conf: x.confidence,
                ...x.bbox,
                slope: (l.baseline.y1 - l.baseline.y0) / Math.max(1, l.baseline.x1 - l.baseline.x0),
                lw: l.bbox.x1 - l.bbox.x0,
              })),
            ),
          ),
        ),
      );
      onProgress(passes.length / runs.length);
    }
    return assembleOcr(passes);
  } finally {
    await worker.terminate();
  }
}
