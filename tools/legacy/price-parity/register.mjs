import { register } from "node:module";

register("./hooks.mjs", import.meta.url, { data: { root: process.env.LEGACY_ROOT } });
