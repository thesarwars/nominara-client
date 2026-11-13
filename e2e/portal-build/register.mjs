// Lets plain `node` run the demo backend's TypeScript: resolves the "@/" alias and extensionless relative imports the way tsconfig/Next do.
// Test tooling only (e2e/portal-build); nothing in the app imports it.
import { register } from "node:module";
register("./alias-hooks.mjs", import.meta.url);
