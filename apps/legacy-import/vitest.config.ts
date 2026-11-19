import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "legacy-import", environment: "node", include: ["test/**/*.test.ts"] },
});
