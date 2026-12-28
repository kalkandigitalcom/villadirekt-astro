import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { AssetPicker, type AssetView } from "./asset-picker.tsx";

/** Bölge / villa tipi kapak görseli: seçilince hemen kaydedilir (ayrı uç, ADR 0016). */
export function CoverField({
  base,
  id,
  purpose,
  permission,
}: {
  base: "/regions" | "/villa-types";
  id: string;
  purpose: "region_cover" | "villa_type_cover";
  permission: string;
}) {
  const can = useCan();
  const qc = useQueryClient();
  const key = ["cover", base, id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => get<{ cover: AssetView | null }>(`${base}/${id}/cover`),
  });
  const save = useAction(
    (assetId: string | null) =>
      put<{ cover: AssetView | null }>(`${base}/${id}/cover`, { assetId }),
    {
      success: "Kapak görseli kaydedildi.",
      onSuccess: (r) => {
        qc.setQueryData(key, r);
        void qc.invalidateQueries({
          queryKey: base === "/regions" ? ["regions"] : ["catalog", "villa-types"],
        });
      },
    },
  );
  return (
    <AssetPicker
      label="Kapak görseli"
      purpose={purpose}
      value={q.data?.cover ?? null}
      disabled={!can(permission) || q.isPending || save.isPending}
      hint="Sitede sayfa başında ve kartlarda kullanılır; en az 600 px."
      onChange={(a) => save.mutate(a?.id ?? null)}
    />
  );
}
