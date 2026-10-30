/** Fields the API lets an operator confirm (contracts/projects/confirm-discovery-request.schema.ts); any other key is a 400.
 * Hand-copied: the generated @nominara/client carries types only (no runtime list), so when that schema's CONFIRMABLE_FIELDS changes, change this list in the same story. */
export const CONFIRMABLE_FIELDS: readonly string[] = ["brand_name", "description", "category", "locale", "aliases", "negative_aliases", "verticals"];
