// @vitest-environment node
import { deflateRawSync } from "node:zlib";
import { expect, it } from "vitest";
import { readZips } from "../src/features/villas/zip-photos.ts";
import { openZip } from "../src/lib/zip.ts";

interface Item {
  path: string;
  body: string;
  store?: boolean;
  locked?: boolean;
  /** Listede yazan (yanlış) boyut. */
  claim?: number;
}

function zipOf(items: Item[], zip64 = false): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const it of items) {
    const name = Buffer.from(it.path);
    const raw = Buffer.from(it.body);
    const data = it.store ? raw : deflateRawSync(raw);
    const size = it.claim ?? raw.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(it.locked ? 1 : 0, 8);
    c.writeUInt16LE(it.store ? 0 : 8, 10);
    c.writeUInt32LE(zip64 ? 0xffffffff : data.length, 20);
    c.writeUInt32LE(zip64 ? 0xffffffff : size, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    let extra = Buffer.alloc(0);
    if (zip64) {
      extra = Buffer.alloc(28);
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(size), 4);
      extra.writeBigUInt64LE(BigInt(data.length), 12);
      extra.writeBigUInt64LE(BigInt(offset), 20);
      c.writeUInt16LE(28, 30);
    }
    parts.push(local, name, data);
    central.push(c, name, extra);
    offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(zip64 ? 0xffffffff : dir.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  if (!zip64) return Buffer.concat([...parts, dir, end]);
  const end64 = Buffer.alloc(56);
  end64.writeUInt32LE(0x06064b50, 0);
  end64.writeBigUInt64LE(BigInt(dir.length), 40);
  end64.writeBigUInt64LE(BigInt(offset), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(offset + dir.length), 8);
  return Buffer.concat([...parts, dir, end64, locator, end]);
}
const file = (b: Buffer, name = "villa.zip") => new File([new Uint8Array(b)], name);

it.each([false, true])("sıkıştırılmış ve düz dosyayı okur (ZIP64: %s)", async (big) => {
  const entries = await openZip(
    file(
      zipOf(
        [
          { path: "Villa/", body: "", store: true },
          { path: "Villa/Çatı.jpg", body: "a".repeat(5000) },
          { path: "Villa/b.png", body: "düz", store: true },
        ],
        big,
      ),
    ),
  );
  expect(entries.map((e) => [e.path, e.size])).toEqual([
    ["Villa/Çatı.jpg", 5000],
    ["Villa/b.png", 4],
  ]);
  expect(await (await entries[0]!.read()).text()).toBe("a".repeat(5000));
  expect(await (await entries[1]!.read()).text()).toBe("düz");
});

it("bozuk, yarım, şişirilmiş ve şifreli ZIP anlaşılır hata verir", async () => {
  const ok = zipOf([{ path: "a.jpg", body: "x".repeat(999) }]);
  await expect(openZip(file(Buffer.from("merhaba")))).rejects.toThrow("ZIP dosyası açılamadı");
  await expect(openZip(file(ok.subarray(0, ok.length - 40)))).rejects.toThrow("açılamadı");
  const [bomb] = await openZip(file(zipOf([{ path: "a.jpg", body: "x".repeat(999), claim: 5 }])));
  await expect(bomb!.read()).rejects.toThrow("açılamadı");
  const [locked] = await openZip(file(zipOf([{ path: "a.jpg", body: "x", locked: true }])));
  await expect(locked!.read()).rejects.toThrow("şifreli");
});

it("yalnız fotoğraflar listelenir; ad sırası sayıya göre; gizli dosyalar sayılmaz", async () => {
  const { list, files } = await readZips([
    file(
      zipOf([
        { path: "f/IMG_10.jpg", body: "10" },
        { path: "f/IMG_2.JPG", body: "2" },
        { path: "f/tel.HEIC", body: "h" },
        { path: "f/tur.mp4", body: "v" },
        { path: "f/.DS_Store", body: "s" },
        { path: "__MACOSX/f/._IMG_2.JPG", body: "m" },
      ]),
    ),
    file(zipOf([{ path: "f/IMG_3.webp", body: "3" }]), "iki.zip"),
  ]);
  expect(list.photos.map((p) => [p.name, p.issue !== null])).toEqual([
    ["IMG_2.JPG", false],
    ["IMG_3.webp", false],
    ["IMG_10.jpg", false],
    ["tel.HEIC", true],
  ]);
  expect(list).toMatchObject({ skipped: 1, folder: "2 ZIP dosyası" });
  const blob = await files.get(list.photos[0]!.fileId)!();
  expect([blob.type, await blob.text()]).toEqual(["image/jpeg", "2"]);
});
