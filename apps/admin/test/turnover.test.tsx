import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { blockKind, daySplit, type CalBlock } from "../src/features/calendar.ts";
import { occupancyRules } from "../src/features/reservations/occupancy-calendar.tsx";
import { reservation, VILLA } from "./fixtures.ts";
import { ALL, me, mockApi, renderAt, villasLoaded, pickVilla } from "./harness.tsx";

/*
 * Aynı gün çıkış–giriş: konaklama [giriş, çıkış). Çıkış günü geceye dahil değil; gecesi boşsa aynı gün giriş
 * yapılabilir. Sınır günleri çapraz bölünür. Admin formu (doluluk katmanı + düzenlemede kendi kaydı hariç) ve
 * takvim ekranı.
 */
afterEach(() => cleanup());

const blk = (o: Partial<CalBlock>): CalBlock => ({
  id: "b",
  kind: "reservation",
  checkIn: "2027-08-10",
  checkOut: "2027-08-15",
  firstNight: "2027-08-10",
  lastNight: "2027-08-14",
  nights: 5,
  ...o,
});
const REZ1 = blk({
  id: "r1",
  reservationId: "aaaaaaaa-0000-4000-8000-000000000001",
  code: "REZ-1",
  status: "confirmed",
});
const OWNER = blk({
  id: "o1",
  kind: "owner",
  note: "Bakım",
  checkIn: "2027-08-20",
  checkOut: "2027-08-22",
  firstNight: "2027-08-20",
  lastNight: "2027-08-21",
  nights: 2,
});
const snap = {
  accommodationTryMinor: 500_000,
  discountAmountTryMinor: null,
  cleaningTryMinor: 0,
  poolHeatingTryMinor: 0,
  totalTryMinor: 500_000,
  prepaymentTryMinor: 150_000,
  remainingTryMinor: 350_000,
  depositTryMinor: null,
  exchangeRate: null,
  quoteCurrency: "TRY",
};
const base = (blocks: CalBlock[], extra = {}) => ({
  "GET /me": {
    body: me([
      ...ALL,
      "reservations.create",
      "reservations.update",
      "availability.create",
      "availability.update",
    ]),
  },
  "GET /villas/options": {
    body: {
      items: [
        {
          id: VILLA,
          realTitle: "Villa Mavi",
          title: "Mavi",
          isActive: true,
          deletedAt: null,
          maxGuests: 6,
        },
      ],
    },
  },
  "GET /payments/methods": { body: { items: [] } },
  "POST /reservations/quote": {
    body: { available: true, violations: [], prepayment: snap, fullPayment: snap },
  },
  "GET /villas/*/calendar": { body: { blocks, conflicts: [] } },
  ...extra,
});
const day = (iso: string) =>
  document.querySelector<HTMLButtonElement>(`.dp-pop button[data-day="${iso}"]`)!;

describe("daySplit — çapraz gün (yalnız sınır günleri)", () => {
  const next = blk({ id: "r2", code: "REZ-2", checkIn: "2027-08-15", checkOut: "2027-08-20" });
  it("çıkış günü sol üst, giriş günü sağ alt, devir günü iki yarı; ara günler ve boş günler bölünmez", () => {
    expect(daySplit([REZ1], "2027-08-15")).toMatchObject({
      out: { id: "r1" },
      in: null,
      tl: "confirmed",
      br: "free",
    });
    expect(daySplit([REZ1], "2027-08-10")).toMatchObject({
      out: null,
      in: { id: "r1" },
      tl: "free",
      br: "confirmed",
    });
    expect(daySplit([REZ1, next], "2027-08-15")).toMatchObject({
      out: { id: "r1" },
      in: { id: "r2" },
    });
    expect(daySplit([REZ1], "2027-08-12")).toBeNull();
    expect(daySplit([REZ1], "2027-08-25")).toBeNull();
  });
  it("gece başka bir blokla sürüyorsa bölünmez (ör. çakışan harici olay)", () => {
    const ext = blk({ id: "e1", kind: "external", checkIn: "2027-08-12", checkOut: "2027-08-18" });
    expect(daySplit([REZ1, ext], "2027-08-15")).toBeNull();
  });
});

