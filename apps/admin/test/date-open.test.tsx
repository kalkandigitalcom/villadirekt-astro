import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateField, DateRangeField, DateTimeField } from "../src/components/date-picker.tsx";
import { longTr } from "../src/lib/dates.ts";
import { VILLA } from "./fixtures.ts";
import { ALL, me, mockApi, renderAt, villasLoaded } from "./harness.tsx";

/*
 * Açılma davranışı (ortak bileşen): girişe tıklama/odak paneli açar ve odak girişte kalır (elle yazım
 * bozulmaz); ikon da açar (açıkken kapatmaz, takvime odaklar); Esc / Tab / dışarı tıklama kapatır;
 * onaydan sonra odak girişe döner ama panel yeniden açılmaz; mobilde dokunma alt paneli açar.
 */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-22T09:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

const day = (iso: string) => screen.getByRole("button", { name: new RegExp(`^${longTr(iso)}`) });
const flush = () => act(() => new Promise((r) => setTimeout(r, 5)));

function Single({ onChange }: { onChange?: (v: string) => void }) {
  const [v, setV] = useState("2026-11-10");
  return (
    <>
      <DateField label="Tarih" value={v} onChange={(x) => (setV(x), onChange?.(x))} />
      <button type="button">sonraki</button>
    </>
  );
}

