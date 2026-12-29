import type { Role } from "@villa/contracts";
import { useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { Button, Checkbox, Modal, SelectField, TextField } from "../../components/ui.tsx";
import { patch, post, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { searchKey } from "../../lib/search.ts";
import { MODULES, moduleName, type Permission } from "./permissions.tsx";

/** Sunucunun istediği iç ad rolün adından üretilir ("Ön Büro" → "on_buro"); kullanıcı görmez. */
export function roleKey(name: string, taken: string[]): string {
  let base = searchKey(name)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (!/^[a-z]/.test(base) || base.length < 2) base = `rol_${base}`.replace(/_+$/, "");
  let key = base;
  for (let n = 2; taken.includes(key); n++) key = `${base}_${n}`;
  return key;
}

const isView = (p: Permission) => p.action.startsWith("view");

export function RoleDialog({
  role,
  from,
  roles,
  onClose,
}: {
  /** null: yeni rol. */
  role: Role | null;
  /** Yeni rolün örnek aldığı rol. */
  from?: Role | undefined;
  roles: Role[];
  onClose: () => void;
}) {
  const can = useCan();
  const editable = role ? can("roles.update") : can("roles.create");
  const [name, setName] = useState(role?.name ?? (from ? `${from.name} (kopya)` : ""));
  const [description, setDescription] = useState((role ?? from)?.description ?? "");
  const [perms, setPerms] = useState<string[]>((role ?? from)?.permissions ?? []);
  const save = useAction(
    async () => {
      const text = description.trim() || null;
      if (!role)
        return post("/roles", {
          key: roleKey(
            name,
            roles.map((r) => r.key),
          ),
          name,
          description: text,
          permissions: perms,
        });
      await patch(`/roles/${role.id}`, { name, description: text });
      return put(`/roles/${role.id}/permissions`, { permissions: perms });
    },
    {
      success: "Rol kaydedildi.",
      invalidate: [["roles"], ["users"], ["user"]],
      onSuccess: onClose,
    },
  );
  const setModule = (list: Permission[], on: Permission[]) =>
    setPerms([
      ...perms.filter((k) => !list.some((p) => p.key === k)),
      ...on.map((p) => p.key as string),
    ]);
  return (
    <Modal
      open
      wide
      title={role ? role.name : "Yeni rol"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{editable ? "Vazgeç" : "Kapat"}</Button>
          {editable ? (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(undefined)}>
              Kaydet
            </Button>
          ) : null}
        </>
      }
    >
      <div className="stack">
        {role && role.userCount > 0 && editable ? (
          <p className="alert alert-info">
            Kaydedince bu roldeki {role.userCount} kişinin yetkileri hemen değişir.
          </p>
        ) : null}
        <div className="us-fields">
          <TextField
            label="Rolün adı"
            placeholder="Örneğin: Ön büro"
            value={name}
            disabled={!editable}
            error={save.fieldErrors["name"] ?? save.fieldErrors["key"]}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label="Kısa açıklama"
            placeholder="Kim için, ne yapar?"
            value={description}
            disabled={!editable}
            error={save.fieldErrors["description"]}
            onChange={(e) => setDescription(e.target.value)}
          />
          {!role ? (
            <SelectField
              label="Hazır bir rolden başla"
              defaultValue={from?.id ?? ""}
              onChange={(e) =>
                setPerms(roles.find((r) => r.id === e.target.value)?.permissions ?? [])
              }
              options={[
                { value: "", label: "Boş başla" },
                ...roles.filter((r) => !r.grantsAll).map((r) => ({ value: r.id, label: r.name })),
              ]}
            />
          ) : null}
        </div>
        <h3 className="rl-title">Neler yapabilsin?</h3>
        <div className="rl-mods">
          {MODULES.map(([m, list]) => (
            <ModuleRow
              key={m}
              name={moduleName(m)}
              list={list}
              on={list.filter((p) => perms.includes(p.key))}
              disabled={!editable}
              onChange={(on) => setModule(list, on)}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** Bir panel bölümü: hazır düzeyler (Yok / Görür / Hepsi), isteyene tek tek seçim. */
function ModuleRow({
  name,
  list,
  on,
  disabled,
  onChange,
}: {
  name: string;
  list: Permission[];
  on: Permission[];
  disabled: boolean;
  onChange: (on: Permission[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const views = list.filter(isView);
  const levels: [string, Permission[]][] =
    list.length === 1
      ? [
          ["Yok", []],
          ["Var", list],
        ]
      : [
          ["Yok", []],
          ...(views.length ? [["Yalnız görür", views] as [string, Permission[]]] : []),
          ["Hepsi", list],
        ];
  const same = (a: Permission[]) => a.length === on.length && a.every((p) => on.includes(p));
  const custom = !levels.some(([, l]) => same(l));
  const toggle = (p: Permission, yes: boolean) => {
    // Göremeyen değiştiremez: işlem izni görmeyi de açar, görme kapanınca bölümün hepsi kapanır.
    if (!yes) return onChange(isView(p) ? [] : on.filter((x) => x !== p));
    onChange(list.filter((x) => x === p || on.includes(x) || (!isView(p) && isView(x))));
  };
  return (
    <section className={`rl-mod ${on.length ? "is-on" : ""}`} aria-label={name}>
      <div className="rl-line">
        <h4>{name}</h4>
        <div className="rl-levels" role="group" aria-label={`${name}: yetki`}>
          {levels.map(([label, l]) => (
            <button
              key={label}
              type="button"
              aria-pressed={same(l)}
              disabled={disabled}
              onClick={() => onChange(l)}
            >
              {label}
            </button>
          ))}
        </div>
        {list.length > 1 ? (
          <button
            type="button"
            className="rl-more"
            aria-expanded={open}
            aria-label={`${name}: tek tek seç`}
            onClick={() => setOpen(!open)}
          >
            {custom ? `${on.length}/${list.length} seçili` : "Tek tek"}
            <Icon name="chevron-down" size={16} />
          </button>
        ) : (
          <span className="rl-what">{list[0]?.description}</span>
        )}
      </div>
      {open ? (
        <div className="rl-each">
          {list.map((p) => (
            <Checkbox
              key={p.key}
              disabled={disabled}
              label={
                <span>
                  {p.description}
                  {p.critical ? <em>Önemli</em> : null}
                </span>
              }
              checked={on.includes(p)}
              onChange={(yes) => toggle(p, yes)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