describe("rezervasyon formu — doluluk ve çıkış günü", () => {
  it("yeni kayıt: dolu gece giriş olamaz, çıkış günü giriş olabilir; bitiş dolu geceyi aşamaz; teklifte kimlik yok", async () => {
    const calls = mockApi(base([REZ1, OWNER]));
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith(`/villas/${VILLA}/calendar`))).toBe(true),
    );
    const from = screen.getByLabelText(/^Giriş/, { selector: "input" });
    fireEvent.change(from, { target: { value: "15.08.2027" } });
    act(() => from.focus());
    await waitFor(() => expect(day("2027-08-12")).toBeTruthy());
    // renk açıklaması
    const legend = screen.getByRole("list", { name: "Renklerin anlamı" });
    for (const t of [
      "Müsait",
      "Onaylı rezervasyon",
      "Onay bekleyen rezervasyon / talep",
      "Elle kapatma",
      "iCal (Airbnb / Booking)",
      "Seçim",
    ])
      expect(within(legend).getByText(t)).toBeTruthy();
    // çıkış/giriş/devir açıklamaları kaldırıldı (çapraz hücre kendini anlatır)
    expect(legend.textContent).not.toMatch(/Çıkış günü|Giriş günü|Devir/);
    expect(document.querySelector(".dp-info")!.textContent).not.toMatch(/Çapraz günlerde/);
    const cls = (iso: string) => day(iso).closest(".dp-cell")!.className;
    // dolu gece: tam dolu, giriş olamaz
    expect(day("2027-08-12").getAttribute("aria-label")).toContain("dolu gece: REZ-1");
    expect(day("2027-08-12").getAttribute("aria-disabled")).toBe("true");
    expect(cls("2027-08-12")).toContain("oc-booked");
    expect(cls("2027-08-12")).toContain("ock-n-confirmed"); // gece onaylı rengi
    expect(cls("2027-08-21")).toContain("ock-n-owner"); // elle kapatma (yönetici blokajı) kırmızı
    // giriş günü (sağ alt dolu): giriş olamaz
    expect(cls("2027-08-10")).toContain("oc-in");
    expect(cls("2027-08-10")).toContain("ock-br-confirmed");
    expect(cls("2027-08-10")).not.toMatch(/ock-tl-/);
    expect(day("2027-08-10").getAttribute("aria-label")).toContain(
      "giriş günü (REZ-1 öğleden sonra girer)",
    );
    expect(day("2027-08-10").getAttribute("aria-disabled")).toBe("true");
    // çıkış günü (sol üst dolu): seçilebilir
    expect(cls("2027-08-15")).toContain("oc-out");
    expect(cls("2027-08-15")).toContain("ock-tl-confirmed");
    expect(cls("2027-08-15")).not.toMatch(/ock-br-/);
    expect(day("2027-08-15").getAttribute("aria-label")).toContain(
      "çıkış günü (REZ-1 sabah çıkar), aynı gün giriş yapılabilir",
    );
    expect(day("2027-08-15").getAttribute("aria-disabled")).toBeNull();
    // ara ve boş günler bölünmez; etiket yok
    expect(cls("2027-08-16")).not.toMatch(/oc-/);
    expect(cls("2027-08-13")).not.toMatch(/oc-(out|in|turn)/);
    expect(document.querySelectorAll(".turn-tag")).toHaveLength(0);
    // bilgi satırı
    fireEvent.mouseEnter(day("2027-08-15"));
    expect(document.querySelector(".dp-info")!.textContent).toContain(
      "Çıkış günü (REZ-1 sabah çıkar), aynı gün giriş yapılabilir.",
    );
    // bitiş: sahip bloğunun giriş günü (20) geçerli çıkış; 21 dolu geceyi (20) aşar
    const to = screen.getByLabelText(/^Çıkış/, { selector: "input" });
    act(() => to.focus());
    await waitFor(() => expect(day("2027-08-21").getAttribute("aria-disabled")).toBe("true"));
    expect(day("2027-08-20").getAttribute("aria-disabled")).toBeNull();
    expect(day("2027-08-18").getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(day("2027-08-20"));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.path === "/reservations/quote" &&
            (c.body as { checkOut?: string }).checkOut === "2027-08-20",
        ),
      ).toBe(true),
    );
    const q = calls.filter((c) => c.path === "/reservations/quote").at(-1)!.body;
    expect(q).toEqual({
      villaId: VILLA,
      checkIn: "2027-08-15",
      checkOut: "2027-08-20",
      poolHeating: false,
    });
  });

  it("düzenleme: kendi kaydı boş sayılır, bitişik kayıt dolu kalır; teklif kendi kimliğiyle gider", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    const own = blk({
      id: ID,
      reservationId: ID,
      code: "REZ-1001",
      checkIn: "2026-12-10",
      checkOut: "2026-12-15",
      firstNight: "2026-12-10",
      lastNight: "2026-12-14",
    });
    const next = blk({
      id: "r9",
      reservationId: "99999999-9999-4999-8999-999999999999",
      code: "REZ-9",
      checkIn: "2026-12-15",
      checkOut: "2026-12-18",
      firstNight: "2026-12-15",
      lastNight: "2026-12-17",
    });
    const calls = mockApi(
      base([own, next], {
        [`GET /reservations/${ID}`]: {
          body: { ...reservation({ revision: 3 }), villa: null, statusHistory: [], ledger: [] },
        },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    expect(await screen.findByDisplayValue("Ayşe Yılmaz")).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path === "/reservations/quote")).toBe(true));
    expect(calls.find((c) => c.path === "/reservations/quote")!.body).toMatchObject({
      checkIn: "2026-12-10",
      checkOut: "2026-12-15",
      reservationId: ID,
    });
    expect(screen.queryByText(/kendi tarihleri de dolu görünür/)).toBeNull();
    const from = screen.getByLabelText(/^Giriş/, { selector: "input" });
    act(() => from.focus());
    await waitFor(() => expect(day("2026-12-12")).toBeTruthy());
    // kendi geceleri dolu değil (düzenlenebilir), bitişik kayıt dolu; 15 bitişiğin girişi → giriş olamaz
    expect(day("2026-12-12").getAttribute("aria-disabled")).toBeNull();
    expect(day("2026-12-12").closest(".dp-cell")!.className).not.toContain("oc-booked");
    // kendi kaydı yok sayılınca 15 artık devir değil, REZ-9'un giriş günü (sağ alt dolu)
    expect(day("2026-12-15").getAttribute("aria-label")).toContain(
      "giriş günü (REZ-9 öğleden sonra girer)",
    );
    expect(day("2026-12-15").closest(".dp-cell")!.className).toContain("oc-in");
    expect(day("2026-12-15").getAttribute("aria-disabled")).toBe("true");
    expect(day("2026-12-16").closest(".dp-cell")!.className).toContain("oc-booked");
    expect(document.querySelector(".dp-info")!.textContent).toContain(
      "Düzenlenen rezervasyonun kendi tarihleri boş sayılır.",
    );
  });
});

