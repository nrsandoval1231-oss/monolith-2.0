import { useEffect, useRef, useState, type RefObject } from "react";
import type {
  ContextualSuggestion,
  NoteRelationshipPassage,
  NoteRelationshipReviewInput,
  NoteRevision,
} from "@monolith/contracts";
import { api, ApiError, readContextualRecall, reviewRelationship } from "./api";

const env = (import.meta as ImportMeta & { env?: Record<string, string> }).env;
const configuredPause = Number(env?.VITE_CONTEXTUAL_RECALL_PAUSE_MS);
const pauseMs =
  Number.isInteger(configuredPause) &&
  configuredPause >= 300 &&
  configuredPause <= 10000
    ? configuredPause
    : 1500;
const pendingRetryMs = 400;
const pendingRetries = 10;

export type WritingEdit = {
  sequence: number;
  at: number;
  text: string;
  offset: number;
};

const sourceChangedEvent = "monolith:contextual-source-changed";
export function notifyRecallSourceChanged(
  captureId: string,
  localSave = false,
) {
  window.dispatchEvent(
    new CustomEvent(sourceChangedEvent, { detail: { captureId, localSave } }),
  );
}

type Result = {
  scope: string;
  contextKey: string;
  suggestions: ContextualSuggestion[];
};
type ReviewAttempt = {
  scope: string;
  suggestion: ContextualSuggestion;
  input: NoteRelationshipReviewInput;
};
type Undo = {
  scope: string;
  contextKey: string;
  kind: "dismiss" | "reject";
  suggestion: ContextualSuggestion;
};
type Passage = {
  evidence: NoteRelationshipPassage;
  before: string;
  after: string;
};
type Inspection = {
  scope: string;
  relationshipId: string;
  passages: [Passage, Passage];
};

function orderedPassages(
  suggestion: ContextualSuggestion,
  captureId: string,
): [NoteRelationshipPassage, NoteRelationshipPassage] {
  const { from, to } = suggestion.relationship;
  return from.captureId === captureId ? [from, to] : [to, from];
}

