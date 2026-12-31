import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Button } from "../components/ui.tsx";
import { VF_STEPS, VillaGeneralForm } from "../features/villas/general-form.tsx";
import { VillaImages } from "../features/villas/images.tsx";
import { PublishPanel } from "../features/villas/publish-panel.tsx";
import { VillaPrices } from "../features/villas/prices.tsx";
import { READINESS_LABEL, type VillaDetail } from "../features/villas/types.ts";
import { VillaBar, VillaHero } from "../features/villas/villa-hero.tsx";
import "../villas.css";
import "../villa-detail.css";
import { ApiError, get, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";

type Tab = "genel" | "gorseller" | "fiyatlar" | "yayin";
type VfStepId = (typeof VF_STEPS)[number]["id"];
export const Route = createFileRoute("/_app/villalar/$id")({
  validateSearch: z.object({
    tab: z.enum(["genel", "gorseller", "fiyatlar", "yayin"]).optional(),
    /** Genel sekmesindeki form adımı (soldaki menü). */
    adim: z.enum(VF_STEPS.map((s) => s.id) as [VfStepId, ...VfStepId[]]).optional(),
  }),
  component: guarded(["villas.view"], VillaPage),
});

function VillaPage() {
  const { id } = Route.useParams();
  const { tab = "genel", adim } = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["villa", id], queryFn: () => get<VillaDetail>(`/villas/${id}`) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["villa", id] });
  const save = useAction(
    (body: Record<string, unknown>) => put<VillaDetail>(`/villas/${id}`, body),
    {
      success: (v) =>
        v.isActive || v.deletedAt
          ? "Villa kaydedildi."
          : v.readiness.blocking.length
            ? `Villa kaydedildi — taslakta, sitede görünmüyor. Yayın için eksik: ${v.readiness.blocking
                .map((b) => READINESS_LABEL[b.code] ?? b.code)
                .join(", ")}.`
            : "Villa kaydedildi — hâlâ taslakta. Sitede görünmesi için Yayın sekmesinden yayına alın.",
      onSuccess: (v) => (
        qc.setQueryData(["villa", id], v),
        void qc.invalidateQueries({ queryKey: ["villas"] })
      ),
    },
  );
  const conflict = save.error instanceof ApiError && save.error.isConflict;
  return (
    <RequirePermission perms={["villas.view"]}>
      <QueryView query={q}>
        {(v) => (
          <div className="vd">
            <VillaHero v={v} />
            <VillaBar<Tab>
              v={v}
              value={tab}
              onChange={(t) =>
                void navigate({ search: { tab: t }, replace: true, resetScroll: false })
              }
              onReady={() =>
                void navigate({ search: { tab: "yayin" }, replace: true, resetScroll: false })
              }
              tabs={[
                { value: "genel", label: "Genel" },
                { value: "gorseller", label: `Görseller (${v.images.length})` },
                { value: "fiyatlar", label: "Fiyatlar", hidden: !can("prices.view") },
                {
                  value: "yayin",
                  label: `Yayın${v.readiness.blocking.length ? ` (${v.readiness.blocking.length} eksik)` : ""}`,
                },
              ]}
            />
            {!v.isActive && !v.deletedAt && tab !== "yayin" ? (
              <DraftNotice
                villa={v}
                onPublishTab={() =>
                  void navigate({ search: { tab: "yayin" }, replace: true, resetScroll: false })
                }
              />
            ) : null}
            {tab === "genel" ? (
              <>
                {conflict ? (
                  <div className="alert alert-warning row" role="alert">
                    {save.error?.message}
                    <Button size="sm" onClick={() => (save.reset(), refresh())}>
                      Güncel hâlini yükle
                    </Button>
                  </div>
                ) : null}
                <VillaGeneralForm
                  key={v.revision}
                  villa={v}
                  busy={save.isPending}
                  fieldErrors={save.fieldErrors}
                  issues={save.issues}
                  onSave={(b) => save.mutate(b)}
                  step={adim ?? "temel"}
                  onStep={(s) =>
                    void navigate({
                      search: { tab: "genel", ...(s === "temel" ? {} : { adim: s }) },
                      replace: true,
                      resetScroll: false,
                    })
                  }
                />
              </>
            ) : tab === "gorseller" ? (
              <VillaImages villaId={id} images={v.images} onChanged={refresh} />
            ) : tab === "fiyatlar" ? (
              <VillaPrices
                villaId={id}
                villa={v}
                onVillaSaved={(nv) => (
                  qc.setQueryData(["villa", id], nv),
                  void qc.invalidateQueries({ queryKey: ["villas"] })
                )}
              />
            ) : (
              <PublishPanel
                villa={v}
                onChanged={refresh}
                onGo={(search) => void navigate({ search, resetScroll: false })}
              />
            )}
          </div>
        )}
      </QueryView>
    </RequirePermission>
  );
}

/**
 * Taslak villa her sekmede açıkça belirtilir: villa sessizce taslakta kalmasın (ör. görsel yüklenemediği için
 * "Hazır görsel yok" eksiği varken yalnız Yayın sekmesine bakılmadan fark edilmeyebilir).
 */
function DraftNotice({ villa, onPublishTab }: { villa: VillaDetail; onPublishTab: () => void }) {
  const { blocking } = villa.readiness;
  return (
    <div className={`alert ${blocking.length ? "alert-warning" : "alert-info"} row`} role="status">
      <span>
        <strong>Taslak — sitede görünmüyor.</strong>{" "}
        {blocking.length
          ? `Yayına alınabilmesi için eksik: ${blocking.map((b) => READINESS_LABEL[b.code] ?? b.code).join(", ")}.`
          : "Eksik yok; Yayın sekmesinden yayına alabilirsiniz."}
      </span>
      <Button size="sm" onClick={onPublishTab}>
        Yayın sekmesine git
      </Button>
    </div>
  );
}
