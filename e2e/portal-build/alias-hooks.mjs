import { existsSync, statSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolvePath(dirname(fileURLToPath(import.meta.url)), "../..");
const EXT = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const file = (base) => (existsSync(base) && statSync(base).isFile() ? base : EXT.map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile()));

export async function resolve(specifier, context, next) {
  let base = null;
  if (specifier.startsWith("@/")) base = resolvePath(root, specifier.slice(2));
  else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) base = resolvePath(dirname(fileURLToPath(context.parentURL)), specifier);
  const hit = base && file(base);
  return next(hit ? pathToFileURL(hit).href : specifier, context);
}
