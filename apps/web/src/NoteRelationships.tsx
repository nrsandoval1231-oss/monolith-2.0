import { useEffect, useRef, useState, type MouseEvent } from "react";
import type {
  NoteRelationship,
  NoteRelationshipPassage,
} from "@monolith/contracts";
import { ApiError, readRelationships, reviewRelationship } from "./api";

type Decision = "confirm" | "reject" | "undo";
type Review = Parameters<typeof reviewRelationship>[2];
const typeLabel: Record<NoteRelationship["type"], string> = {
  shared_project: "Shared project",
  shared_entity: "Shared entity",
  temporal_follow_up: "Possible follow-up",
};
const statusLabel: Record<NoteRelationship["status"], string> = {
  suggested: "Suggested",
  accepted: "Confirmed",
  rejected: "Rejected",
};
const reviewNotice: Record<NoteRelationship["status"], string> = {
  suggested: "Relationship review undone.",
  accepted: "Relationship confirmed.",
  rejected: "Relationship rejected.",
};
const passageDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function relationshipPassagePath(passage: NoteRelationshipPassage) {
  return `#capture/${encodeURIComponent(passage.captureId)}/${passage.noteVersion}/${passage.spanStart}/${passage.spanEnd}`;
}

function Passage({
  passage,
  label,
  onOpen,
}: {
  passage: NoteRelationshipPassage;
  label: string;
  onOpen: (passage: NoteRelationshipPassage) => void;
}) {
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    onOpen(passage);
  }

  return (
    <figure>
      <figcaption>
        {label} ·{" "}
        <time dateTime={passage.capturedAt}>
          {passageDate.format(new Date(passage.capturedAt))}
        </time>
      </figcaption>
      <blockquote>{passage.quote}</blockquote>
      <a
        className="text-button"
        href={relationshipPassagePath(passage)}
        onClick={open}
      >
        Open {label.toLowerCase()} passage
      </a>
    </figure>
  );
}

