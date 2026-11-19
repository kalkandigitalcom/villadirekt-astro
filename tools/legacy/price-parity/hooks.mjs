// Eski projenin "@/..." yollarını ve uzantısız göreli importlarını çözer.
// Yalnız price-parity çalıştırıcısı içindir; eski projeye hiçbir şey yazmaz.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

let root = "";
export function initialize(data) {
  root = data.root;
}

function withTsExtension(absolute) {
  for (const candidate of [`${absolute}.ts`, `${absolute}.tsx`, path.join(absolute, "index.ts")]) {
    if (existsSync(candidate)) return pathToFileURL(candidate).href;
  }
  return null;
}

export async function resolve(specifier, context, next) {
  if (specifier === "server-only")
    return { url: "data:text/javascript,export {}", shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const url = withTsExtension(path.join(root, specifier.slice(2)));
    if (url) return { url, shortCircuit: true };
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !path.extname(specifier) &&
    context.parentURL
  ) {
    const url = withTsExtension(
      path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier),
    );
    if (url) return { url, shortCircuit: true };
  }
  return next(specifier, context);
}
