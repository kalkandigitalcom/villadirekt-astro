import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  AdvancedPicker,
  DateRangePicker,
  GuestsPicker,
  RegionPicker,
  TypePicker,
} from "../src/islands/search/pickers.tsx";

/** Vitrin arama çubuğu seçicileri: alana basınca açılan pencere; değer gizli alanlarla GET formuna gider. */
afterEach(cleanup);

const regions = [
  { slug: "kalkan", name: "Kalkan", depth: 0 },
  { slug: "kiziltas", name: "Kızıltaş", depth: 1 },
  { slug: "kas", name: "Kaş", depth: 0 },
];
const hidden = (c: HTMLElement, name: string) =>
  c.querySelector<HTMLInputElement>(`input[type=hidden][name=${name}]`)!;

describe("RegionPicker", () => {
  it("üst bölge altlarını kapsar; alana yazınca süzülür; Esc kapatır ve odak alana döner", () => {
    const { container } = render(<RegionPicker locale="tr" regions={regions} />);
    const field = screen.getByRole("button", { name: /Bölge/ });
    expect(field.textContent).toContain("Nereye?");
    expect(hidden(container, "region").disabled).toBe(true);
    fireEvent.click(field);
    const input = screen.getByRole("textbox", { name: "Bölge ara" });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "KIZIL" } });
    expect(screen.queryByLabelText("Kalkan")).toBeNull();
    fireEvent.click(screen.getByLabelText("Kızıltaş"));
    fireEvent.change(input, { target: { value: "" } });
    const kalkan = screen.getByLabelText("Kalkan") as HTMLInputElement;
    expect(kalkan.indeterminate).toBe(true);
    fireEvent.click(screen.getByLabelText("Kaş"));
    expect(hidden(container, "region")).toMatchObject({ value: "kiziltas,kas", disabled: false });
    fireEvent.click(kalkan);
    expect(hidden(container, "region").value).toBe("kalkan,kas");
    expect((screen.getByLabelText("Kızıltaş") as HTMLInputElement).checked).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    const back = screen.getByRole("button", { name: /Bölge/ });
    expect(document.activeElement).toBe(back);
    expect(back.textContent).toContain("Kalkan, Kaş");
  });

  it("sekmeler düzeye göre süzer; Enter ilk eşleşmeyi seçip kapatır, bulunamazsa söyler", () => {
    const { container } = render(<RegionPicker locale="tr" regions={regions} />);
    fireEvent.click(screen.getByRole("button", { name: /Bölge/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mahalleler" }));
    expect(screen.queryByLabelText("Kaş")).toBeNull();
    expect(screen.getByLabelText("Kızıltaş")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "İlçeler" })).toBeNull();
    const input = screen.getByRole("textbox", { name: "Bölge ara" });
    fireEvent.change(input, { target: { value: "bodrum" } });
    expect(screen.getByText(/bodrum.*bulunamadı/)).toBeTruthy();
    fireEvent.change(input, { target: { value: "kas" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(hidden(container, "region").value).toBe("kas");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("adresteki seçim yüklenir; üstü seçili alt ve bilinmeyen atılır; Temizle boşaltır", () => {
    const { container } = render(
      <RegionPicker
        locale="tr"
        regions={regions}
        selected={["kiziltas", "kalkan", "yok"]}
        variant="form"
      />,
    );
    expect(hidden(container, "region").value).toBe("kalkan");
    fireEvent.click(screen.getByRole("button", { name: /Bölge/ }));
    fireEvent.click(screen.getByRole("button", { name: "Temizle" }));
    expect(hidden(container, "region").disabled).toBe(true);
  });
});

describe("TypePicker", () => {
  it("çoklu villa tipi: type alanına virgülle; uzun iki ad kısaltılır", () => {
    const types = [
      { slug: "balayi", name: "Balayı Villaları" },
      { slug: "muhafazakar", name: "Muhafazakar Villalar" },
    ];
    const { container } = render(<TypePicker locale="tr" types={types} />);
    const field = screen.getByRole("button", { name: /Villa tipi/ });
    expect(field.textContent).toContain("Tüm tipler");
    fireEvent.click(field);
    fireEvent.click(screen.getByLabelText("Balayı Villaları"));
    fireEvent.click(screen.getByLabelText("Muhafazakar Villalar"));
    expect(hidden(container, "type").value).toBe("balayi,muhafazakar");
    expect(field.textContent).toContain("Balayı Villaları +1");
  });
});

describe("GuestsPicker", () => {
  it("yetişkin + çocuk: toplam guests, çocuk children alanına; çocuk eklenince en az 1 yetişkin", () => {
    const { container } = render(<GuestsPicker locale="tr" />);
    const field = screen.getByRole("button", { name: /Kişi/ });
    expect(field.textContent).toContain("Farketmez");
    expect(hidden(container, "guests").disabled).toBe(true);
    fireEvent.click(field);
    fireEvent.click(screen.getByRole("button", { name: "Çocuk sayısını artır" }));
    expect(hidden(container, "guests").value).toBe("2");
    expect(hidden(container, "children").value).toBe("1");
    expect(field.textContent).toContain("1 yetişkin, 1 çocuk");
    // Çocuk varken son yetişkin azaltılamaz.
    expect(
      (screen.getByRole("button", { name: "Yetişkin sayısını azalt" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Temizle" }));
    expect(hidden(container, "guests").disabled).toBe(true);
    expect(hidden(container, "children").disabled).toBe(true);
  });

  it("adresten: toplam 4, çocuk 1 → 3 yetişkin", () => {
    render(<GuestsPicker locale="tr" guests={4} kids={1} variant="form" />);
    expect(screen.getByRole("button", { name: /Kişi/ }).textContent).toContain(
      "3 yetişkin, 1 çocuk",
    );
  });
});

describe("AdvancedPicker", () => {
  it("adresteki seçimlerle açılır (liste ve arama sayfaları)", () => {
    const { container } = render(
      <AdvancedPicker
        locale="tr"
        features={[{ id: "f1", name: "Jakuzi" }]}
        selected={{ flex: true, pools: ["childPool"], features: ["f1"] }}
      />,
    );
    const sent = [...container.querySelectorAll<HTMLInputElement>("input[type=hidden]")]
      .filter((x) => !x.disabled)
      .map((x) => `${x.name}=${x.value}`);
    expect(sent).toEqual(["flex=1", "childPool=1", "features=f1"]);
    expect(container.querySelector(".pk-count")?.textContent).toBe("3");
  });

  it("ayar düğmesi: esnek tarih, havuz ve özellikler; pencere kapansa da forma gider", () => {
    const features = [
      { id: "11111111-1111-4111-8111-111111111111", name: "Jakuzi" },
      { id: "22222222-2222-4222-8222-222222222222", name: "Sauna" },
    ];
    const { container } = render(<AdvancedPicker locale="tr" features={features} />);
    const btn = screen.getByRole("button", { name: /Daha fazla filtre/ });
    fireEvent.click(btn);
    fireEvent.click(screen.getByLabelText(/3 gün önceki ve sonraki/));
    fireEvent.click(screen.getByLabelText("Isıtmalı havuz"));
    fireEvent.click(screen.getByLabelText("Jakuzi"));
    fireEvent.click(screen.getByLabelText("Sauna"));
    fireEvent.click(screen.getByRole("button", { name: "Tamam" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(hidden(container, "flex").disabled).toBe(false);
    expect(hidden(container, "heatedPool").disabled).toBe(false);
    expect(hidden(container, "childPool").disabled).toBe(true);
    expect(hidden(container, "features").value).toBe(`${features[0]!.id},${features[1]!.id}`);
    expect(btn.textContent).toContain("4");
  });
});

describe("DateRangePicker", () => {
  it("alana basınca takvim; giriş ve çıkış seçilince kapanır ve tarihler forma yazılır", () => {
    const { container } = render(<DateRangePicker locale="tr" today="2027-06-01" />);
    const field = screen.getByRole("button", { name: /Tarihler/ });
    expect(field.textContent).toContain("Tarih seçin");
    fireEvent.click(field);
    const day = (d: string) =>
      container.querySelector<HTMLButtonElement>(`button[data-day="${d}"]`)!;
    fireEvent.click(day("2027-06-10"));
    expect(hidden(container, "checkIn").disabled).toBe(true); // çıkış seçilmeden gönderilmez
    fireEvent.click(day("2027-06-14"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(hidden(container, "checkIn")).toMatchObject({ value: "2027-06-10", disabled: false });
    expect(hidden(container, "checkOut").value).toBe("2027-06-14");
    expect(field.textContent).toMatch(/10 Haz.*14 Haz/);
  });

  it("geçmiş gün seçilemez; adresteki tarihler başlangıç değeri", () => {
    const { container } = render(
      <DateRangePicker locale="tr" today="2027-06-05" checkIn="2027-06-10" checkOut="2027-06-12" />,
    );
    expect(hidden(container, "checkOut").value).toBe("2027-06-12");
    fireEvent.click(screen.getByRole("button", { name: /Tarihler/ }));
    const past = container.querySelector<HTMLButtonElement>('button[data-day="2027-06-02"]')!;
    expect(past.getAttribute("aria-disabled")).toBe("true");
  });
});