describe("tek tarih — açılma", () => {
  it("girişe odaklanınca açılır; odak girişte kalır ve elle yazım takvime anında yansır", () => {
    const spy = vi.fn();
    render(<Single onChange={spy} />);
    const input = screen.getByLabelText("Tarih") as HTMLInputElement;
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    act(() => input.focus());
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Tarih — tarih seç" })).toBeTruthy();
    expect(input.getAttribute("aria-controls")).toBe(screen.getByRole("dialog").id);
    expect(document.activeElement).toBe(input); // imleç girişte
    fireEvent.change(input, { target: { value: "15.01.2027" } });
    expect(spy).toHaveBeenLastCalledWith("2027-01-15");
    expect(input.value).toBe("15.01.2027");
    expect(document.activeElement).toBe(input);
    expect(screen.getByRole("button", { name: /Ocak 2027 — ay ve yıl seç/ })).toBeTruthy();
    expect(day("2027-01-15").getAttribute("aria-pressed")).toBe("true");
  });

  it("odaktayken (panel kapalı) girişe yeniden tıklama açar; açıkken tıklama kapatmaz", () => {
    render(<Single />);
    const input = screen.getByLabelText("Tarih");
    act(() => input.focus());
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(input);
    fireEvent.mouseDown(input);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    fireEvent.mouseDown(input);
    fireEvent.pointerDown(input);
    expect(input.getAttribute("aria-expanded")).toBe("true");
  });

  it("ikon: kapalıysa açar ve takvime odaklar; açıkken tekrar tıklama kapatmaz (çift aç/kapa yok)", () => {
    render(<Single />);
    const input = screen.getByLabelText("Tarih");
    const icon = screen.getByRole("button", { name: /Takvimi aç — Tarih/ });
    expect(icon.tabIndex).toBe(-1); // açma girişte; ikon ayrı sekme durağı değil
    // fare basışı girişten odak çalmaz
    expect(fireEvent.mouseDown(icon)).toBe(false);
    fireEvent.click(icon);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(day("2026-11-10"));
    fireEvent.click(icon);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    // giriş odaktayken açık panelde ikon yine kapatmaz, takvime geçirir
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    act(() => input.focus());
    expect(input.getAttribute("aria-expanded")).toBe("false"); // Esc sonrası geri odak yeniden açmaz
    fireEvent.mouseDown(input);
    fireEvent.click(icon);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(day("2026-11-10"));
  });

  it("↓ ile girişten takvime geçilir; Enter girişte paneli kapatır; Tab ile çıkınca kapanır", async () => {
    render(<Single />);
    const input = screen.getByLabelText("Tarih");
    act(() => input.focus());
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(document.activeElement).toBe(day("2026-11-10"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    act(() => input.focus());
    fireEvent.mouseDown(input);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    const enter = fireEvent.keyDown(input, { key: "Enter" });
    expect(enter).toBe(false); // form gönderilmez
    expect(input.getAttribute("aria-expanded")).toBe("false");
    fireEvent.mouseDown(input);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    const next = screen.getByRole("button", { name: "sonraki" });
    act(() => next.focus()); // Tab ile sonraki alana geçiş
    fireEvent.blur(input, { relatedTarget: next });
    await flush();
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });

  it("Tab (odak girişteyken) paneli kapatır ve panel inert olur: odak panelin düğmelerine değil sonraki alana geçer", () => {
    render(<Single />);
    const input = screen.getByLabelText("Tarih");
    act(() => input.focus());
    const pop = screen.getByRole("dialog");
    expect(pop.hasAttribute("inert")).toBe(false);
    fireEvent.keyDown(input, { key: "Tab" });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(pop.hasAttribute("inert")).toBe(true); // kapanış animasyonu sırasında odaklanamaz
    // takvimdeyken (ikon/↓) Tab panel içinde dolaşır, kapatmaz
    fireEvent.mouseDown(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(input.getAttribute("aria-expanded")).toBe("true");
  });

  it("panelde güne tıklarken giriş odağı kaybedilse de panel kapanmaz; Onayla değer verir ve kapanır", async () => {
    const spy = vi.fn();
    render(<Single onChange={spy} />);
    const input = screen.getByLabelText("Tarih");
    act(() => input.focus());
    const d = day("2026-11-20");
    fireEvent.pointerDown(d);
    fireEvent.blur(input, { relatedTarget: null }); // Safari: düğme odak almaz
    await flush();
    fireEvent.click(d);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(spy).toHaveBeenLastCalledWith("2026-11-20");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(input);
  });

  it("dışarı tıklama kapatır", () => {
    render(<Single />);
    const input = screen.getByLabelText("Tarih");
    act(() => input.focus());
    fireEvent.pointerDown(screen.getByRole("button", { name: "sonraki" }));
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });
});

function Range() {
  const [r, setR] = useState({ from: "2026-11-24", to: "2026-11-28" });
  return (
    <DateRangeField fromLabel="Giriş" toLabel="Çıkış" from={r.from} to={r.to} onChange={setR} />
  );
}

function DT({ onChange }: { onChange: (v: string) => void }) {
  const [v, setV] = useState("");
  return <DateTimeField label="Yayın" value={v} onChange={(x) => (setV(x), onChange(x))} />;
}

describe("tarih + saat — açılma", () => {
  it("elle tam tarih yazınca odak tarih girişinde kalır (yazım kesilmez); takvimden seçince saate geçer", async () => {
    const spy = vi.fn();
    render(<DT onChange={spy} />);
    const input = screen.getByLabelText("Yayın", { selector: "input[placeholder='GG.AA.YYYY']" });
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "15032027" } });
    await flush();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(spy).not.toHaveBeenCalledWith(expect.stringMatching(/T/)); // saat yokken değer yok
    fireEvent.change(input, { target: { value: "1503202" } }); // düzeltme
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "16.03.2027" } });
    fireEvent.click(day("2027-03-20"));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    await flush();
    expect(document.activeElement).toBe(screen.getByLabelText("Yayın — saat"));
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("aralık — açılma", () => {
  it("her iki girişe odak/tıklama açar; ikinci girişte bitiş aşaması; giriş→çıkış arası Tab'da açık kalır", async () => {
    render(<Range />);
    const from = screen.getByLabelText("Giriş");
    const to = screen.getByLabelText("Çıkış");
    act(() => from.focus());
    expect(from.getAttribute("aria-expanded")).toBe("true");
    expect(within(screen.getByRole("dialog")).getByText(/^Başlangıç:/).className).toContain(
      "is-on",
    );
    act(() => to.focus());
    fireEvent.blur(from, { relatedTarget: to });
    await flush();
    expect(to.getAttribute("aria-expanded")).toBe("true");
    expect(within(screen.getByRole("dialog")).getByText(/^Bitiş:/).className).toContain("is-on");
    expect(document.activeElement).toBe(to);
    fireEvent.change(to, { target: { value: "30.11.2026" } });
    expect((to as HTMLInputElement).value).toBe("30.11.2026");
    expect(day("2026-11-30").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(to);
  });

  it("başlangıçtan Tab bitişe geçer ve panel açık kalır; bitişten Tab alanı terk eder ve kapatır", () => {
    render(<Range />);
    const from = screen.getByLabelText("Giriş");
    const to = screen.getByLabelText("Çıkış");
    act(() => from.focus());
    fireEvent.keyDown(from, { key: "Tab" });
    expect(from.getAttribute("aria-expanded")).toBe("true");
    act(() => to.focus());
    fireEvent.keyDown(to, { key: "Tab", shiftKey: true }); // geri: başlangıca, açık kalır
    expect(to.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(to, { key: "Tab" });
    expect(to.getAttribute("aria-expanded")).toBe("false");
  });

  it("ikon açar ve takvime odaklar; açıkken ikon kapatmaz", () => {
    render(<Range />);
    const icon = screen.getByRole("button", { name: /Takvimi aç — Giriş ve Çıkış/ });
    fireEvent.click(icon);
    expect(document.activeElement?.getAttribute("data-day")).toBe("2026-11-24");
    fireEvent.click(icon);
    expect(screen.getByLabelText("Giriş").getAttribute("aria-expanded")).toBe("true");
  });
});

describe("mobil — dokunmatik", () => {
  beforeEach(() => {
    (window as { matchMedia?: unknown }).matchMedia = (q: string) => ({
      matches: q.includes("max-width"),
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  });
  it("giriş salt okunur (klavye açılmaz); dokunma alt paneli açar ve takvime odaklar; elle yazım alt panelde", () => {
    const spy = vi.fn();
    render(<Single onChange={spy} />);
    const input = screen.getByLabelText("Tarih") as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.getAttribute("inputmode")).toBe("none");
    act(() => input.focus());
    const dlg = screen.getByRole("dialog");
    expect(dlg.className).toContain("dp-sheet");
    expect(document.activeElement).toBe(day("2026-11-10"));
    const manual = within(dlg).getByLabelText("Elle yazın");
    act(() => manual.focus());
    fireEvent.change(manual, { target: { value: "05.12.2026" } });
    expect(spy).toHaveBeenLastCalledWith("2026-12-05");
    expect(input.value).toBe("05.12.2026");
    // takvim yazılanı izler, odak elle yazım alanında kalır (yazım kesilmez)
    expect(document.activeElement).toBe(manual);
    expect(screen.getByRole("button", { name: /Aralık 2026 — ay ve yıl seç/ })).toBeTruthy();
    expect(day("2026-12-05").getAttribute("aria-pressed")).toBe("true");
  });

  it("aralıkta iki elle yazım alanı; arka plana dokunma kapatır", () => {
    render(<Range />);
    const from = screen.getByLabelText("Giriş");
    act(() => from.focus());
    const dlg = screen.getByRole("dialog");
    const mt = within(dlg).getByLabelText("Çıkış");
    act(() => mt.focus());
    fireEvent.change(mt, { target: { value: "02.12.2026" } });
    expect(document.activeElement).toBe(mt);
    expect(day("2026-12-02").getAttribute("aria-pressed")).toBe("true");
    expect((screen.getAllByLabelText("Çıkış")[0] as HTMLInputElement).value).toBe("02.12.2026");
    fireEvent.pointerDown(document.querySelector(".dp-backdrop") as Element);
    expect(from.getAttribute("aria-expanded")).toBe("false");
  });
});

/* Tüm kullanımlarda ortak davranış (ekran bazında): girişe odak paneli açar, odak girişte kalır. */
describe("ekranlarda girişe odak ile açılma", () => {
  const opensOnFocus = (input: HTMLElement, dialogName: RegExp) => {
    act(() => input.focus());
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: dialogName })).toBeTruthy();
    expect(document.activeElement).toBe(input);
  };

  it("rezervasyon formu (Giriş/Çıkış)", async () => {
    mockApi({
      "GET /me": { body: me([...ALL, "reservations.create"]) },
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
    });
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    opensOnFocus(screen.getByLabelText(/^Giriş/, { selector: "input" }), /^Giriş – Çıkış seç$/);
  });

  it("blog yayın tarihi (tarih + saat)", async () => {
    mockApi({
      "GET /me": {
        body: me(["content.view", "content.create", "content.update", "content.publish"]),
      },
      "GET /settings/locales": {
        body: { defaultLocale: "tr", items: [{ code: "tr", isEnabled: true, sortOrder: 0 }] },
      },
      "GET /blog/categories": { body: { items: [] } },
    });
    renderAt("/icerik/blog/yeni");
    await screen.findByLabelText(/^Başlık/);
    opensOnFocus(
      screen.getByLabelText("Yayın tarihi", { selector: "input" }),
      /^Yayın tarihi — tarih seç$/,
    );
  });

  it("kullanıcı özel izin bitişi (modal içinde)", async () => {
    const UID = "00000000-0000-4000-8000-000000000002";
    mockApi({
      "GET /me": { body: me(["users.view", "users.manage_permissions"]) },
      [`GET /users/${UID}`]: {
        body: {
          id: UID,
          email: "u@x.test",
          fullName: "Kişi",
          isActive: true,
          isSuperAdmin: false,
          totpEnabled: true,
          invitationPending: false,
          lastLoginAt: null,
          roles: [],
          createdAt: "2026-01-01T00:00:00Z",
          overrides: [],
          effectivePermissions: [],
        },
      },
      "GET /permissions": { body: [] },
    });
    renderAt(`/kullanicilar/${UID}`);
    fireEvent.click(await screen.findByRole("button", { name: "Ekle" }));
    const dlg = await screen.findByRole("dialog", { name: "Özel izin" });
    opensOnFocus(
      within(dlg).getByLabelText("Bitiş (isteğe bağlı)", { selector: "input" }),
      /^Bitiş \(isteğe bağlı\) — tarih seç$/,
    );
  });

  it("paylaşım listesi son geçerlilik (modal içinde)", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /shared-lists": { body: { items: [] } },
      "GET /villas/options": { body: { items: [] } },
    });
    renderAt("/paylasim-listeleri");
    fireEvent.click(await screen.findByRole("button", { name: "Yeni liste" }));
    const dlg = await screen.findByRole("dialog", { name: "Yeni paylaşım listesi" });
    await waitFor(() => expect(within(dlg).getByLabelText("Son geçerlilik günü")).toBeTruthy());
    opensOnFocus(
      within(dlg).getByLabelText("Son geçerlilik günü"),
      /^Son geçerlilik günü — tarih seç$/,
    );
  });
});
