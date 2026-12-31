import { Icon } from "../../components/icon.tsx";
import { TextField } from "../../components/ui.tsx";
import "../../rooms.css";

/** Sayı kutusu: − ve + ile ya da yazarak. En küçük değerin altına inince boşalır (null). */
export function Counter({
  label,
  unit,
  value,
  min = 1,
  max,
  required = false,
  placeholder,
  error,
  onChange,
}: {
  label: string;
  /** Düğmelerin okunuşu: "Bir gece artır". */
  unit: string;
  value: number | null;
  min?: number;
  max?: number;
  /** Boş kalamaz: en küçük değerde − kapanır. */
  required?: boolean;
  placeholder?: string;
  error?: string | undefined;
  onChange: (n: number | null) => void;
}) {
  return (
    <div className="rm-count is-wide">
      <button
        type="button"
        aria-label={`Bir ${unit} azalt`}
        disabled={value === null || (required && value <= min)}
        onClick={() => onChange(value !== null && value > min ? value - 1 : null)}
      >
        <i aria-hidden />
      </button>
      <TextField
        label={label}
        type="number"
        min={min}
        {...(max === undefined ? {} : { max })}
        required={required}
        {...(placeholder ? { placeholder } : {})}
        value={value ?? ""}
        error={error}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
      />
      <button
        type="button"
        aria-label={`Bir ${unit} artır`}
        disabled={max !== undefined && value !== null && value >= max}
        onClick={() => onChange(value === null ? min : value + 1)}
      >
        <Icon name="plus" size={19} />
      </button>
    </div>
  );
}
