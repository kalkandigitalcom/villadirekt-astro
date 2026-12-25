/**
 * ZIP OKUYUCU (tarayıcıda). Dosyanın tamamı belleğe alınmaz: önce sondaki içindekiler listesi, sonra yalnız istenen
 * dosya okunur; böylece birkaç GB'lık Drive arşivleri de açılır. Google Drive'ın büyük arşivleri ZIP64'tür.
 */
export interface ZipEntry {
  /** Klasörüyle birlikte tam ad. */
  path: string;
  size: number;
  read: () => Promise<Blob>;
}

export class ZipError extends Error {}
const broken = () =>
  new ZipError("ZIP dosyası açılamadı. İnmesi yarım kalmış olabilir, yeniden indirip deneyin.");

const EOCD = 0x06054b50;
const EOCD64_LOCATOR = 0x07064b50;
const EOCD64 = 0x06064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_DIRECTORY = 64 * 1024 * 1024;

const view = async (file: Blob, from: number, to: number) => {
  if (from < 0 || to > file.size || to < from) throw broken();
  return new DataView(await file.slice(from, to).arrayBuffer());
};
const u64 = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

async function directory(file: Blob) {
  // Bitiş kaydı en sondadır; ardında en çok 64 KB'lık bir not olabilir.
  const from = Math.max(0, file.size - 65_557);
  const tail = await view(file, from, file.size);
  let at = tail.byteLength - 22;
  while (at >= 0 && tail.getUint32(at, true) !== EOCD) at--;
  if (at < 0) throw broken();
  let size = tail.getUint32(at + 12, true);
  let offset = tail.getUint32(at + 16, true);
  if (at >= 20 && tail.getUint32(at - 20, true) === EOCD64_LOCATOR) {
    const pos = u64(tail, at - 12);
    const end = await view(file, pos, pos + 56);
    if (end.getUint32(0, true) !== EOCD64) throw broken();
    size = u64(end, 40);
    offset = u64(end, 48);
  }
  if (size > MAX_DIRECTORY) throw broken();
  return view(file, offset, offset + size);
}

async function readEntry(
  file: Blob,
  entry: { offset: number; packed: number; size: number; method: number },
): Promise<Blob> {
  const head = await view(file, entry.offset, entry.offset + 30);
  if (head.getUint32(0, true) !== LOCAL) throw broken();
  const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const packed = file.slice(start, start + entry.packed);
  if (packed.size !== entry.packed) throw broken();
  if (entry.method === 0) return packed;
  if (entry.method !== 8) throw new ZipError("Bu ZIP'in sıkıştırma türü desteklenmiyor.");
  // Listede yazan boyuttan fazlası açılmaz (şişirilmiş arşive karşı).
  let size = 0;
  const limit = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, out) {
      size += chunk.byteLength;
      if (size > entry.size) out.error(broken());
      else out.enqueue(chunk);
    },
  });
  try {
    const blob = await new Response(
      packed.stream().pipeThrough(new DecompressionStream("deflate-raw")).pipeThrough(limit),
    ).blob();
    if (blob.size !== entry.size) throw broken();
    return blob;
  } catch {
    throw broken();
  }
}

export async function openZip(file: Blob): Promise<ZipEntry[]> {
  const dir = await directory(file);
  const utf8 = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = 0;
  while (at + 46 <= dir.byteLength && dir.getUint32(at, true) === CENTRAL) {
    const flags = dir.getUint16(at + 8, true);
    const method = dir.getUint16(at + 10, true);
    let packed = dir.getUint32(at + 20, true);
    let size = dir.getUint32(at + 24, true);
    const nameLength = dir.getUint16(at + 28, true);
    const extraLength = dir.getUint16(at + 30, true);
    const commentLength = dir.getUint16(at + 32, true);
    let offset = dir.getUint32(at + 42, true);
    const extraAt = at + 46 + nameLength;
    const next = extraAt + extraLength + commentLength;
    if (next > dir.byteLength) throw broken();
    const path = utf8.decode(new Uint8Array(dir.buffer, at + 46, nameLength));
    // ZIP64: 32 bite sığmayan değerler ek alanda, sabit sırayla.
    for (let x = extraAt; x + 4 <= extraAt + extraLength;) {
      const id = dir.getUint16(x, true);
      const length = dir.getUint16(x + 2, true);
      if (id === 1) {
        let p = x + 4;
        const end = Math.min(p + length, extraAt + extraLength);
        const take = (now: number) => {
          if (now !== 0xffffffff || p + 8 > end) return now;
          p += 8;
          return u64(dir, p - 8);
        };
        size = take(size);
        packed = take(packed);
        offset = take(offset);
      }
      x += 4 + length;
    }
    at = next;
    if (path.endsWith("/")) continue;
    entries.push({
      path,
      size,
      read: async () => {
        if (flags & 1) throw new ZipError("Bu ZIP şifreli. Şifresiz gönderilmesini isteyin.");
        return readEntry(file, { offset, packed, size, method });
      },
    });
  }
  return entries;
}
