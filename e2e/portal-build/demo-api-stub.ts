import { createServer } from "node:http";
import { demoFetch } from "../../lib/demo/backend";

/**
 * A localhost HTTP face on the demo backend, so the SHIPPED `.next-portal` build (which compiles in api mode: a production build never
 * falls back to demo data) can be exercised in a browser. The portal server relays its reads here exactly as it would to nominara-api,
 * and the spec seeds the share link through the same HTTP face. Test-only: started by playwright.portal.config.ts, never by the app.
 * Run through `node --import ./e2e/portal-build/register.mjs` (alias + extensionless imports).
 */
const port = Number(process.env.PORTAL_E2E_STUB_PORT);
createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const out = await demoFetch(new Request(`http://demo.nominara.internal${req.url}`, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined }));
  const outHeaders: Record<string, string | string[]> = {};
  out.headers.forEach((v, k) => {
    if (k !== "set-cookie") outHeaders[k] = v;
  });
  const cookies = out.headers.getSetCookie();
  if (cookies.length) outHeaders["set-cookie"] = cookies;
  res.writeHead(out.status, outHeaders);
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(port, "127.0.0.1", () => console.log(`demo api stub on ${port}`));
