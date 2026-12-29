import type { Role } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { get } from "../../lib/api.ts";

export const useRoles = (enabled = true) =>
  useQuery({ queryKey: ["roles"], queryFn: () => get<Role[]>("/roles"), enabled });

/** Rol seçimi: her rol, ne işe yaradığıyla birlikte bir satır. */
export function RolePicker({
  roles,
  value,
  onChange,
}: {
  roles: Role[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="us-roles">
      <legend>Rolü</legend>
      {roles.map((r) => (
        <label key={r.id}>
          <input
            type="checkbox"
            checked={value.includes(r.id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, r.id] : value.filter((x) => x !== r.id))
            }
          />
          <span>
            <b>{r.name}</b>
            <small>
              {r.grantsAll
                ? "Her şeyi yapabilir."
                : (r.description ?? `${r.permissions.length} izin`)}
            </small>
          </span>
        </label>
      ))}
      <p>Yalnız kendi yetkileriniz içinde kalan rolleri verebilirsiniz.</p>
    </fieldset>
  );
}
