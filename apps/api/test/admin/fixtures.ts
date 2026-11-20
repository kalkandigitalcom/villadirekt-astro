import sharp from "sharp";
import type { LoggedIn, TestEnv } from "./harness.ts";

/** GPS ve kamera bilgisi içeren örnek JPEG (meta veri temizliğini test etmek için). */
export async function sampleJpeg(width = 2400, height = 1600, withGps = true): Promise<Buffer> {
  let img = sharp({
    create: { width, height, channels: 3, background: { r: 30, g: 120, b: 200 } },
  }).jpeg();
  if (withGps)
    img = img.withExif({
      IFD0: { Make: "TestCam" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "36/1 15/1 0/1" },
    });
  return img.toBuffer();
}

export const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;

export async function expectStatus(res: Response, status: number): Promise<Response> {
  if (res.status !== status)
    throw new Error(`beklenen ${status}, gelen ${res.status}: ${await res.text()}`);
  return res;
}

export async function createRegion(
  user: LoggedIn,
  name: string,
  parentId: string | null = null,
): Promise<string> {
  const res = await expectStatus(
    await user.client.post("/regions", { parentId, translations: [{ locale: "tr", name }] }),
    201,
  );
  return (await json<{ id: string }>(res)).id;
}

export interface VillaDoc {
  id: string;
  revision: number;
  [key: string]: unknown;
}

export async function createVilla(
  user: LoggedIn,
  title: string,
  regionId: string | null = null,
): Promise<VillaDoc> {
  const res = await expectStatus(
    await user.client.post("/villas", {
      realTitle: title,
      regionId,
      translations: [{ locale: "tr", title }],
    }),
    201,
  );
  return json<VillaDoc>(res);
}

/** Kaydetme belgesi: mevcut detaydan, değişikliklerle. */
export function saveBody(doc: Record<string, unknown>, changes: Record<string, unknown> = {}) {
  const pick = (k: string) => doc[k];
  return {
    expectedRevision: doc["revision"],
    realTitle: pick("realTitle"),
    regionId: pick("regionId"),
    ownerId: pick("ownerId"),
    maxGuests: pick("maxGuests"),
    bedrooms: pick("bedrooms"),
    bathrooms: pick("bathrooms"),
    bedroomLayout: pick("bedroomLayout"),
    bathroomLayout: pick("bathroomLayout"),
    pricingCurrency: pick("pricingCurrency"),
    cleaningFeeMinor: pick("cleaningFeeMinor"),
    cleaningCurrency: pick("cleaningCurrency"),
    cleaningWaivedFromNights: pick("cleaningWaivedFromNights"),
    depositMinor: pick("depositMinor"),
    depositCurrency: pick("depositCurrency"),
    poolHeatingFeeMinor: pick("poolHeatingFeeMinor"),
    poolHeatingCurrency: pick("poolHeatingCurrency"),
    poolHeatingMonths: pick("poolHeatingMonths"),
    minimumStayNights: pick("minimumStayNights"),
    prepaymentRateBp: pick("prepaymentRateBp"),
    commissionRateBp: pick("commissionRateBp"),
    latitude: doc["latitude"] === null ? null : Number(doc["latitude"]),
    longitude: doc["longitude"] === null ? null : Number(doc["longitude"]),
    tourismDocumentNumber: pick("tourismDocumentNumber"),
    noindex: pick("noindex"),
    sortOrder: pick("sortOrder"),
    translations: (doc["translations"] as Record<string, unknown>[]).map((t) => ({
      locale: t["locale"],
      title: t["title"],
      slug: t["slug"],
      description: t["description"],
      badge: t["badge"],
      seoTitle: t["seoTitle"],
      seoDescription: t["seoDescription"],
    })),
    typeIds: pick("typeIds"),
    featureIds: pick("featureIds"),
    ruleIds: pick("ruleIds"),
    inclusionIds: pick("inclusionIds"),
    pools: (doc["pools"] as Record<string, unknown>[]).map((p) => ({
      ...p,
      widthM: p["widthM"] === null ? null : Number(p["widthM"]),
      lengthM: p["lengthM"] === null ? null : Number(p["lengthM"]),
      depthM: p["depthM"] === null ? null : Number(p["depthM"]),
    })),
    distances: pick("distances"),
    videos: pick("videos"),
    ...changes,
  };
}

/** İmzalı bağlantıyla yükleme + tamamlama (tarayıcının yaptığı). */
export async function uploadImage(
  env: TestEnv,
  user: LoggedIn,
  villaId: string,
  body?: Buffer,
  contentType = "image/jpeg",
) {
  const file = body ?? (await sampleJpeg());
  const start = await expectStatus(
    await user.client.post(`/villas/${villaId}/images/uploads`, {
      contentType,
      byteSize: file.length,
    }),
    201,
  );
  const { imageId, upload } = await json<{ imageId: string; upload: { url: string } }>(start);
  env.storage.simulateUpload(upload.url, file, contentType);
  const done = await user.client.post(`/villas/${villaId}/images/${imageId}/complete`);
  return { imageId, response: done };
}
