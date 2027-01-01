import type { WhatsappSetup } from "@villa/contracts";
import { useState } from "react";
import { ConfirmDialog } from "../../components/confirm.tsx";
import { Icon } from "../../components/icon.tsx";
import { Button, TextField } from "../../components/ui.tsx";
import { del, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { waited } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { searchKey } from "../../lib/search.ts";
import { useVillaOptions, villaLabel } from "../reservations/hooks.ts";
import { VillaSearch } from "../reservations/villa-search.tsx";
import { DeviceDialog } from "./dialogs.tsx";

type Group = WhatsappSetup["groups"][number];
type Device = WhatsappSetup["devices"][number];
/** Bu kadar süre ses gelmezse kırmızı uyarı. Telefon uykudayken seyrek haber verir. */
const SILENT_MS = { mac: 30 * 60_000, phone: 3 * 3_600_000 };
const KIND = { mac: "Mac", phone: "Telefon" };

export function deviceState(d: WhatsappSetup): { text: string; tone: "ok" | "warn" | "bad" } {
  if (!d.devices.length) return { text: "Bağlı cihaz yok", tone: "warn" };
  const on = d.devices.filter((x) => x.online);
  if (on.length) {
    const both = new Set(on.map((x) => x.kind)).size > 1;
    return {
      text: both ? "Mac ve telefon bağlı" : `${KIND[on[0]?.kind ?? "mac"]} bağlı`,
      tone: "ok",
    };
  }
  const last = d.devices
    .flatMap((x) => (x.lastSeenAt ? [{ at: x.lastSeenAt, kind: x.kind }] : []))
    .sort((x, y) => x.at.localeCompare(y.at))
    .at(-1);
  if (!last) return { text: "Cihaz eklendi, program henüz bağlanmadı", tone: "warn" };
  const text = `${last.kind === "mac" ? "Mac’ten" : "Telefondan"} son ses ${waited(last.at)} önce geldi`;
  return Date.now() - Date.parse(last.at) > SILENT_MS[last.kind]
    ? { text: `${text}, açık olduğuna bakın`, tone: "bad" }
    : { text, tone: "warn" };
}

/** Cihaz bağlantısı ve grup ↔ villa eşleştirmesi. */
export function WhatsappSetupView({ data }: { data: WhatsappSetup }) {
  const edit = useCan()("availability.update");
  const [adding, setAdding] = useState<Device["kind"] | null>(null);
  const [removing, setRemoving] = useState<Device | null>(null);
  const [clearing, setClearing] = useState(false);
  const [search, setSearch] = useState("");
  const inv = { invalidate: [["whatsapp", "setup"]] };
  const remove = useAction((id: string) => del(`/whatsapp/devices/${id}`), {
    success: "Cihaz kaldırıldı.",
    ...inv,
    onSuccess: () => setRemoving(null),
  });
  const clear = useAction(() => del("/whatsapp/data"), {
    success: "Gruplar ve mesajlar silindi.",
    invalidate: [["whatsapp"]],
    onSuccess: () => setClearing(false),
  });
  const pair = useAction(
    (v: { id: string; villaId: string | null }) =>
      put(`/whatsapp/groups/${v.id}`, { villaId: v.villaId }),
    { success: "Kaydedildi.", ...inv },
  );
  const key = searchKey(search);
  // Bağlananlar, villa önerisi olanlar, kalanlar.
  const rank = (g: Group) => (g.villaId ? 1 : g.suggestedVillaId ? 0 : 2);
  const groups = data.groups
    .filter((g) => !key || searchKey(`${g.name} ${g.villaTitle ?? ""}`).includes(key))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "tr"));
  const paired = data.groups.filter((g) => g.villaId).length;
  return (
    <>
      <section className="ic" aria-labelledby="wa-dev">
        <header>
          <h2 id="wa-dev">Cihazlar</h2>
          {edit ? (
            <div className="wa-add">
              <Button onClick={() => setAdding("mac")}>
                <Icon name="screen" size={17} /> Mac ekle
              </Button>
              <Button onClick={() => setAdding("phone")}>
                <Icon name="mobile" size={17} /> Telefon ekle
              </Button>
            </div>
          ) : null}
        </header>
        {data.devices.length ? (
          <ul className="wa-devices">
            {data.devices.map((d) => (
              <li key={d.id}>
                <Icon name={d.kind === "phone" ? "mobile" : "screen"} size={22} />
                <div>
                  <strong>{d.name}</strong>
                  <p>
                    {d.online
                      ? "Bağlı, mesajları alıyor"
                      : d.lastSeenAt
                        ? `Son bağlantı ${waited(d.lastSeenAt)} önce`
                        : "Program henüz bağlanmadı"}
                  </p>
                </div>
                {edit ? (
                  <div className="fq-actions">
                    <button type="button" className="is-del" onClick={() => setRemoving(d)}>
                      <Icon name="trash" size={17} /> Kaldır
                      <span className="sr-only">: {d.name}</span>
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="wa-hint">
            WhatsApp’ın açık olduğu Mac’i ya da Android telefonu ekleyin. Program yalnız okur,
            gruplara hiçbir şey yazmaz. Özel yazışmalar panele gelmez. Elinizde ikisi de varsa Mac
            daha sağlamdır.
          </p>
        )}
        {edit && !data.devices.length && (data.groups.length || data.messages) ? (
          <div className="wa-clear">
            <p>
              <strong>Önceki bağlantının kayıtları duruyor.</strong> Cihazı yeniden eklerseniz
              villaya bağlı gruplar kaldığı yerden devam eder.
            </p>
            <div className="fq-actions">
              <button type="button" className="is-del" onClick={() => setClearing(true)}>
                <Icon name="trash" size={17} /> Grupları ve mesajları sil
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="ic" aria-labelledby="wa-grp">
        <header>
          <h2 id="wa-grp">Gruplar</h2>
          {paired ? (
            <p>
              <Icon name="check" size={17} />
              {paired} grup villaya bağlı
            </p>
          ) : null}
        </header>
        <p className="wa-hint">
          Yalnız villaya bağladığınız grubun, bağladıktan sonra yazılan mesajları okunur. Diğer
          grupların burada sadece adı görünür.
        </p>
        {data.groups.length > 8 ? (
          <TextField
            label="Grup ara"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        ) : null}
        {groups.length ? (
          <ul className="wa-groups">
            {groups.map((g) => (
              <GroupRow
                key={g.id}
                group={g}
                edit={edit}
                busy={pair.isPending}
                onPair={(villaId) => pair.mutate({ id: g.id, villaId })}
              />
            ))}
          </ul>
        ) : (
          <p className="wa-hint">
            {data.groups.length
              ? "Bu ada uyan grup yok."
              : "Cihaz bağlanınca gruplarınız burada listelenir. Telefonda grup, içine yeni mesaj gelince görünür."}
          </p>
        )}
      </section>
      {adding ? <DeviceDialog kind={adding} onClose={() => setAdding(null)} /> : null}
      {removing ? (
        <ConfirmDialog
          title="Cihaz kaldırılsın mı?"
          action="Kaldır"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate(removing.id)}
          onClose={() => setRemoving(null)}
        >
          <p>
            <strong>{removing.name}</strong> panele mesaj gönderemez olur. Takviminiz değişmez.
          </p>
          {data.devices.length === 1 ? (
            <p>
              Villaya bağlı olmayan grupların adları silinir. Bağlı gruplar ve mesajlar kalır,
              isterseniz sonra onları da silebilirsiniz.
            </p>
          ) : null}
        </ConfirmDialog>
      ) : null}
      {clearing ? (
        <ConfirmDialog
          title="Gruplar ve mesajlar silinsin mi?"
          action="Sil"
          danger
          busy={clear.isPending}
          onConfirm={() => clear.mutate(undefined)}
          onClose={() => setClearing(false)}
        >
          <p>
            Bütün gruplar, villa eşleştirmeleri, onay bekleyen ve sonuçlanan mesajlar silinir. Bu
            geri alınamaz.
          </p>
          <p>Takvimde kapattığınız tarihler kapalı kalır.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function GroupRow({
  group: g,
  edit,
  busy,
  onPair,
}: {
  group: Group;
  edit: boolean;
  busy: boolean;
  onPair: (villaId: string | null) => void;
}) {
  const villas = useVillaOptions();
  const covers = useCan()("villas.view");
  const [choosing, setChoosing] = useState(false);
  const option = villas.data?.find((v) => v.id === g.suggestedVillaId);
  const suggested = option ? villaLabel(option) : null;
  const pick = (id: string | null) => (setChoosing(false), onPair(id));
  const sr = <span className="sr-only">: {g.name}</span>;
  return (
    <li className={g.villaId ? "is-paired" : ""}>
      <div>
        <strong>{g.name}</strong>
        <p>{g.villaId ? (g.villaTitle ?? "Villa") : "Bağlı değil, mesajları okunmuyor"}</p>
      </div>
      {edit && choosing ? (
        <VillaSearch
          villas={villas.data ?? []}
          loading={villas.isPending}
          value={g.villaId ?? ""}
          withCovers={covers}
          onSelect={(id) => id && pick(id)}
          label="Hangi villanın grubu?"
          compact
        />
      ) : null}
      {edit ? (
        <div className="fq-actions">
          {choosing ? (
            <button type="button" onClick={() => setChoosing(false)}>
              Vazgeç{sr}
            </button>
          ) : (
            <>
              {suggested && g.suggestedVillaId ? (
                <button
                  type="button"
                  className="is-draft"
                  disabled={busy}
                  onClick={() => pick(g.suggestedVillaId)}
                >
                  <Icon name="check" size={17} /> {suggested} ile bağla{sr}
                </button>
              ) : null}
              <button type="button" className="is-edit" onClick={() => setChoosing(true)}>
                {g.villaId ? "Değiştir" : suggested ? "Başka villa" : "Villa seç"}
                {sr}
              </button>
              {g.villaId ? (
                <button type="button" className="is-del" disabled={busy} onClick={() => pick(null)}>
                  Bağlantıyı kaldır{sr}
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}
