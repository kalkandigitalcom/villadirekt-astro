import { lazy, Suspense, type ComponentProps } from "react";

const Editor = lazy(() => import("./rich-editor.tsx").then((m) => ({ default: m.RichEditor })));

/** Editör kodu (Tiptap) yalnız açıklama alanı görününce yüklenir; ana paket küçük kalır. */
export function RichEditor(props: ComponentProps<typeof Editor>) {
  return (
    <Suspense
      fallback={
        <div className="field">
          <span className="field-label">{props.label}</span>
          <div className="re re-loading" aria-busy="true" />
        </div>
      }
    >
      <Editor {...props} />
    </Suspense>
  );
}
