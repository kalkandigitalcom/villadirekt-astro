import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "../../components/icon.tsx";
import { useToast } from "../../components/toast.tsx";
import { Modal, TextField } from "../../components/ui.tsx";
import { get, post, qs } from "../../lib/api.ts";
import { useAction } from "../../lib/mutation.ts";
import { Nights, type VillaRow } from "./villa-list.tsx";

type Mode = "swap" | "insert";
const nameOf = (v: VillaRow) => v.realTitle ?? v.title ?? "Adsız villa";

/**
 * Villanın sırası: numara yazılır, o sırada şu an duran villa doluluğuyla görünür; ya ikisi yer değiştirir ya da villa
 * araya girer. Yapılan iş bildirimdeki "Geri al" ile döner.
 */
export function PositionDialog({
  villa,
  from,
  positions,
  onClose,
}: {
  villa: VillaRow;
  from: string | undefined;
  positions: number;
  onClose: () => void;
}) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [target, setTarget] = useState(0);
  const now = villa.position ?? 0;
  const n = Number(text);
  const valid = /^\d+$/.test(text) && n >= 1 && n <= positions;
  // Yazarken her rakamda değil, durunca sorulur.
  useEffect(() => {
    const t = setTimeout(() => setTarget(valid && n !== now ? n : 0), 250);
    return () => clearTimeout(t);
  }, [valid, n, now]);
  const at = useQuery({
    queryKey: ["villas", "at", target],
    enabled: target > 0,
    queryFn: () =>
      get<{ items: VillaRow[] }>(
        `/villas${qs({ status: "all", sort: "manual", limit: 1, offset: target - 1 })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const other = at.data?.items[0];
  const ready = valid && n !== now && n === target && !at.isPlaceholderData && !!other;

  const undo = useAction(
    (v: { position: number; mode: Mode }) => post(`/villas/${villa.id}/position`, v),
    { success: "Geri alındı.", invalidate: [["villas"]] },
  );
  const move = useAction(
    (mode: Mode) =>
      post<{ from: number; to: number }>(`/villas/${villa.id}/position`, { position: n, mode }),
    {
      invalidate: [["villas"]],
      onSuccess: (r, mode) => {
        toast("success", `${nameOf(villa)} artık ${r.to}. sırada.`, {
          label: "Geri al",
          onClick: () => undo.mutate({ position: r.from, mode }),
        });
        onClose();
      },
    },
  );
  const error =
    text && !valid
      ? `1 ile ${positions} arasında bir sayı yazın.`
      : text && n === now
        ? "Villa zaten bu sırada."
        : move.fieldErrors["position"];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready && !move.isPending) move.mutate("swap");
  };
  return (
    <Modal open title="Sırayı değiştir" onClose={onClose}>
      <form className="vp" onSubmit={submit}>
        <VillaLine v={villa} from={from} />
        <TextField
          label="Kaçıncı sıraya geçsin?"
          inputMode="numeric"
          autoComplete="off"
          data-autofocus
          value={text}
          error={error}
          hint={`1 en üst sıra, ${positions} en son.`}
          onChange={(e) => setText(e.target.value.trim())}
        />
        {ready ? (
          <>
            <div>
              <p className="vp-label">Şu an {n}. sırada olan</p>
              <VillaLine v={other} from={from} />
            </div>
            <div className="vp-choices">
              <button type="submit" className="vp-choice is-main" disabled={move.isPending}>
                <Icon name="swap" size={20} />
                <span>
                  <b>Yer değiştir</b>
                  {nameOf(other)} {now}. sıraya gider. Diğer villalar yerinde kalır.
                </span>
              </button>
              <button
                type="button"
                className="vp-choice"
                disabled={move.isPending}
                onClick={() => move.mutate("insert")}
              >
                <Icon name="plus" size={20} />
                <span>
                  <b>Araya koy</b>
                  {nameOf(villa)} {n}. sıraya girer, aradaki villalar birer sıra kayar.
                </span>
              </button>
            </div>
          </>
        ) : target > 0 && at.isError ? (
          <p className="muted">O sıradaki villa getirilemedi. Yeniden deneyin.</p>
        ) : null}
      </form>
    </Modal>
  );
}

function VillaLine({ v, from }: { v: VillaRow; from: string | undefined }) {
  return (
    <div className="vp-villa">
      <span className="vp-num">{v.position}</span>
      {v.coverUrl ? <img src={v.coverUrl} alt="" /> : null}
      <span className="vp-name">
        <b>{nameOf(v)}</b>
        <span>
          {v.regionName ?? "Bölge seçilmemiş"}
          {v.isActive ? "" : ", taslak"}
        </span>
      </span>
      {v.nights && from ? <Nights nights={v.nights} from={from} /> : null}
    </div>
  );
}
