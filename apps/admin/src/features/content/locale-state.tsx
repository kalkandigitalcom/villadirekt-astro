import { Icon } from "../../components/icon.tsx";
import { formLocale } from "../inquiries.tsx";
import { useEnabledLocales } from "./locale-editor.tsx";

/** Kayıt sitenin hangi dillerinde yazılmış, hangisi eksik. */
export function LocaleState({ written }: { written: string[] }) {
  const { locales } = useEnabledLocales();
  return (
    <ul className="pg-langs" aria-label="Diller">
      {locales
        .filter((l) => written.includes(l))
        .map((l) => (
          <li key={l}>
            <Icon name="check" size={14} /> {formLocale(l)}
          </li>
        ))}
      {locales
        .filter((l) => !written.includes(l))
        .map((l) => (
          <li key={l} className="is-missing">
            {formLocale(l)} yok
          </li>
        ))}
    </ul>
  );
}