describe("takvim ekranı — çapraz günler", () => {
  it("devir günü iki yarı (çıkış sol üst, giriş sağ alt), çıkış ve giriş günleri yarım; açıklamada ve adında", async () => {
    const r2 = blk({
      id: "r2",
      reservationId: "aaaaaaaa-0000-4000-8000-000000000002",
      code: "REZ-2",
      status: "pending",
      checkIn: "2027-08-15",
      checkOut: "2027-08-18",
      firstNight: "2027-08-15",
      lastNight: "2027-08-17",
      nights: 3,
    });
    mockApi({
      ...base([REZ1, r2]),
      [`GET /villas/${VILLA}/calendar-sources`]: { body: { items: [] } },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-08`);
    const legend = await screen.findByRole("list", { name: "Gösterim" });
    // yalnız tür renkleri; çıkış/giriş/devir açıklaması yok
    expect(
      within(legend)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Müsait",
      "Onaylı rezervasyon",
      "Onay bekleyen rezervasyon / talep",
      "Elle kapatma",
      "iCal (Airbnb / Booking)",
    ]);
    const cell = (re: RegExp) => screen.getByRole("gridcell", { name: re });
    const d15 = cell(
      /^15\s*Ağustos 2027: Onay bekleyen rezervasyon \/ talep, devir günü: REZ-1 çıkış, REZ-2 giriş/,
    );
    expect(d15.className).toContain("split");
    expect(d15.style.getPropertyValue("--tl")).toBe("var(--night-confirmed)");
    expect(d15.style.getPropertyValue("--br")).toBe("var(--night-pending)");
    const d18 = cell(/^18\s*Ağustos 2027: Müsait, çıkış günü: REZ-2 — aynı gün giriş yapılabilir/);
    expect(d18.style.getPropertyValue("--tl")).toBe("var(--night-pending)");
    expect(d18.style.getPropertyValue("--br")).toBe("var(--night-free)");
    const d10 = cell(/^10\s*Ağustos 2027: Onaylı rezervasyon, giriş günü: REZ-1/);
    expect(d10.style.getPropertyValue("--tl")).toBe("var(--night-free)");
    expect(d10.style.getPropertyValue("--br")).toBe("var(--night-confirmed)");
    // tam dolu ve müsait günler bölünmez; eski "çıkış" etiketi yok
    expect(cell(/^14\s*Ağustos 2027: Onaylı rezervasyon(?!,)/).className).not.toContain("split");
    expect(cell(/^25\s*Ağustos 2027: Müsait(?!,)/).className).not.toContain("split");
    // yatay kayıt şeridi yok; hücrenin tamamı o gecenin (gece boşsa o sabah çıkan) kaydını açar
    expect(document.querySelectorAll(".cal-chip")).toHaveLength(0);
    expect(within(d15).getByRole("button").getAttribute("aria-label")).toMatch(/REZ-2/);
    expect(within(d18).getByRole("button").getAttribute("aria-label")).toMatch(/REZ-2/);
    expect(within(d10).getByRole("button").getAttribute("aria-label")).toMatch(/REZ-1/);
    expect(within(cell(/^25\s*Ağustos 2027: Müsait(?!,)/)).queryByRole("button")).toBeNull();
    fireEvent.click(within(d18).getByRole("button"));
    expect(await screen.findByRole("dialog", { name: "REZ-2" })).toBeTruthy();
    expect(document.querySelectorAll(".turn-tag")).toHaveLength(0);
  });
});

describe("tarih kapat kartı — aynı seçim kuralı (bitiş = ilk boş gün)", () => {
  it("başlangıç çıkış günü olabilir; bitiş sonraki kaydın giriş günü olabilir; sunucuya son gece = bitiş − 1", async () => {
    const calls = mockApi({
      ...base([REZ1, OWNER]),
      [`GET /villas/${VILLA}/calendar-sources`]: { body: { items: [] } },
      [`POST /villas/${VILLA}/blocks`]: { status: 201, body: {} },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-08`);
    const card = await screen.findByRole("form", { name: "Tarih kapatma formu" });
    const first = within(card).getByLabelText("İlk gece");
    const end = within(card).getByLabelText("Bitiş günü");
    fireEvent.change(first, { target: { value: "15.08.2027" } });
    fireEvent.change(end, { target: { value: "16.08.2027" } });
    act(() => first.focus());
    await waitFor(() => expect(day("2027-08-12")).toBeTruthy());
    expect(day("2027-08-12").getAttribute("aria-disabled")).toBe("true"); // dolu gece
    expect(day("2027-08-15").getAttribute("aria-disabled")).toBeNull(); // REZ-1'in çıkış günü
    expect(day("2027-08-20").getAttribute("aria-disabled")).toBe("true"); // blokajın giriş günü: başlangıç olamaz
    fireEvent.click(day("2027-08-15"));
    // bitiş: 20 (blokajın giriş günü) seçilebilir; 21 dolu geceyi (20) kapsar
    await waitFor(() => expect(day("2027-08-21").getAttribute("aria-disabled")).toBe("true"));
    expect(day("2027-08-20").getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(day("2027-08-20"));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    fireEvent.click(within(card).getByRole("button", { name: "Tarihleri kapat" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({
      firstNight: "2027-08-15",
      lastNight: "2027-08-19",
      note: null,
    });
    expect(calls.find((c) => c.method === "POST")!.body).not.toHaveProperty("source");
    // açıklama metni ve sebep alanı yok
    expect(within(card).queryByText(/Bitiş günü kapanmaz/)).toBeNull();
    expect(within(card).queryByLabelText("Sebep")).toBeNull();
  });

  it("blokaj düzenlemede kendi geceleri boş sayılır; mevcut değer bitiş = son gece + 1 olarak görünür", async () => {
    mockApi({
      ...base([REZ1, OWNER]),
      [`GET /villas/${VILLA}/calendar-sources`]: { body: { items: [] } },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-08`);
    const chip = (await screen.findAllByRole("button", { name: /^Bakım — yönetici blokajı/ }))[0]!;
    fireEvent.click(chip);
    fireEvent.click(await screen.findByRole("button", { name: "Düzenle" }));
    const dlg = await screen.findByRole("dialog", { name: "Kapatılmış dönem" });
    expect((within(dlg).getByLabelText("İlk gece") as HTMLInputElement).value).toBe("20.08.2027");
    expect((within(dlg).getByLabelText("Bitiş günü") as HTMLInputElement).value).toBe("22.08.2027");
    act(() => within(dlg).getByLabelText("İlk gece").focus());
    await waitFor(() => expect(day("2027-08-20")).toBeTruthy());
    expect(day("2027-08-20").getAttribute("aria-disabled")).toBeNull();
    expect(day("2027-08-20").closest(".dp-cell")!.className).not.toMatch(/oc-(booked|in)/);
    expect(day("2027-08-12").getAttribute("aria-disabled")).toBe("true");
  });
});

/* Kullanıcının bildirdiği senaryolar: giriş ve çıkış seçilebilirliği bağımsız. */
describe("seçim kuralları — giriş/çıkış bağımsız (saf)", () => {
  const A = blk({ id: "A", checkIn: "2027-04-01", checkOut: "2027-04-09" });
  const Bk = blk({ id: "B", checkIn: "2027-04-09", checkOut: "2027-04-15" });
  it("yeni 1–9, B 9–15: 9 çıkış olabilir (B'nin giriş günü engel değil); 9 giriş olamaz", () => {
    const r = occupancyRules([Bk]);
    expect(r.checkInAllowed("2027-04-01")).toBe(true);
    expect(r.checkOutAllowed("2027-04-01", "2027-04-09")).toBe(true);
    expect(r.checkInAllowed("2027-04-09")).toBe(false);
    expect(r.checkOutAllowed("2027-04-01", "2027-04-10")).toBe(false); // B'nin gecesini kapsar
  });
  it("A 1–9: yeni rezervasyon 9'da başlayabilir (çıkış günü giriş olur)", () => {
    const r = occupancyRules([A]);
    expect(r.checkInAllowed("2027-04-09")).toBe(true);
    expect(r.checkOutAllowed("2027-04-09", "2027-04-12")).toBe(true);
    expect(r.checkInAllowed("2027-04-08")).toBe(false);
  });
  it("A 1–9 + B 9–15 (devir): 9 giriş olamaz; kendi gecesi çıkışa engel değil (A düzenlenirken 9 çıkış olur)", () => {
    const both = occupancyRules([A, Bk]);
    expect(both.checkInAllowed("2027-04-09")).toBe(false);
    // A'nın gecesi (8) dolu olduğundan yeni kayıt 9'da bitemez — gerçek çakışma
    expect(both.checkOutAllowed("2027-04-05", "2027-04-09")).toBe(false);
    // A düzenlenirken (kendi bloğu hariç) devir günü 9 çıkış olarak seçilebilir
    const editingA = occupancyRules([Bk]);
    expect(editingA.checkOutAllowed("2027-04-03", "2027-04-09")).toBe(true);
  });
  it("çıkış günü çıkış olarak da seçilebilir (en az bir gece varsa); sıfır gece yok", () => {
    // B 9–15 düzenlenirken (hariç), C 15–20 var: 15 C'nin giriş günü; 9→15 çıkış olur
    const C = blk({ id: "C", checkIn: "2027-04-15", checkOut: "2027-04-20" });
    const r = occupancyRules([A, C]);
    expect(r.checkInAllowed("2027-04-09")).toBe(true); // A'nın çıkış günü giriş
    expect(r.checkOutAllowed("2027-04-09", "2027-04-15")).toBe(true);
    expect(r.checkOutAllowed("2027-04-09", "2027-04-09")).toBe(false);
    expect(r.checkOutAllowed("2027-04-10", "2027-04-09")).toBe(false);
  });
});

describe("rezervasyon formu — kullanıcı senaryoları (takvimden tıklayarak)", () => {
  const Bk = blk({
    id: "B",
    reservationId: "bbbbbbbb-0000-4000-8000-000000000002",
    code: "REZ-B",
    checkIn: "2027-04-09",
    checkOut: "2027-04-15",
  });
  const Ak = blk({
    id: "A",
    reservationId: "11111111-1111-4111-8111-111111111111",
    code: "REZ-A",
    checkIn: "2027-04-01",
    checkOut: "2027-04-09",
  });
  async function openNew(blocks: CalBlock[], typed: string) {
    const calls = mockApi(base(blocks));
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith(`/villas/${VILLA}/calendar`))).toBe(true),
    );
    const from = screen.getByLabelText(/^Giriş/, { selector: "input" });
    fireEvent.change(from, { target: { value: typed } });
    act(() => from.focus());
    await waitFor(() => expect(day("2027-04-09")).toBeTruthy());
    return calls;
  }
  const summary = () => document.querySelector(".dp-summary")!.textContent;

  it("B 9–15 varken yeni 1–9: 1'e sonra 9'a tıklanır, 8 gece seçilir", async () => {
    await openNew([Bk], "01.04.2027");
    expect(day("2027-04-09").getAttribute("aria-disabled")).toBe("true"); // başlangıç olarak hayır
    fireEvent.click(day("2027-04-01"));
    expect(day("2027-04-09").getAttribute("aria-disabled")).toBeNull(); // bitiş olarak evet
    fireEvent.click(day("2027-04-09"));
    expect(summary()).toBe("1 Nis – 9 Nis 2027 · 8 gece");
  });

  it("A 1–9 varken yeni rezervasyon 9'da başlar", async () => {
    await openNew([Ak], "09.04.2027");
    expect(day("2027-04-09").getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(day("2027-04-09"));
    fireEvent.click(day("2027-04-12"));
    expect(summary()).toBe("9 Nis – 12 Nis 2027 · 3 gece");
  });

  it("A 1–9 + B 9–15: 9 devir günü, giriş olarak seçilemez (tıklama seçimi değiştirmez)", async () => {
    await openNew([Ak, Bk], "20.04.2027");
    expect(day("2027-04-09").closest(".dp-cell")!.className).toContain("oc-turn");
    expect(day("2027-04-09").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(day("2027-04-09"));
    expect(document.querySelector(".dp-phase")!.textContent).not.toContain("Başlangıç: 9 Nis");
  });

  it("düzenleme: A (1–9) kendi kaydı hariç; B'nin giriş/devir günü 9 çıkış olarak seçilir", async () => {
    const calls = mockApi(
      base([Ak, Bk], {
        [`GET /reservations/${Ak.reservationId}`]: {
          body: {
            ...reservation({ checkIn: "2027-04-01", checkOut: "2027-04-09" }),
            villa: null,
            statusHistory: [],
            ledger: [],
          },
        },
      }),
    );
    renderAt(`/rezervasyonlar/${Ak.reservationId}/duzenle`);
    expect(await screen.findByDisplayValue("Ayşe Yılmaz")).toBeTruthy();
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith(`/villas/${VILLA}/calendar`))).toBe(true),
    );
    const from = screen.getByLabelText(/^Giriş/, { selector: "input" });
    act(() => from.focus());
    await waitFor(() => expect(day("2027-04-03")).toBeTruthy());
    fireEvent.click(day("2027-04-03"));
    expect(day("2027-04-09").getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(day("2027-04-09"));
    expect(summary()).toBe("3 Nis – 9 Nis 2027 · 6 gece");
    expect(day("2027-04-10").getAttribute("aria-disabled")).toBe("true"); // başlangıç olarak B'nin gecesi
  });
});

describe("renk standardı — tür renkleri çapraz yarılara taşınır", () => {
  const PEND = blk({
    id: "p1",
    reservationId: "cccccccc-0000-4000-8000-000000000003",
    code: "REZ-P",
    status: "pending",
    checkIn: "2027-08-15",
    checkOut: "2027-08-18",
  });
  const EXT = blk({
    id: "e1",
    kind: "external",
    sourceName: "Booking",
    checkIn: "2027-08-18",
    checkOut: "2027-08-20",
  });
  const OWN = blk({
    id: "o2",
    kind: "owner",
    note: "Bakım",
    checkIn: "2027-08-20",
    checkOut: "2027-08-22",
  });
  const AIR = blk({
    id: "e2",
    kind: "external",
    sourceName: "Airbnb",
    checkIn: "2027-08-22",
    checkOut: "2027-08-24",
  });
  const BLOCKS = [REZ1, PEND, EXT, OWN, AIR];

  it("daySplit: onaylı çıkış + bekleyen giriş → sol üst yeşil (onaylı), sağ alt sarı (bekleyen)", () => {
    expect(daySplit(BLOCKS, "2027-08-15")).toMatchObject({ tl: "confirmed", br: "pending" });
    expect(daySplit(BLOCKS, "2027-08-18")).toMatchObject({ tl: "pending", br: "external" });
    expect(daySplit(BLOCKS, "2027-08-20")).toMatchObject({ tl: "external", br: "owner" });
    expect(daySplit(BLOCKS, "2027-08-22")).toMatchObject({ tl: "owner", br: "external" });
    expect(daySplit(BLOCKS, "2027-08-10")).toMatchObject({ tl: "free", br: "confirmed" });
    expect(daySplit(BLOCKS, "2027-08-24")).toMatchObject({ tl: "external", br: "free" });
  });

  it("Airbnb ve Booking aynı mavi grupta (iCal); bekleyen ile blokaj ayrı türler", () => {
    expect(blockKind(EXT)).toBe("external");
    expect(blockKind(AIR)).toBe("external");
    expect(blockKind(PEND)).toBe("pending");
    expect(blockKind(OWN)).toBe("owner");
    expect(blockKind(REZ1)).toBe("confirmed");
  });

  it("form seçicisi: her yarı kendi türünün sınıfını alır; aynı tür iki yarıda aynı renk", async () => {
    const SAME = blk({
      id: "c2",
      reservationId: "dddddddd-0000-4000-8000-000000000004",
      code: "REZ-2",
      status: "confirmed",
      checkIn: "2027-08-24",
      checkOut: "2027-08-27",
    });
    const calls = mockApi(base([...BLOCKS, SAME]));
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith(`/villas/${VILLA}/calendar`))).toBe(true),
    );
    const from = screen.getByLabelText(/^Giriş/, { selector: "input" });
    fireEvent.change(from, { target: { value: "01.08.2027" } });
    act(() => from.focus());
    await waitFor(() => expect(day("2027-08-15")).toBeTruthy());
    const cls = (iso: string) => day(iso).closest(".dp-cell")!.className;
    expect(cls("2027-08-15")).toMatch(/oc-turn.*ock-tl-confirmed ock-br-pending/);
    expect(cls("2027-08-16")).toContain("ock-n-pending");
    expect(cls("2027-08-18")).toMatch(/ock-tl-pending ock-br-external/);
    expect(cls("2027-08-19")).toContain("ock-n-external");
    expect(cls("2027-08-20")).toMatch(/ock-tl-external ock-br-owner/);
    expect(cls("2027-08-21")).toContain("ock-n-owner");
    expect(cls("2027-08-22")).toMatch(/ock-tl-owner ock-br-external/);
    // Airbnb çıkışı + onaylı giriş; sonra onaylı → onaylı yok (aynı kayıt sürer)
    expect(cls("2027-08-24")).toMatch(/ock-tl-external ock-br-confirmed/);
    expect(cls("2027-08-27")).toMatch(/oc-out ock-tl-confirmed/);
    // erişilebilir açıklama türü adlandırır (renk tek başına taşımaz)
    expect(day("2027-08-15").getAttribute("aria-label")).toContain(
      "devir günü: REZ-1 çıkar, REZ-P (bekleyen) girer",
    );
    expect(day("2027-08-20").getAttribute("aria-label")).toContain(
      "Booking (iCal) çıkar, Bakım girer",
    );
  });

  it("aynı tür devir: onaylı → onaylı iki yarıda da onaylı", () => {
    const a = blk({ id: "x1", status: "confirmed", checkIn: "2027-09-01", checkOut: "2027-09-05" });
    const b = blk({ id: "x2", status: "confirmed", checkIn: "2027-09-05", checkOut: "2027-09-08" });
    expect(daySplit([a, b], "2027-09-05")).toMatchObject({ tl: "confirmed", br: "confirmed" });
  });
});

describe("ay dışı günler — çok günlük kayıt ay sınırını geçince bütün geceleri türünün renginde", () => {
  it("önceki/sonraki aya taşan günler gecenin türünü alır; uçlar çapraz, aradakiler tam renk", async () => {
    const OWN = blk({
      id: "o9",
      kind: "owner",
      note: "Kapalı",
      checkIn: "2027-08-29",
      checkOut: "2027-09-01",
    });
    const PEND = blk({
      id: "p9",
      reservationId: "eeeeeeee-0000-4000-8000-000000000009",
      code: "REZ-9",
      status: "pending",
      checkIn: "2027-09-01",
      checkOut: "2027-09-08",
    });
    const PREV = blk({
      id: "c9",
      reservationId: "ffffffff-0000-4000-8000-000000000009",
      code: "REZ-8",
      status: "confirmed",
      checkIn: "2027-07-24",
      checkOut: "2027-07-29",
    });
    const EXT = blk({
      id: "e9",
      kind: "external",
      sourceName: "Airbnb",
      checkIn: "2027-07-29",
      checkOut: "2027-08-03",
    });
    const calls = mockApi({
      ...base([OWN, PEND, PREV, EXT]),
      [`GET /villas/${VILLA}/calendar-sources`]: { body: { items: [] } },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-08`);
    await screen.findByRole("list", { name: "Gösterim" });
    // sorgu ızgaranın tamamını kapsar (26 Tem – 6 Eyl dahil)
    expect(
      calls.some((c) => c.path.includes("from=2027-07-26") && c.path.includes("to=2027-09-06")),
    ).toBe(true);
    const cellOf = (d: number, m: string) =>
      screen
        .getAllByRole("gridcell")
        .find((c) => new RegExp(`^${d}\\s*${m} 2027:`).test(c.textContent ?? ""))!;
    // kullanıcı senaryosu: 1 Eyl devir (kırmızı çıkış + sarı giriş), 2–5 Eyl tam sarı (ızgarada görünen ay dışı günler)
    const s1 = cellOf(1, "Eylül");
    expect(s1.className).toMatch(/split/);
    expect(s1.style.getPropertyValue("--tl")).toBe("var(--night-owner)");
    expect(s1.style.getPropertyValue("--br")).toBe("var(--night-pending)");
    for (const d of [2, 3, 4, 5]) {
      const c = cellOf(d, "Eylül");
      expect(c.className, `${d} Eylül`).toMatch(/night-pending/);
      expect(c.className, `${d} Eylül`).toMatch(/\bout\b/);
      expect(c.className, `${d} Eylül`).not.toMatch(/split/);
      expect(within(c).getByRole("button").getAttribute("aria-label")).toMatch(/REZ-9/);
    }
    // önceki aydan taşan: 26–28 Tem onaylı, 29 Tem onaylı→iCal devir, 30–31 Tem iCal
    for (const d of [26, 27, 28]) expect(cellOf(d, "Temmuz").className).toMatch(/night-confirmed/);
    expect(cellOf(29, "Temmuz").style.getPropertyValue("--tl")).toBe("var(--night-confirmed)");
    expect(cellOf(29, "Temmuz").style.getPropertyValue("--br")).toBe("var(--night-external)");
    for (const d of [30, 31]) expect(cellOf(d, "Temmuz").className).toMatch(/night-external/);
    // ay içi ara geceler ve ay sınırı
    for (const d of [1, 2]) expect(cellOf(d, "Ağustos").className).toMatch(/night-external/);
    for (const d of [29, 30, 31]) expect(cellOf(d, "Ağustos").className).toMatch(/night-owner/);
    // "Bu ay" özeti yalnız ayın günlerini sayar (ay dışı gün eklenmez)
    expect(document.querySelector(".cal-summary")!.textContent).toMatch(/dolu · 5\/31 gece/);
  });
});

describe("tarih kapat kartı — çoklu aralık, sebep, not ve hata gösterimi", () => {
  const open = async (posts: Record<string, { status?: number; body?: unknown }>[] = []) => {
    const ref: { calls: { method: string; body: unknown }[] } = { calls: [] };
    const calls = mockApi({
      ...base([REZ1, OWNER]),
      [`GET /villas/${VILLA}/calendar-sources`]: { body: { items: [] } },
      [`POST /villas/${VILLA}/blocks`]: async () => {
        const b = ref.calls[ref.calls.length - 1]!.body as { firstNight: string };
        const hit = posts.find((p) => p[b.firstNight]);
        return hit ? hit[b.firstNight]! : { status: 201, body: {} };
      },
    });
    ref.calls = calls;
    renderAt(`/takvim?villaId=${VILLA}&month=2027-08`);
    const card = await screen.findByRole("form", { name: "Tarih kapatma formu" });
    const setRange = (i: number, a: string, b: string) => {
      fireEvent.change(within(card).getAllByLabelText("İlk gece")[i]!, { target: { value: a } });
      fireEvent.change(within(card).getAllByLabelText("Bitiş günü")[i]!, { target: { value: b } });
    };
    return { calls, card, setRange };
  };
  const postsOf = (calls: { method: string; body: unknown }[]) =>
    calls.filter((c) => c.method === "POST").map((c) => c.body);

  it("boş tarihle gönderilmez; alan hatası gösterilir", async () => {
    const { calls, card } = await open();
    fireEvent.click(within(card).getByRole("button", { name: "Tarihleri kapat" }));
    expect(await within(card).findByText("İlk geceyi ve bitiş gününü seçin.")).toBeTruthy();
    expect(postsOf(calls)).toHaveLength(0);
  });

  it("aralık eklenir ve kaldırılır; formdaki aralıklar birbiriyle çakışırsa gönderilmez", async () => {
    const { calls, card, setRange } = await open();
    fireEvent.click(within(card).getByRole("button", { name: "+ Başka tarih aralığı ekle" }));
    fireEvent.click(within(card).getByRole("button", { name: "+ Başka tarih aralığı ekle" }));
    expect(within(card).getAllByLabelText("İlk gece")).toHaveLength(3);
    fireEvent.click(within(card).getByRole("button", { name: "3. aralığı kaldır" }));
    expect(within(card).getAllByLabelText("İlk gece")).toHaveLength(2);
    setRange(0, "01.09.2027", "05.09.2027");
    setRange(1, "04.09.2027", "07.09.2027");
    fireEvent.click(within(card).getByRole("button", { name: "2 aralığı kapat" }));
    expect(await within(card).findByText("2. aralıkla çakışıyor.")).toBeTruthy();
    expect(postsOf(calls)).toHaveLength(0);
  });

  it("her aralık ayrı kayıt; not hepsine yazılır; başarıda form sıfırlanır", async () => {
    const { calls, card, setRange } = await open();
    setRange(0, "01.09.2027", "05.09.2027");
    fireEvent.click(within(card).getByRole("button", { name: "+ Başka tarih aralığı ekle" }));
    setRange(1, "10.09.2027", "12.09.2027");
    fireEvent.change(within(card).getByLabelText("Not (ne için kapatıldı?)"), {
      target: { value: "Ekip gelecek" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "2 aralığı kapat" }));
    await waitFor(() => expect(postsOf(calls)).toHaveLength(2));
    expect(postsOf(calls)).toEqual([
      { firstNight: "2027-09-01", lastNight: "2027-09-04", note: "Ekip gelecek" },
      { firstNight: "2027-09-10", lastNight: "2027-09-11", note: "Ekip gelecek" },
    ]);
    await waitFor(() => expect(within(card).getAllByLabelText("İlk gece")).toHaveLength(1));
    expect((within(card).getByLabelText("İlk gece") as HTMLInputElement).value).toBe("");
    expect(
      (within(card).getByLabelText("Not (ne için kapatıldı?)") as HTMLTextAreaElement).value,
    ).toBe("");
  });

  it("kısmi başarı: kaydedilen aralık düşer, çakışan aralık sunucu mesajıyla kalır", async () => {
    const { calls, card, setRange } = await open([
      {
        "2027-09-10": {
          status: 409,
          body: { error: { code: "CONFLICT", message: "Bu tarihler dolu." } },
        },
      },
    ]);
    setRange(0, "01.09.2027", "05.09.2027");
    fireEvent.click(within(card).getByRole("button", { name: "+ Başka tarih aralığı ekle" }));
    setRange(1, "10.09.2027", "12.09.2027");
    fireEvent.change(within(card).getByLabelText("Not (ne için kapatıldı?)"), {
      target: { value: "Bakım" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "2 aralığı kapat" }));
    expect(
      await within(card).findByText("1 aralık kapatıldı; 1 aralık kaydedilemedi."),
    ).toBeTruthy();
    expect(postsOf(calls)).toHaveLength(2);
    expect(postsOf(calls)[0]).toMatchObject({ note: "Bakım" });
    expect(within(card).getAllByLabelText("İlk gece")).toHaveLength(1);
    expect((within(card).getByLabelText("İlk gece") as HTMLInputElement).value).toBe("10.09.2027");
    expect(within(card).getByText("Bu tarihler dolu.")).toBeTruthy();
    // not korunur (yeniden denemede tekrar yazmak gerekmez)
    expect(
      (within(card).getByLabelText("Not (ne için kapatıldı?)") as HTMLTextAreaElement).value,
    ).toBe("Bakım");
  });

  it("yetkisi olmayan kullanıcı kartı görmez; takvim ve özet görünür", async () => {
    mockApi({
      ...base([REZ1]),
      [`GET /villas/${VILLA}/calendar-sources`]: { body: { items: [] } },
      "GET /me": { body: me(["availability.view", "villas.view"]) },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-08`);
    await screen.findByRole("list", { name: "Gösterim" });
    expect(screen.queryByRole("form", { name: "Tarih kapatma formu" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tarih kapat" })).toBeNull();
  });
});
