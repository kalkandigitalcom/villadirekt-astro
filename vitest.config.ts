import { defineConfig } from "vitest/config";

/**
 * Kök Vitest yapılandırması: her workspace paketi kendi `vitest.config.ts`
 * dosyasıyla bir "project" olarak çalışır. `pnpm test` hepsini tek seferde koşar.
 *
 * Zaman dilimi bilinçli olarak UTC'dir. Domain kodu tarihleri "YYYY-MM-DD"
 * takvim günü olarak ele alır ve makinenin yerel saat dilimine bağımlı
 * OLMAMALIDIR. Bu ayar o bağımsızlığı testlerde zorlar.
 */
export default defineConfig({
  test: {
    projects: ["packages/*/vitest.config.ts", "apps/*/vitest.config.ts"],
    env: { TZ: "UTC" },
  },
});
