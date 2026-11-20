import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "api",
    environment: "node",
    include: ["test/**/*.test.ts"],
    // scrypt (~100 ms) ve gerçek PostgreSQL/Redis kullanan akış testleri.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
