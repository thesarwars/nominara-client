"use client";

import { useState } from "react";
import type { TaskReview } from "@/lib/api/pending";
import { checkPostUrl, failureCopy } from "@/lib/api/task-review";
import { REVIEW_COPY } from "@/lib/copy/task-review";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

/** Where an in_review task stands, in a line: used on the row and as the head of the drawer's panel. Pending and failed are told apart by icon and words, never colour. */
export function ReviewLine({ review }: { review: TaskReview }) {
  return review.state === "pending" ? (
    <span className="inline-flex items-center gap-1 text-fg-2">
      <Icon name="clock" size={12} /> {REVIEW_COPY.pending}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-fg-2">
      <Icon name="alert" size={12} /> {REVIEW_COPY.failedHeading}: {failureCopy(review.reason)}
    </span>
  );
}

/** The drawer's account of the review: the submitted address, what is happening or why it failed, and the way to try again. */
export function ReviewPanel({ review, onSubmitAnother }: { review: TaskReview; onSubmitAnother: () => void }) {
  const pending = review.state === "pending";
  return (
    <section className="space-y-1.5 rounded-md border border-line px-3 py-2" aria-label="Verification">
      <p className="font-medium text-fg">{pending ? REVIEW_COPY.pending : REVIEW_COPY.failedHeading}</p>
      <p className="text-fg-2">{pending ? REVIEW_COPY.pendingNote : failureCopy(review.reason)}</p>
      <p className="text-xs/inherit break-all text-muted">{review.url}</p>
      {!pending && (
        <Button size="sm" onClick={onSubmitAnother}>
          {REVIEW_COPY.submitAnother}
        </Button>
      )}
    </section>
  );
}

/** Asks for the address of the published post. Checked here for the obvious slips; the API decides what is safe. */
export function PostUrlForm({ busy, error, onSubmit, onCancel }: { busy: boolean; error: string | null; onSubmit: (url: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const shown = local ?? error;
  return (
    <form
      className="space-y-2"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const r = checkPostUrl(value);
        if (!r.ok) return setLocal(r.message);
        setLocal(null);
        onSubmit(r.url);
      }}
    >
      <label htmlFor="post-url" className="block text-fg-2">
        {REVIEW_COPY.fieldLabel}
      </label>
      <input
        id="post-url"
        type="url"
        inputMode="url"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setLocal(null);
        }}
        placeholder="https://"
        aria-describedby="post-url-hint"
        aria-invalid={shown ? true : undefined}
        className="h-9 w-full rounded-md border border-line bg-surface px-2.5 text-fg focus:border-primary focus:outline-none"
      />
      <p id="post-url-hint" className="text-xs/inherit text-muted">
        {REVIEW_COPY.fieldHint}
      </p>
      {shown && (
        <p role="alert" className="flex items-start gap-1 text-critical">
          <Icon name="alert" size={13} className="mt-0.5 shrink-0" /> <span>{shown}</span>
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" type="submit" variant="primary" disabled={busy}>
          {busy ? REVIEW_COPY.submitting : REVIEW_COPY.submit}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {REVIEW_COPY.cancel}
        </Button>
      </div>
    </form>
  );
}
