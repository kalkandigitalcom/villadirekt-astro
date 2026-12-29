import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/icon.tsx";
import { QueryView } from "../../components/states.tsx";
import { get } from "../../lib/api.ts";
import { todayIso } from "../../lib/format.ts";
import { isMasked, waNumber } from "../../lib/phone.ts";
import { searchKey } from "../../lib/search.ts";
import type { Offer } from "../inquiries.tsx";
import { budgetText, peopleText } from "../offers/offer-card.tsx";
import { flattenRegions, useCatalog, useRegions } from "../villas/hooks.ts";
import { VillaFinder } from "./finder.tsx";

/** Müşterinin seçtiği adlar (sitenin herhangi bir dilinde) kayıtlarla eşlenir. */
function match(
  tokens: string[],
  rows: { id: string; translations: { name: string; slug?: string }[] }[],
) {
  return tokens.map((label) => ({
    label,
    id:
      rows.find((r) =>
        r.translations.some((t) => searchKey(t.name) === searchKey(label) || t.slug === label),
      )?.id ?? null,
  }));
}

const TITLE: Record<string, (name: string) => string> = {
  tr: (n) => `${n} için seçtiklerimiz`,
  de: (n) => `Unsere Auswahl für ${n}`,
  en: (n) => `Our selection for ${n}`,
};

/**
 * Teklif talebinden villa bulma: tarih, kişi ve bölge hazır gelir; tip ve özellik istekleri basılınca süzer (hepsi
 * birden çoğu zaman sonuç bırakmaz). Bağlantı müşterinin kendi numarasına ve dilinde hazırlanır.
 */
export function OfferFinder({ id }: { id: string }) {
  const offer = useQuery({
    queryKey: ["inquiries", "offer", id],
    queryFn: () => get<Offer>(`/inquiries/offers/${id}`),
  });
  const regions = useRegions();
  const types = useCatalog("villa-types");
  const features = useCatalog("features");
  const settled = [regions, types, features].every((x) => !x.isPending);
  return (
    <QueryView query={offer}>
      {(o) => {
        if (!settled) return null;
        const places = match(
          o.regionTokens,
          flattenRegions(regions.data ?? []).map((r) => r.node),
        );
        const dated = Boolean(o.startDate && o.endDate && o.startDate >= todayIso());
        const wishes = [
          ...match(o.villaTypeTokens, types.data ?? []).map((w) => ({
            ...w,
            kind: "types" as const,
          })),
          ...match(o.featureTokens, features.data ?? []).map((w) => ({
            ...w,
            kind: "features" as const,
          })),
        ];
        const money = budgetText(o);
        const lang = o.locale && TITLE[o.locale] ? o.locale : "tr";
        return (
          <>
            <aside className="sh-offer" aria-label="Müşterinin talebi">
              <div>
                <h2>{o.fullName} için villa seçiyorsunuz</h2>
                <p>
                  {peopleText(o)}
                  {money ? `. Bütçe: ${money}` : ""}
                  {o.startDate && !dated
                    ? ". İstediği tarih geçti ya da eksik, yenisini seçin"
                    : ""}
                  {o.startDate ? "" : ". Tarihi esnek"}.
                </p>
                {places.some((p) => !p.id) ? (
                  <p>
                    Süzgeçte bulunamayan bölge:{" "}
                    {places
                      .filter((p) => !p.id)
                      .map((p) => p.label)
                      .join(", ")}
                  </p>
                ) : null}
                {o.note ? <blockquote>{o.note}</blockquote> : null}
              </div>
              <Link to="/teklif-talepleri">
                <Icon name="arrow-left" size={16} /> Taleplere dön
              </Link>
            </aside>
            <VillaFinder
              canShare
              start={{
                ...(dated ? { checkIn: o.startDate ?? "", checkOut: o.endDate ?? "" } : {}),
                guests: String(Math.min(20, o.adults + o.children)),
                regions: places.flatMap((p) => p.id ?? []),
              }}
              wishes={wishes}
              customer={{
                offerId: o.id,
                pending: o.status === "pending",
                title: isMasked(o.fullName) ? "" : (TITLE[lang]?.(o.fullName) ?? ""),
                locale: o.locale ?? null,
                whatsapp: o.phone && !isMasked(o.phone) ? waNumber(o.phone) : "",
              }}
            />
          </>
        );
      }}
    </QueryView>
  );
}
