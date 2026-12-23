import { useCallback, useEffect, useState } from "react";
import {
  CURRENCY_EVENT,
  formatDisplay,
  isCurrency,
  pageRates,
  storedCurrency,
  type DisplayCurrency,
} from "../lib/currency.ts";
import { localeTag } from "../lib/i18n.ts";

/**
 * Adalarda görüntüleme para birimi: sunucu çıktısı TL (hidrasyon uyumu), sonra kayıtlı seçime geçer ve başlıktaki
 * seçici değişince güncellenir. `money(kuruş TL)`, `moneyFrom(tutar, para birimi)`.
 */
export function useCurrency(locale: string) {
  const [cur, setCur] = useState<DisplayCurrency>("TRY");
  useEffect(() => {
    setCur(storedCurrency(pageRates().rates));
    const on = (e: Event) => {
      const next = (e as CustomEvent<unknown>).detail;
      if (isCurrency(next)) setCur(next);
    };
    window.addEventListener(CURRENCY_EVENT, on);
    return () => window.removeEventListener(CURRENCY_EVENT, on);
  }, []);
  const tag = localeTag(locale);
  const moneyFrom = useCallback(
    (minor: number, from: string) => formatDisplay(minor, from, cur, pageRates().rates, tag),
    [cur, tag],
  );
  const money = useCallback((minor: number) => moneyFrom(minor, "TRY"), [moneyFrom]);
  return { cur, money, moneyFrom };
}
