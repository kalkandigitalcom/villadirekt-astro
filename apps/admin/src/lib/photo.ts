/**
 * Fotoğrafı okunur boyuta küçültüp JPEG'e çevirir (base64). Yeniden çizildiği için dosyadaki konum gibi gizli
 * bilgiler gitmez. Tarayıcının açamadığı dosyada hata verir.
 */
const EDGE = 1800;
const MAX_CHARS = 1_800_000;

export async function photoToJpeg(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas");
  g.fillStyle = "#fff"; // saydam ekran görüntüsü siyah çıkmasın
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.86, 0.7, 0.5]) {
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    if (data && data.length <= MAX_CHARS) return data;
  }
  throw new Error("too_large");
}
