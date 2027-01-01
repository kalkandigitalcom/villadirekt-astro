import type { PaidFeatures } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { QueryView } from "../../components/states.tsx";
import { TextField } from "../../components/ui.tsx";
import { get, put } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { Box, LeaveGuard, SaveBar, Switch } from "./shared.tsx";

const PAID_FEATURES = [
  {
    key: "priceImport",
    title: "Mesajdan ve fotoğraftan fiyat girişi",
    where: "Villanın Fiyatlar bölümünde",
  },
  {
    key: "driveImport",
    title: "Drive linkinden ve ZIP’ten fotoğraf aktarma",
    where: "Villanın Görseller bölümünde",
  },
  {
    key: "whatsappCalendar",
    title: "WhatsApp gruplarından takvim kapatma",
    where: "Açılınca Satış menüsünde çıkar, kilitliyken Panel’de tanıtımı görünür",
  },
] as const;

/** Ücretli özelliklerin kilitleri. Sunucu da yalnız Super Admin'e izin verir. */
export function PaidFeaturesTab() {
  const q = useQuery({
    queryKey: ["settings", "paid-features"],
    queryFn: () => get<PaidFeatures>("/settings/paid-features"),
  });
  return <QueryView query={q}>{(d) => <PaidForm key={JSON.stringify(d)} data={d} />}</QueryView>;
}

function PaidForm({ data }: { data: PaidFeatures }) {
  const driveReady = useMe().data?.driveImport?.ready ?? false;
  const start = {
    priceImport: data.priceImport,
    driveImport: data.driveImport,
    whatsappCalendar: data.whatsappCalendar,
    whatsapp: data.whatsapp ? `+${data.whatsapp}` : "",
  };
  const [f, setF] = useState(start);
  const dirty = JSON.stringify(f) !== JSON.stringify(start);
  const save = useAction(() => put<PaidFeatures>("/settings/paid-features", f), {
    success: "Kaydedildi.",
    invalidate: [["settings", "paid-features"], ["me"]],
  });
  return (
    <form
      className="st-form"
      noValidate
      onSubmit={(e: FormEvent) => (e.preventDefault(), save.mutate(undefined))}
    >
      <LeaveGuard dirty={dirty} />
      <Box
        icon="lock"
        title="Ücretli özellikler"
        text="Kapalıyken müşteriniz tanıtımı görür, düğmeye basınca özelliğin ücretli olduğu yazar. Siz kapalıyken de kullanabilirsiniz."
      >
        {PAID_FEATURES.map((x) => (
          <Switch
            key={x.key}
            label={x.title}
            checked={f[x.key]}
            onChange={(v) => setF({ ...f, [x.key]: v })}
            text={
              <>
                {data[x.key] ? "Müşteriye açık" : "Kilitli"}. {x.where}.
                {x.key === "driveImport" && !driveReady ? (
                  <b className="st-warn">
                    {" "}
                    Google Drive bağlantısı sunucuda henüz kurulmadı, kurulana kadar Drive linki
                    çalışmaz.
                  </b>
                ) : null}
              </>
            }
          />
        ))}
      </Box>
      <Box
        icon="chat"
        title="Satın almak isteyen size nasıl ulaşsın?"
        text="Kilitli özelliğin ekranında WhatsApp düğmesi çıkar."
      >
        <TextField
          label="WhatsApp numarası"
          value={f.whatsapp}
          onChange={(e) => setF({ ...f, whatsapp: e.target.value })}
          inputMode="tel"
          placeholder="+90 532 123 45 67"
          error={save.fieldErrors["whatsapp"]}
          hint="Boş bırakırsanız “yazılımcınıza iletin” yazar."
        />
      </Box>
      <SaveBar dirty={dirty} busy={save.isPending} onUndo={() => (save.reset(), setF(start))} />
    </form>
  );
}