async function readPassage(
  evidence: NoteRelationshipPassage,
  signal: AbortSignal,
): Promise<Passage> {
  const { revision } = await api<{ revision: NoteRevision }>(
    `/api/captures/${encodeURIComponent(evidence.captureId)}/revisions/${evidence.noteVersion}`,
    { signal },
  );
  const points = [...revision.text];
  if (
    revision.version !== evidence.noteVersion ||
    evidence.spanStart < 0 ||
    evidence.spanEnd > points.length ||
    points.slice(evidence.spanStart, evidence.spanEnd).join("") !==
      evidence.quote
  ) {
    throw new Error("Passage changed");
  }
  const excerptSize = 100;
  const start = Math.max(0, evidence.spanStart - excerptSize);
  const end = Math.min(points.length, evidence.spanEnd + excerptSize);
  return {
    evidence,
    before:
      (start > 0 ? "…" : "") + points.slice(start, evidence.spanStart).join(""),
    after:
      points.slice(evidence.spanEnd, end).join("") +
      (end < points.length ? "…" : ""),
  };
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function ContextualRecall({
  enabled,
  captureId,
  noteVersion,
  savedText,
  edit,
  focused,
  editor,
  editSequence,
  onReview,
}: {
  enabled: boolean;
  captureId?: string;
  noteVersion: number;
  savedText?: string;
  edit: WritingEdit | null;
  focused: boolean;
  editor: RefObject<HTMLTextAreaElement | null>;
  editSequence: RefObject<number>;
  onReview: (captureId: string) => void;
}) {
  const scope =
    enabled && captureId && edit && edit.text === savedText
      ? `${captureId}:${noteVersion}:${edit.sequence}`
      : null;
  const latestScope = useRef(scope);
  latestScope.current = scope;
  const activeCapture = useRef(captureId);
  activeCapture.current = captureId;
  const [result, setResult] = useState<Result | null>(null);
  const resultRef = useRef(result);
  resultRef.current = result;
  const [undo, setUndo] = useState<Undo | null>(null);
  const [feedback, setFeedback] = useState<{
    scope: string;
    text: string;
  } | null>(null);
  const [retryReview, setRetryReview] = useState<ReviewAttempt | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const readController = useRef<AbortController | null>(null);
  const inspectionController = useRef<AbortController | null>(null);
  const settled = useRef<string | null>(null);
  const invalidatedEdit = useRef<number | null>(null);
  const dismissed = useRef(new Map<string, Set<string>>());
  const applyingReview = useRef(false);
  const mounted = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    mounted.current = true;
    const cancel = () => {
      readController.current?.abort();
      inspectionController.current?.abort();
      settled.current = latestScope.current;
      invalidatedEdit.current = editSequence.current;
      setResult(null);
      setUndo(null);
      setFeedback(null);
      setRetryReview(null);
      setInspection(null);
      setInspectingId(null);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") cancel();
    };
    const onSourceChange = (event: Event) => {
      const { captureId, localSave } = (event as CustomEvent).detail;
      if (
        applyingReview.current ||
        (localSave && captureId === activeCapture.current)
      )
        return;
      const result = resultRef.current;
      if (
        readController.current ||
        captureId === activeCapture.current ||
        result?.suggestions.some(
          ({ relationship: { from, to } }) =>
            from.captureId === captureId || to.captureId === captureId,
        )
      )
        cancel();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", cancel);
    window.addEventListener(sourceChangedEvent, onSourceChange);
    window.addEventListener("monolith:note-deleted", onSourceChange);
    return () => {
      mounted.current = false;
      readController.current?.abort();
      inspectionController.current?.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", cancel);
      window.removeEventListener(sourceChangedEvent, onSourceChange);
      window.removeEventListener("monolith:note-deleted", onSourceChange);
    };
  }, [editSequence]);

  useEffect(() => {
    if (
      !scope ||
      !captureId ||
      !edit ||
      !focused ||
      invalidatedEdit.current === edit.sequence ||
      settled.current === scope
    )
      return;
    const controller = new AbortController();
    readController.current = controller;
    let timer: number;
    let attempts = 0;
    const current = () =>
      !controller.signal.aborted &&
      scope === latestScope.current &&
      edit.sequence === editSequence.current &&
      document.visibilityState === "visible" &&
      editor.current === document.activeElement;

    async function evaluate(id: string, offset: number, key: string) {
      if (!current()) return;
      try {
        const response = await readContextualRecall(
          id,
          noteVersion,
          offset,
          controller.signal,
        );
        if (!current()) return;
        if (response.noteVersion !== noteVersion) {
          settled.current = key;
          return;
        }
        if (response.state === "pending" && attempts++ < pendingRetries) {
          timer = window.setTimeout(
            () => void evaluate(id, offset, key),
            pendingRetryMs,
          );
          return;
        }
        settled.current = key;
        if (
          response.state === "ready" &&
          response.contextKey &&
          response.suggestions.length
        )
          setResult({
            scope: key,
            contextKey: response.contextKey,
            suggestions: response.suggestions,
          });
      } catch {
        if (current()) settled.current = key;
      } finally {
        if (settled.current === key && readController.current === controller)
          readController.current = null;
      }
    }
    timer = window.setTimeout(
      () => void evaluate(captureId, edit.offset, scope),
      Math.max(0, pauseMs - (performance.now() - edit.at)),
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (readController.current === controller) readController.current = null;
    };
  }, [captureId, edit, editor, editSequence, focused, noteVersion, scope]);

  useEffect(() => {
    setInspectingId(null);
    return () => inspectionController.current?.abort();
  }, [scope]);

  const visible = result?.scope === scope ? result : null;
  const visibleUndo = undo?.scope === scope ? undo : null;
  const visibleFeedback = feedback?.scope === scope ? feedback.text : "";
  const retry = retryReview?.scope === scope ? retryReview : null;
  const hidden = visible
    ? dismissed.current.get(visible.contextKey)
    : undefined;
  const suggestions =
    visible?.suggestions
      .filter(
        (item) =>
          item.relationship.status !== "rejected" &&
          !hidden?.has(item.relationship.id),
      )
      .slice(0, 3) ?? [];

  async function inspect(item: ContextualSuggestion) {
    if (!captureId || !scope || !edit || inspectingId) return;
    const id = item.relationship.id;
    if (inspection?.scope === scope && inspection.relationshipId === id) {
      setInspection(null);
      return;
    }
    const controller = new AbortController();
    inspectionController.current = controller;
    setInspectingId(id);
    setFeedback(null);
    const current = () =>
      mounted.current &&
      latestScope.current === scope &&
      editSequence.current === edit.sequence &&
      !controller.signal.aborted;
    try {
      const [from, to] = orderedPassages(item, captureId);
      const [own, other] = await Promise.all([
        readPassage(from, controller.signal),
        readPassage(to, controller.signal),
      ]);
      // Recheck eligibility after loading text so a withdrawn match cannot be opened.
      const latest = await readContextualRecall(
        captureId,
        noteVersion,
        edit.offset,
        controller.signal,
      );
      if (!current()) return;
      if (
        latest.noteVersion !== noteVersion ||
        !latest.suggestions.some(
          ({ relationship }) =>
            relationship.id === id &&
            relationship.basis === item.relationship.basis,
        )
      ) {
        setResult(null);
        setFeedback({ scope, text: "This suggestion changed." });
      } else {
        setInspection({ scope, relationshipId: id, passages: [own, other] });
      }
    } catch {
      if (current())
        setFeedback({ scope, text: "These passages could not be opened." });
    } finally {
      if (current()) setInspectingId(null);
      if (inspectionController.current === controller)
        inspectionController.current = null;
    }
  }

  function focusHeadingIfRemoving(control: HTMLButtonElement) {
    if (document.activeElement === control)
      heading.current?.focus({ preventScroll: true });
  }

  function dismiss(item: ContextualSuggestion, control: HTMLButtonElement) {
    if (!visible || !scope) return;
    const ids = dismissed.current.get(visible.contextKey) ?? new Set<string>();
    ids.add(item.relationship.id);
    dismissed.current.set(visible.contextKey, ids);
    focusHeadingIfRemoving(control);
    setFeedback({ scope, text: "Suggestion dismissed." });
    setUndo({
      scope,
      contextKey: visible.contextKey,
      kind: "dismiss",
      suggestion: item,
    });
  }

  function makeReview(
    suggestion: ContextualSuggestion,
    decision: NoteRelationshipReviewInput["decision"],
  ): ReviewAttempt {
    return {
      scope: scope!,
      suggestion,
      input: {
        decision,
        noteVersion,
        version: suggestion.relationship.version,
        basis: suggestion.relationship.basis,
        operationId: crypto.randomUUID(),
      },
    };
  }

  async function saveReview(
    attempt: ReviewAttempt,
    control: HTMLButtonElement,
  ) {
    if (!captureId || !edit || busyRef.current || scope !== attempt.scope)
      return;
    const current = () =>
      mounted.current &&
      latestScope.current === attempt.scope &&
      editSequence.current === edit.sequence;
    busyRef.current = true;
    setBusy(true);
    setRetryReview(null);
    setFeedback(null);
    try {
      const { review } = await reviewRelationship(
        captureId,
        attempt.suggestion.relationship.id,
        attempt.input,
      );
      const applies = current();
      applyingReview.current = applies;
      try {
        onReview(captureId);
      } finally {
        applyingReview.current = false;
      }
      if (!applies) return;
      const updated = {
        ...attempt.suggestion,
        relationship: { ...attempt.suggestion.relationship, ...review },
      };
      setResult((previous) =>
        previous?.scope === attempt.scope
          ? {
              ...previous,
              suggestions: previous.suggestions.map((item) =>
                item.relationship.id === review.id ? updated : item,
              ),
            }
          : previous,
      );
      setUndo(
        review.status === "rejected" && visible
          ? {
              scope: attempt.scope,
              contextKey: visible.contextKey,
              kind: "reject",
              suggestion: updated,
            }
          : null,
      );
      focusHeadingIfRemoving(control);
      setFeedback({
        scope: attempt.scope,
        text:
          attempt.input.decision === "undo"
            ? "Review undone."
            : review.status === "accepted"
              ? "Relationship confirmed."
              : "Relationship rejected.",
      });
    } catch (error) {
      if (!current()) return;
      if (
        error instanceof ApiError &&
        [400, 401, 403, 404, 409, 410].includes(error.status)
      ) {
        focusHeadingIfRemoving(control);
        setResult(null);
        setUndo(null);
        setFeedback({ scope: attempt.scope, text: "This suggestion changed." });
      } else {
        setRetryReview(attempt);
        setFeedback({
          scope: attempt.scope,
          text: "Could not confirm the review.",
        });
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (!suggestions.length && !visibleUndo && !visibleFeedback) return null;
  const actionsDisabled = busy || Boolean(inspectingId) || Boolean(retry);

  return (
    <section className="contextual-recall" aria-label="Contextual recall">
      <h3 ref={heading} tabIndex={-1}>
        Contextual recall
      </h3>
      <p className="small-note" aria-live="polite">
        {visibleFeedback}
      </p>
      {retry && (
        <button
          className="text-button"
          type="button"
          disabled={busy}
          onClick={(event) => void saveReview(retry, event.currentTarget)}
        >
          Retry review
        </button>
      )}
      {visibleUndo && (
        <button
          className="text-button"
          type="button"
          disabled={actionsDisabled}
          onClick={(event) => {
            if (visibleUndo.kind === "reject") {
              void saveReview(
                makeReview(visibleUndo.suggestion, "undo"),
                event.currentTarget,
              );
              return;
            }
            dismissed.current
              .get(visibleUndo.contextKey)
              ?.delete(visibleUndo.suggestion.relationship.id);
            focusHeadingIfRemoving(event.currentTarget);
            setUndo(null);
            setFeedback({
              scope: visibleUndo.scope,
              text: "Dismissal undone.",
            });
          }}
        >
          Undo
        </button>
      )}
      {suggestions.length > 0 && (
        <ul aria-label="Suggestions">
          {suggestions.map((item) => {
            const { relationship } = item;
            const [, related] = orderedPassages(item, captureId!);
            const opened =
              inspection?.scope === scope &&
              inspection.relationshipId === relationship.id;
            return (
              <li key={relationship.id}>
                <h4>{item.relatedTitle}</h4>
                <time dateTime={related.capturedAt}>
                  {dateFormat.format(new Date(related.capturedAt))}
                </time>
                <blockquote>{related.quote}</blockquote>
                <p className="small-note">{relationship.rationale}</p>
                <div className="contextual-recall-actions">
                  <button
                    className="text-button"
                    type="button"
                    aria-expanded={opened}
                    disabled={actionsDisabled}
                    onClick={() => void inspect(item)}
                  >
                    {inspectingId === relationship.id
                      ? "Opening passages…"
                      : opened
                        ? "Close passages"
                        : "Open passages"}
                  </button>
                  <button
                    className="text-button"
                    type="button"
                    disabled={actionsDisabled}
                    onClick={(event) => dismiss(item, event.currentTarget)}
                  >
                    Dismiss
                  </button>
                  {relationship.status === "suggested" && (
                    <button
                      className="text-button"
                      type="button"
                      disabled={actionsDisabled}
                      onClick={(event) =>
                        void saveReview(
                          makeReview(item, "confirm"),
                          event.currentTarget,
                        )
                      }
                    >
                      Confirm
                    </button>
                  )}
                  <button
                    className="text-button"
                    type="button"
                    disabled={actionsDisabled}
                    onClick={(event) =>
                      void saveReview(
                        makeReview(item, "reject"),
                        event.currentTarget,
                      )
                    }
                  >
                    Reject
                  </button>
                  {relationship.status === "accepted" &&
                    relationship.canUndo && (
                      <button
                        className="text-button"
                        type="button"
                        disabled={actionsDisabled}
                        onClick={(event) =>
                          void saveReview(
                            makeReview(item, "undo"),
                            event.currentTarget,
                          )
                        }
                      >
                        Undo
                      </button>
                    )}
                </div>
                {opened && (
                  <section aria-label="Supporting passages">
                    {inspection.passages.map(
                      ({ evidence, before, after }, index) => (
                        <figure key={evidence.captureId}>
                          <figcaption>
                            {index === 0 ? "This note" : item.relatedTitle} ·
                            Saved revision {evidence.noteVersion}
                          </figcaption>
                          <blockquote>
                            {before}
                            <mark>{evidence.quote}</mark>
                            {after}
                          </blockquote>
                        </figure>
                      ),
                    )}
                  </section>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
