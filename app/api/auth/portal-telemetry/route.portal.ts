/**
 * The portal build's telemetry beat (decision 71(c)): `{ tab }` to POST /v1/portal/telemetry, carrying the portal cookie. It is the one
 * request a portal visitor sends that is not a read, and it is not a client method: the API records it outside the read-only portal
 * transaction, and the view, the scope and the duration all come from the cookie and the server's clock, never from this body.
 * In the app build the auth proxy (`app/api/auth/[...path]`) serves the same path.
 */
import { relayPortalPost } from "@/lib/api/portal-relay";

export const POST = (req: Request) => relayPortalPost(req, () => "/v1/portal/telemetry");
