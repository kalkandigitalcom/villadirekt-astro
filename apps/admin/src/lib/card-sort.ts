import { useState, type DragEvent } from "react";

const DRAG_TYPE = "application/x-card";

/** Kart ızgarasında sıralama: fareyle sürükle bırak (`props`) ya da ok düğmeleri (`place`). */
export function useCardSort(ids: string[], onReorder: ((ids: string[]) => void) | undefined) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const enabled = Boolean(onReorder) && ids.length > 1;
  const place = (id: string, to: number) => {
    const next = ids.filter((x) => x !== id);
    next.splice(to, 0, id);
    onReorder?.(next);
  };
  const end = () => {
    setDragId(null);
    setOverId(null);
  };
  return {
    enabled,
    place,
    classOf: (id: string) =>
      dragId === id ? "is-dragging" : dragId && overId === id ? "is-over" : "",
    props: (id: string, index: number) => ({
      draggable: enabled,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation(); // iç içe listelerde yalnız tutulan kart taşınır
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData(DRAG_TYPE, id);
        setDragId(id);
      },
      onDragEnd: end,
      onDragOver: (e: DragEvent) => {
        if (!dragId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (overId !== id) setOverId(id);
      },
      onDrop: (e: DragEvent) => {
        if (!dragId) return;
        e.preventDefault();
        if (dragId !== id) place(dragId, index);
        end();
      },
    }),
  };
}
