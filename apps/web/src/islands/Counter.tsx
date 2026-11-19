import { useState } from "react";

/**
 * İskelet doğrulaması için örnek React adası: sunucuda render edilir,
 * istemcide yalnız `client:*` yönergesiyle canlanır. Faz 8'de gerçek
 * adalarla (takvim, arama) değiştirilecek.
 */
export function Counter({ initial = 0 }: { initial?: number }) {
  const [count, setCount] = useState(initial);
  return (
    <button type="button" onClick={() => setCount((n) => n + 1)}>
      Sayaç: {count}
    </button>
  );
}