export function NoteRelationships({
  captureId,
  noteVersion,
  revision,
  hasUnsavedText,
  onOpen,
  onChanged,
}: {
  captureId: string;
  noteVersion: number;
  revision: number;
  hasUnsavedText: boolean;
  onOpen: (passage: NoteRelationshipPassage) => void;
  onChanged: (captureId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [projection, setProjection] = useState<{
    revision: number;
    relationships: NoteRelationship[];
  } | null>(null);
  const [loadStatus, setLoadStatus] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<{ id: string; input: Review } | null>(
    null,
  );
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  const mounted = useRef(false);
  const currentRevision = useRef(revision);
  const reviewing = useRef(false);
  const panel = useRef<HTMLElement>(null);
  currentRevision.current = revision;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const sequence = ++generation.current;
    const current = () =>
      sequence === generation.current && currentRevision.current === revision;
    setLoadError("");
    setLoadStatus("Loading related notes…");
    void readRelationships(captureId)
      .then((result) => {
        if (!current()) return;
        if (result.noteVersion !== noteVersion) {
          setProjection(null);
          setLoadError(
            "Reopen the latest saved revision to inspect its relationships.",
          );
          return;
        }
        setProjection({ revision, relationships: result.relationships });
      })
      .catch(() => {
        if (!current()) return;
        setProjection(null);
        setLoadError("Related notes could not be loaded.");
      })
      .finally(() => {
        if (current()) setLoadStatus("");
      });
    return () => {
      ++generation.current;
    };
  }, [captureId, noteVersion, open, reload, revision]);

  async function saveReview(
    review: { id: string; input: Review },
    control: HTMLButtonElement,
  ) {
    if (reviewing.current || hasUnsavedText) return;
    const atRevision = revision;
    const current = () =>
      mounted.current && currentRevision.current === atRevision;
    reviewing.current = true;
    setBusy(true);
    setAttempt(review);
    setReviewError("");
    setNotice("");
    try {
      const { review: saved } = await reviewRelationship(
        captureId,
        review.id,
        review.input,
      );
      onChanged(captureId);
      if (!mounted.current) return;
      setAttempt(null);
      if (current()) {
        setNotice(reviewNotice[saved.status]);
        if (document.activeElement === control)
          panel.current?.querySelector("summary")?.focus();
      }
      setReload((value) => value + 1);
    } catch (error) {
      if (!mounted.current) return;
      if (!current()) {
        setAttempt(null);
      } else if (
        error instanceof ApiError &&
        [400, 401, 403, 404, 409, 410].includes(error.status)
      ) {
        setAttempt(null);
        setProjection(null);
        setReviewError(
          "This relationship changed. Check the updated evidence before reviewing again.",
        );
        setReload((value) => value + 1);
      } else {
        setReviewError(
          "Could not confirm the review. Retry to check whether it was saved.",
        );
      }
    } finally {
      reviewing.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const relationships =
    projection?.revision === revision ? projection.relationships : null;
  const canReview = !busy && !hasUnsavedText && !attempt && !loadStatus;
  function reviewButton(
    relationship: NoteRelationship,
    decision: Decision,
    label: string,
  ) {
    return (
      <button
        type="button"
        className="text-button"
        aria-disabled={!canReview}
        onClick={(event) => {
          if (!canReview) return;
          void saveReview(
            {
              id: relationship.id,
              input: {
                decision,
                noteVersion,
                version: relationship.version,
                basis: relationship.basis,
                operationId: crypto.randomUUID(),
              },
            },
            event.currentTarget,
          );
        }}
      >
        {label}
      </button>
    );
  }

  function list(items: NoteRelationship[], label: string) {
    return (
      <ul className="note-relationship-list" aria-label={label}>
        {items.map((relationship) => {
          const own =
            relationship.from.captureId === captureId
              ? relationship.from
              : relationship.to;
          const other =
            relationship.from.captureId === captureId
              ? relationship.to
              : relationship.from;
          return (
            <li key={relationship.id}>
              <h4>
                {typeLabel[relationship.type]} ·{" "}
                <time dateTime={other.capturedAt}>
                  {passageDate.format(new Date(other.capturedAt))}
                </time>
              </h4>
              <p>{relationship.rationale}</p>
              <p className="small-note">
                {statusLabel[relationship.status]} · Evidence confidence{" "}
                {Math.round(relationship.confidence * 100)}%
              </p>
              <details>
                <summary>Inspect both passages</summary>
                <Passage label="This note" passage={own} onOpen={onOpen} />
                <Passage label="Related note" passage={other} onOpen={onOpen} />
              </details>
              <div className="note-relationship-actions">
                {relationship.status !== "accepted" &&
                  reviewButton(relationship, "confirm", "Confirm relationship")}
                {relationship.status !== "rejected" &&
                  reviewButton(relationship, "reject", "Reject relationship")}
                {relationship.canUndo &&
                  reviewButton(
                    relationship,
                    "undo",
                    "Undo relationship review",
                  )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  const acceptedOrSuggested =
    relationships?.filter((item) => item.status !== "rejected") ?? [];
  const rejected =
    relationships?.filter((item) => item.status === "rejected") ?? [];
  return (
    <section
      className="note-relationships"
      aria-label="Related notes"
      ref={panel}
    >
      <details
        onToggle={(event) => {
          if (event.target === event.currentTarget)
            setOpen(event.currentTarget.open);
        }}
      >
        <summary>Related notes</summary>
        {open && (
          <>
            <p className="small-note" aria-live="polite">
              {notice || (!relationships && loadStatus) || ""}
            </p>
            {(loadError || reviewError) && (
              <p className="small-note" role="alert">
                {loadError || reviewError}
              </p>
            )}
            {attempt && reviewError && (
              <button
                type="button"
                className="text-button"
                aria-disabled={busy || hasUnsavedText}
                onClick={(event) =>
                  void saveReview(attempt, event.currentTarget)
                }
              >
                Retry review
              </button>
            )}
            {relationships && acceptedOrSuggested.length === 0 && (
              <p className="small-note">
                No active relationships for this revision.
              </p>
            )}
            {acceptedOrSuggested.length > 0 &&
              list(acceptedOrSuggested, "Active relationships")}
            {rejected.length > 0 && (
              <details>
                <summary>Rejected relationships ({rejected.length})</summary>
                {list(rejected, "Rejected relationships")}
              </details>
            )}
            <button
              type="button"
              className="text-button"
              disabled={busy || !!loadStatus}
              onClick={() => setReload((value) => value + 1)}
            >
              Refresh related notes
            </button>
          </>
        )}
      </details>
    </section>
  );
}
