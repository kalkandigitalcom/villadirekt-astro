import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrackers, toolIds, toolNames } from "../src/lib/trackers.ts";

const IDS = {
  ga4Id: "G-ABC123DEF4",
  clarityId: "abcd1234ef",
  googleAdsId: "AW-123456789",
  googleAdsLabel: "AbC-D_efG-h12",
  metaPixelId: "123456789012345",
  tiktokPixelId: "C4ABCDEFGH1234567890",
};
let scripts: string[] = [];
let win: Record<string, unknown> & { dataLayer?: unknown[] };
const layer = () => (win.dataLayer ?? []).map((x) => Array.from(x as ArrayLike<unknown>));

beforeEach(() => {
  scripts = [];
  win = {};
  vi.stubGlobal("document", {
    createElement: () => ({}),
    head: { appendChild: (s: { src: string }) => scripts.push(s.src) },
  });
});
afterEach(() => vi.unstubAllGlobals());
const make = () => createTrackers(IDS, win as unknown as Window);

describe("izleme araçları", () => {
  it("izin yoksa hiçbir betik yüklenmez, bildirim gitmez", () => {
    const t = make();
    t.apply({ analytics: false, marketing: false });
    expect(scripts).toEqual([]);
    expect(t.event("reservation_request", 100)).toBe(false);
  });
  it("yalnız analiz izni: Google Analytics ve Clarity; reklam araçları yok", () => {
    make().apply({ analytics: true, marketing: false });
    expect(scripts).toHaveLength(2);
    expect(scripts.join()).toContain("gtag/js?id=G-ABC123DEF4");
    expect(scripts.join()).toContain("clarity.ms/tag/abcd1234ef");
    expect(layer().some((x) => x[1] === "AW-123456789")).toBe(false);
  });
  it("tam izin: hepsi bir kez yüklenir; talep doğru adla ve lira olarak gider", () => {
    const t = make();
    t.apply({ analytics: true, marketing: true });
    t.apply({ analytics: true, marketing: true });
    expect(scripts).toHaveLength(4);
    expect(t.event("reservation_request", 1234500)).toBe(true);
    const events = layer().filter((x) => x[0] === "event");
    expect(events).toEqual([
      ["event", "reservation_request", { value: 12345, currency: "TRY", send_to: "G-ABC123DEF4" }],
      [
        "event",
        "conversion",
        { value: 12345, currency: "TRY", send_to: "AW-123456789/AbC-D_efG-h12" },
      ],
    ]);
    const fbq = win["fbq"] as { queue: unknown[][] };
    expect(fbq.queue.map((x) => x[0] + ":" + String(x[1]))).toEqual([
      "set:autoConfig",
      "init:123456789012345",
      "track:PageView",
      "consent:grant",
      "track:Lead",
    ]);
    expect((win["ttq"] as unknown[][]).at(-1)).toEqual([
      "track",
      "SubmitForm",
      { value: 12345, currency: "TRY", content_name: "reservation_request" },
    ]);
  });
  it("WhatsApp tıklaması Google Ads dönüşümü sayılmaz", () => {
    const t = make();
    t.apply({ analytics: false, marketing: true });
    t.event("whatsapp_click");
    expect(layer().filter((x) => x[0] === "event")).toEqual([]);
  });
  it("izin geri alınınca bildirimler durur, araçlara red iletilir", () => {
    const t = make();
    t.apply({ analytics: true, marketing: true });
    t.apply({ analytics: false, marketing: false });
    expect(t.event("contact_message")).toBe(false);
    expect(win["ga-disable-G-ABC123DEF4"]).toBe(true);
    expect((win["fbq"] as { queue: unknown[][] }).queue.at(-1)).toEqual(["consent", "revoke"]);
  });
  it("bozuk kodlar atılır; hiç araç yoksa null; adlar kategoriye ayrılır", () => {
    expect(toolIds({ gtmId: null, metaPixelId: "'x" })).toBeNull();
    expect(toolIds({ gtmId: null, googleVerification: "a".repeat(30) })).toBeNull();
    expect(toolNames(toolIds({ gtmId: null, ...IDS })!)).toEqual({
      analytics: ["Google Analytics", "Microsoft Clarity"],
      marketing: ["Google Ads", "Meta Pixel", "TikTok Pixel"],
    });
  });
});
