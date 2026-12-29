import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { VillaFinder } from "../features/share/finder.tsx";
import { OfferFinder } from "../features/share/offer-finder.tsx";
import { listState, SentLists, useSentLists } from "../features/share/sent-lists.tsx";
import { useCan } from "../lib/auth.ts";
import "../villas.css";
import "../share.css";

export const Route = createFileRoute("/_app/paylasim-listeleri")({
  validateSearch: z.object({
    sekme: z.enum(["gonderilen"]).optional(),
    /** Teklif talebinden gelindi. */
    talep: z.uuid().optional(),
  }),
  component: guarded(["villas.view"], SharedListsPage),
});

/** Müşteriye özel villa seçkisi: tarih ve isteğe uyan villalar bulunur, seçilir, tek bağlantıyla gönderilir. */
function SharedListsPage() {
  const can = useCan();
  const canShare = can("villas.update", "reservations.create");
  const { sekme, talep } = Route.useSearch();
  const navigate = Route.useNavigate();
  const sent = useSentLists();
  const open = (sent.data ?? []).filter((r) => listState(r, Date.now()) === "active").length;
  const go = (s: "gonderilen" | undefined) => void navigate({ search: { sekme: s, talep } });
  return (
    <>
      <PageHeader
        title="Paylaşım listeleri"
        subtitle="Müşterinin tarihine uygun villaları bulun, seçin, tek bağlantıyla gönderin."
      />
      <div className="sh-tabs" role="tablist" aria-label="Paylaşım listeleri">
        <button type="button" role="tab" aria-selected={!sekme} onClick={() => go(undefined)}>
          <Icon name="home" size={17} /> Villa seç
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sekme === "gonderilen"}
          onClick={() => go("gonderilen")}
        >
          <Icon name="chat" size={17} /> Gönderilenler
          {open ? <b>{open} açık</b> : null}
        </button>
      </div>
      {/* Sekme değişince seçim kaybolmasın diye ekran kapanmaz, gizlenir. */}
      <div hidden={sekme === "gonderilen"}>
        {talep && canShare && can("inquiries.view") ? (
          <OfferFinder key={talep} id={talep} />
        ) : (
          <VillaFinder canShare={canShare} />
        )}
      </div>
      {sekme === "gonderilen" ? (
        <SentLists canCancel={canShare} onNew={() => go(undefined)} />
      ) : null}
    </>
  );
}
