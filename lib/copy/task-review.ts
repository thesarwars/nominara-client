/**
 * The words for completing a seeding task with a post URL and having it verified (STORY-055, owner decision 30).
 * Plain language only: a reason is stated, never a code, and nothing here claims the post caused a change in visibility.
 */
import type { TaskReview } from "@/lib/api/pending";

export const REVIEW_COPY = {
  pending: "Verifying your post…",
  pendingNote: "We are checking that the page loads and mentions your brand. The task stays open until it passes.",
  submitted: "Post submitted",
  submittedBody: "We are verifying your post. The task is marked done once it passes.",
  failedHeading: "We couldn't verify your post",
  submitAnother: "Submit another URL",
  submit: "Submit for verification",
  submitting: "Submitting…",
  cancel: "Cancel",
  fieldLabel: "Link to your post",
  fieldHint: "The full address of the page you published, starting with https://. Checking it is free.",
  verifiedNote: "Your post was verified.",
} as const;

/** One line per failure reason in the contract (task.review.reason). */
export const REVIEW_FAILURE_COPY: Record<NonNullable<TaskReview["reason"]>, string> = {
  no_mention: "The page loaded, but it doesn't mention your brand.",
  unreachable: "We couldn't check this site automatically. Some sites block automated checks; the task stays open.",
  not_a_page: "That link isn't a web page we can read, for example a file or an image.",
  unsafe_target: "That address isn't a public web page, so we can't check it.",
  wrong_domain: "That link isn't on the site this task is about.",
  no_brand_names: "This project has no brand name on file to look for, so the page couldn't be checked.",
  url_echoes_brand: "This link looks like a search or listing page that repeats your brand name from the address. Submit the page where the mention actually appears.",
};

/** Fallback when the API names a reason this client does not know yet: stated honestly, not guessed. */
export const REVIEW_FAILURE_UNKNOWN = "The check did not pass.";

export const URL_ERROR_COPY = {
  empty: "Paste the link to your post.",
  invalid: "That doesn't look like a web address. Paste the full link, starting with https://.",
  scheme: "Only web addresses are accepted. Paste a link starting with https://.",
  credentials: "Remove any user name or password from the link, then submit it again.",
  tooLong: "That link is too long. Paste the address of the page itself.",
} as const;

export const COMPLETE_ERROR_COPY = {
  unsafeTarget: "That address isn't a public web page, so we can't check it. Use the public https:// link to your post.",
  pending: "Your earlier link is still being checked. The check is queued again; if the site blocks automated checks it can come back as one we couldn't check automatically, and the task stays open.",
  noSourceDomain: "This task has no source site to check a post against yet, so a link can't be verified. Nothing was changed.",
  validation: "That link wasn't accepted. Paste the full web address of your post, starting with https://, with no user name or password.",
} as const;
