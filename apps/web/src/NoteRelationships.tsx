import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import type {
  NoteRelationship,
  NoteRelationshipPassage,
  RejectedNoteRelationshipPage,
} from "@monolith/contracts";
import {
  ApiError,
  readRejectedRelationships,
  readRelationships,
  reviewRelationship,
} from "./api";

type Decision = "confirm" | "reject" | "undo";
type Review = Parameters<typeof reviewRelationship>[2];
type ReviewAttempt = {
  id: string;
  input: Review;
  origin: "active" | "rejected";
};
const typeLabel: Record<NoteRelationship["type"], string> = {
  shared_project: "Shared project",
  shared_entity: "Shared entity",
  temporal_follow_up: "Possible follow-up",
  dependency: "Dependency",
  delegation: "Delegation",
  independent_verification: "Independent verification",
  complementary_responsibilities: "Complementary responsibilities",
  supporting_evidence: "Supporting evidence",
  contradiction: "Contradiction",
  supersession: "Supersession",
  conceptual_similarity: "Conceptual similarity",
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

function RejectedRelationships({
  captureId,
  noteVersion,
  scope,
  reviewBusy,
  summaryRef,
  renderList,
}: {
  captureId: string;
  noteVersion: number;
  scope: string;
  reviewBusy: boolean;
  summaryRef: Ref<HTMLElement>;
  renderList: (
    relationships: NoteRelationship[],
    label: string,
    loading: boolean,
  ) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<
    (RejectedNoteRelationshipPage & { scope: string }) | null
  >(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const listDisclosure = useRef<HTMLDetailsElement>(null);
  const nextFocus = useRef<string | null>(null);
  const latestScope = useRef(scope);
  latestScope.current = scope;

  const load = useCallback(
    async (cursor?: string, control?: HTMLButtonElement) => {
      nextFocus.current = null;
      const sequence = ++request.current;
      const current = () =>
        sequence === request.current && scope === latestScope.current;
      setLoading(true);
      setError("");
      try {
        const result = await readRejectedRelationships(captureId, cursor);
        if (!current()) return;
        if (result.noteVersion !== noteVersion) {
          setPage(null);
          setError(
            "Reopen the latest saved revision to inspect its rejected relationships.",
          );
          return;
        }
        if (control && document.activeElement === control)
          nextFocus.current = result.relationships[0]?.id ?? null;
        setPage((previous) => {
          const relationships =
            cursor && previous?.scope === scope
              ? [
                  ...new Map(
                    [...previous.relationships, ...result.relationships].map(
                      (item) => [item.id, item],
                    ),
                  ).values(),
                ]
              : result.relationships;
          return { ...result, scope, relationships };
        });
      } catch {
        if (current()) setError("Rejected relationships could not be loaded.");
      } finally {
        if (current()) setLoading(false);
      }
    },
    [captureId, noteVersion, scope],
  );

  useEffect(() => {
    if (!open) return;
    void load();
    return () => {
      ++request.current;
    };
  }, [load, open]);

  const visible = page?.scope === scope ? page : null;
  const nextCursor = visible?.nextCursor;
  useEffect(() => {
    if (!visible || !nextFocus.current) return;
    const item = [
      ...(listDisclosure.current?.querySelectorAll<HTMLElement>(
        "[data-relationship-row]",
      ) ?? []),
    ].find((element) => element.dataset.relationshipRow === nextFocus.current);
    item?.focus();
    nextFocus.current = null;
  }, [visible]);

  return (
    <details
      ref={listDisclosure}
      onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) {
          ++request.current;
          setPage(null);
          setError("");
          setLoading(false);
        }
      }}
    >
      <summary ref={summaryRef}>Rejected relationships</summary>
      {open && (
        <>
          <p className="small-note" aria-live="polite">
            {loading ? "Loading rejected relationships…" : ""}
          </p>
          {error && (
            <p className="small-note" role="alert">
              {error}
            </p>
          )}
          {visible?.relationships.length === 0 && (
            <p className="small-note">
              No rejected relationships for this revision.
            </p>
          )}
          {visible &&
            visible.relationships.length > 0 &&
            renderList(
              visible.relationships,
              "Rejected relationships",
              loading,
            )}
          {nextCursor && (
            <button
              type="button"
              className="text-button"
              aria-disabled={loading || reviewBusy}
              onClick={(event) => {
                if (!loading && !reviewBusy)
                  void load(nextCursor, event.currentTarget);
              }}
            >
              Load more rejected relationships
            </button>
          )}
          {error && !visible && (
            <button
              type="button"
              className="text-button"
              disabled={loading || reviewBusy}
              onClick={() => void load()}
            >
              Retry rejected relationships
            </button>
          )}
        </>
      )}
    </details>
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
    scope: string;
    relationships: NoteRelationship[];
  } | null>(null);
  const [loadStatus, setLoadStatus] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<ReviewAttempt | null>(null);
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  const mounted = useRef(false);
  const currentRevision = useRef(revision);
  const reviewing = useRef(false);
  const activeSummary = useRef<HTMLElement>(null);
  const rejectedSummary = useRef<HTMLElement>(null);
  const scope = `${captureId}:${noteVersion}:${revision}:${reload}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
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
      sequence === generation.current && currentScope.current === scope;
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
        setProjection({ scope, relationships: result.relationships });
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
  }, [captureId, noteVersion, open, scope]);

  async function saveReview(review: ReviewAttempt, control: HTMLButtonElement) {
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
        setNotice(
          review.input.decision === "undo"
            ? reviewNotice.suggested
            : reviewNotice[saved.status],
        );
        if (document.activeElement === control)
          (review.origin === "rejected"
            ? rejectedSummary
            : activeSummary
          ).current?.focus();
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
    projection?.scope === scope ? projection.relationships : null;
  const canReview = !busy && !hasUnsavedText && !attempt;
  function reviewButton(
    relationship: NoteRelationship,
    decision: Decision,
    label: string,
    loading: boolean,
  ) {
    const allowed = canReview && !loading;
    return (
      <button
        type="button"
        className="text-button"
        aria-disabled={!allowed}
        onClick={(event) => {
          if (!allowed) return;
          void saveReview(
            {
              id: relationship.id,
              origin:
                relationship.status === "rejected" ? "rejected" : "active",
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

  function list(items: NoteRelationship[], label: string, loading: boolean) {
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
            <li
              key={relationship.id}
              data-relationship-row={relationship.id}
              tabIndex={-1}
            >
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
                {relationship.status === "suggested" &&
                  reviewButton(
                    relationship,
                    "confirm",
                    "Confirm relationship",
                    loading,
                  )}
                {relationship.status !== "rejected" &&
                  reviewButton(
                    relationship,
                    "reject",
                    "Reject relationship",
                    loading,
                  )}
                {relationship.canUndo &&
                  reviewButton(
                    relationship,
                    "undo",
                    "Undo relationship review",
                    loading,
                  )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section className="note-relationships" aria-label="Related notes">
      <p className="small-note" aria-live="polite">
        {notice}
      </p>
      {reviewError && (
        <p className="small-note" role="alert">
          {reviewError}
        </p>
      )}
      {attempt && reviewError && (
        <button
          type="button"
          className="text-button"
          aria-disabled={busy || hasUnsavedText}
          onClick={(event) => void saveReview(attempt, event.currentTarget)}
        >
          Retry review
        </button>
      )}
      <details
        onToggle={(event) => {
          if (event.target !== event.currentTarget) return;
          setOpen(event.currentTarget.open);
          if (!event.currentTarget.open) {
            ++generation.current;
            setProjection(null);
            setLoadStatus("");
            setLoadError("");
          }
        }}
      >
        <summary ref={activeSummary}>Related notes</summary>
        {open && (
          <>
            <p className="small-note" aria-live="polite">
              {!relationships ? loadStatus : ""}
            </p>
            {loadError && (
              <p className="small-note" role="alert">
                {loadError}
              </p>
            )}
            {relationships?.length === 0 && (
              <p className="small-note">
                No active relationships for this revision.
              </p>
            )}
            {relationships &&
              relationships.length > 0 &&
              list(relationships, "Active relationships", !!loadStatus)}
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
      <RejectedRelationships
        captureId={captureId}
        noteVersion={noteVersion}
        scope={scope}
        reviewBusy={busy}
        summaryRef={rejectedSummary}
        renderList={list}
      />
    </section>
  );
}
