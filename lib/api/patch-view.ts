import type { AuxPatch } from "./contract";
import type { Patch } from "./pending";

/**
 * The served patch (STORY-053: `patch` on an AUX finding, GET /v1/patches/{id}) as the copy block shows it.
 * The block is shared with the task and tool surfaces, whose patch is the older `Patch` shape; this is
 * the one place the served members are renamed for it (`content_after` is the content, `target_url` the target).
 */
export function patchView(p: AuxPatch): Patch {
  return {
    patch_id: p.patch_id,
    kind: p.kind,
    target: p.target_url,
    content: p.content_after,
    content_before_hash: p.content_before_hash,
    page_matches: p.page_matches,
    requires_human_review: p.requires_human_review,
    review_reason: p.review_reason,
    explanation: p.explanation ?? "",
  };
}
