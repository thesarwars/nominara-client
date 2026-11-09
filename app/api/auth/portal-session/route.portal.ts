/**
 * The portal build's cookie-mint handler: mints the scoped portal cookie (and, for the emailed-code step, verifies the code) (integrations-and-sharing §3).
 * In the app build the auth proxy (`app/api/auth/[...path]`) serves the same path.
 */
import { isCodeStep, relayPortalPost } from "@/lib/api/portal-relay";

export const POST = (req: Request) => relayPortalPost(req, (body) => (isCodeStep(body) ? "/v1/portal/session/verify" : "/v1/portal/session"));
