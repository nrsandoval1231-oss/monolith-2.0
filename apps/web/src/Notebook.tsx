import { useEffect, useRef, useState } from "react";
import type {
  Capture,
  CreateCapture,
  NoteEdit,
  NoteRevision,
  NoteRelationshipPassage,
  Session,
} from "@monolith/contracts";
import { api, ApiError } from "./api";
import { clearDraft, loadDraft } from "./draft";
import { clip } from "./excerpt";
import { NoteOrganizationPanel } from "./Organization";
import { NoteRelationships } from "./NoteRelationships";
import { ContextualRecall, type WritingEdit } from "./ContextualRecall";
import "./notebook.css";

type Operation = { create: CreateCapture } | { edit: NoteEdit };
type Draft = {
  slot: string;
  submissionKey?: string;
  requiresCopy?: boolean;
  text: string;
  saved: string;
  capturedAt: string;
  /** When the text was last typed. Absent on drafts from earlier builds. */
  editedAt?: string;
  noteId?: string;
  version: number;
  pending?: Operation;
  conflict?: boolean;
  /** Entries this draft was copied from, with the text they held then. */
  origins?: Array<{ slot: string; text: string }>;
};
const prefix = (owner: string) =>
  `monolith:v2:draft:${encodeURIComponent(owner)}:`;
const textOf = (capture: Capture) =>
  capture.currentText ?? capture.originalText;
const fresh = (capture?: Capture): Draft => ({
  slot: crypto.randomUUID(),
  text: capture ? textOf(capture) : "",
  saved: capture ? textOf(capture) : "",
  capturedAt: "",
  noteId: capture?.id,
  version: capture?.noteVersion ?? 0,
});
const confirmedDeletion = (error: unknown) =>
  error instanceof ApiError &&
  error.status === 410 &&
  error.code === "capture_deleted";

const submissionKeyOf = (draft: Draft) =>
  draft.pending && "create" in draft.pending
    ? draft.pending.create.idempotencyKey
    : (draft.submissionKey ?? draft.slot);

const dirty = (draft: Draft) => !!draft.pending || draft.text !== draft.saved;
const draftDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const title = (text: string) =>
  text.trim().split("\n")[0]?.slice(0, 100) || "Untitled note";

function recoverable(owner: string): Draft[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix(owner)))
      .flatMap((key) => {
        try {
          const draft = JSON.parse(
            localStorage.getItem(key) ?? "null",
          ) as Draft | null;
          return draft &&
            typeof draft.text === "string" &&
            key === prefix(owner) + draft.slot
            ? [draft]
            : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

/**
 * A saved copy retires the entries it was copied from. One that has changed since, or that a tab still
 * holds, stays: nothing that was never saved or copied is removed.
 */
async function retire(owner: string, origins: Draft["origins"] = []) {
  for (const { slot, text } of origins) {
    const key = prefix(owner) + slot;
    let release: (() => void) | null = null;
    try {
      release = await claim(key);
      if (navigator.locks && !release) continue;
      if (recoverable(owner).find((item) => item.slot === slot)?.text === text)
        localStorage.removeItem(key);
    } catch {
      /* The entry stays on offer. */
    } finally {
      release?.();
    }
  }
}

/** Keep a slot claimed until this editor stops using it, including detached checkpoints. */
async function claim(key: string): Promise<(() => void) | null> {
  if (!navigator.locks) return null;
  return new Promise((resolve, reject) => {
    void navigator.locks
      .request(key, { ifAvailable: true }, async (lock) => {
        if (!lock) return resolve(null);
        await new Promise<void>((release) => resolve(release));
      })
      .catch(reject);
  });
}

export function Notebook({
  session,
  capture,
  checkpoint,
  onSaved,
  onDeletedDraft,
  onCheckpoint,
  organizationRevision,
  contextualRecallEnabled,
  onOrganizationChanged,
  onOpenRelatedPassage,
  onRelationshipsChanged,
}: {
  session: Session;
  capture?: Capture;
  checkpoint: boolean;
  onSaved: (id: string) => void;
  onDeletedDraft: (id: string) => void;
  onCheckpoint?: (checkpoint: () => boolean) => void;
  organizationRevision: number;
  contextualRecallEnabled: boolean;
  onOrganizationChanged: () => void;
  onOpenRelatedPassage: (passage: NoteRelationshipPassage) => void;
  onRelationshipsChanged: (captureId: string) => void;
}) {
  const [draft, setDraft] = useState(() => fresh(capture));
  const active = useRef(draft);
  const [status, setStatus] = useState("");
  const [storageOk, setStorageOk] = useState(true);
  const [recovery, setRecovery] = useState<Draft[]>([]);
  const [discarding, setDiscarding] = useState<string | null>(null);
  // Drafts whose note the server says was deleted, and those shown anyway.
  const [gone, setGone] = useState<readonly string[]>([]);
  const [revealed, setRevealed] = useState<readonly string[]>([]);
  const [latest, setLatest] = useState<{
    capture: Capture;
    slot: string;
    generation: number;
  } | null>(null);
  const reviewGeneration = useRef(0);
  const recoveryGeneration = useRef(0);
  const writing = useRef(new Set<string>());
  const mounted = useRef(false);
  const retries = useRef(0);
  const releases = useRef(new Map<string, () => void>());
  const timer = useRef<number | undefined>(undefined);
  const input = useRef<HTMLTextAreaElement>(null);
  const [editorFocused, setEditorFocused] = useState(false);
  const [writingEdit, setWritingEdit] = useState<WritingEdit | null>(null);
  const editSequence = useRef(0);
  const blurredEdit = useRef<number | null>(null);
  const composition = useRef<string | null>(null);
  const owner = session.id;
  const callbacks = useRef({ onSaved, onDeletedDraft });
  callbacks.current = { onSaved, onDeletedDraft };

  function scan() {
    setRecovery(
      recoverable(owner).filter(
        (item) =>
          item.slot !== active.current.slot &&
          !releases.current.has(item.slot) &&
          (capture ? item.noteId === capture.id : true),
      ),
    );
  }
  function persist(next: Draft) {
    try {
      const key = prefix(owner) + next.slot;
      if (dirty(next)) {
        // A slot written without exclusive ownership can only be recovered by
        // copying it, including from a tab where Web Locks are available.
        localStorage.setItem(
          key,
          JSON.stringify({
            ...next,
            requiresCopy: !releases.current.has(next.slot),
          }),
        );
      } else localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }
  function apply(next: Draft) {
    active.current = next;
    setDraft(next);
    const protectedLocally = persist(next);
    setStorageOk(protectedLocally || !dirty(next));
    return protectedLocally;
  }
  function schedule(delay = 750) {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), delay);
  }
  async function save(current = active.current) {
    if (
      !dirty(current) ||
      current.conflict ||
      writing.current.has(current.slot) ||
      (!current.pending && !current.text.trim())
    )
      return;
    const pending: Operation =
      current.pending ??
      (current.noteId
        ? {
            edit: {
              text: current.text,
              expectedVersion: current.version,
              operationId: crypto.randomUUID(),
            },
          }
        : {
            create: {
              originalText: current.text,
              capturedAt: current.capturedAt,
              idempotencyKey: submissionKeyOf(current),
            },
          });
    const isActive = () =>
      mounted.current && active.current.slot === current.slot;
    const pendingDraft = { ...current, pending };
    if (isActive()) apply(pendingDraft);
    else persist(pendingDraft);
    writing.current.add(current.slot);
    if (isActive()) setStatus("Saving…");
    try {
      const result =
        "create" in pending
          ? await api<{ capture: Capture }>("/api/captures", {
              method: "POST",
              body: JSON.stringify(pending.create),
            }).then(({ capture }) => ({
              id: capture.id,
              version: 0,
              text: pending.create.originalText,
            }))
          : await api<{ revision: NoteRevision }>(
              `/api/captures/${current.noteId}/revisions`,
              {
                method: "POST",
                body: JSON.stringify(pending.edit),
              },
            ).then(({ revision }) => ({ ...revision, id: current.noteId! }));
      // Detached writes can advance only their own persisted operation. A
      // missing entry indicates deletion or recovery by another editor.
      const working = isActive()
        ? active.current
        : recoverable(owner).find((item) => item.slot === current.slot);
      if (
        !working ||
        JSON.stringify(working.pending) !== JSON.stringify(pending)
      )
        return;
      if (isActive()) retries.current = 0;
      // A copied-from entry is only spent once the server holds its words.
      const held = (origin: { text: string }) =>
        result.text.includes(origin.text);
      const next: Draft = {
        ...working,
        noteId: result.id,
        version: result.version,
        saved: result.text,
        pending: undefined,
        origins: working.origins?.filter((origin) => !held(origin)),
      };
      // Newer words that could not be written here exist only in this tab.
      const kept = isActive() ? apply(next) : persist(next);
      if (kept)
        void retire(owner, working.origins?.filter(held)).then(() => {
          if (mounted.current) scan();
        });
      if (isActive()) {
        setStatus(
          next.text === result.text ? "Saved" : "Changes waiting to save",
        );
        if (dirty(next)) schedule();
      }
      callbacks.current.onSaved(result.id);
      if (!isActive() && dirty(next) && next.text.trim()) {
        writing.current.delete(current.slot);
        await save(next);
      }
    } catch (error) {
      if (!isActive()) {
        if (confirmedDeletion(error))
          deleteNotebookDrafts(owner, {
            captureId: current.noteId ?? "",
            submissionKey: submissionKeyOf(current),
          });
        return;
      }
      if (confirmedDeletion(error)) {
        deleteNotebookDrafts(owner, {
          captureId: current.noteId ?? "",
          submissionKey: submissionKeyOf(current),
        });
        switchTo(fresh());
        setStatus("This note was deleted. Its local draft was cleared.");
        if (current.noteId) callbacks.current.onDeletedDraft(current.noteId);
      } else if (error instanceof ApiError && error.status === 409) {
        apply({ ...active.current, conflict: true });
        setStatus("This note changed elsewhere. Your draft is still here.");
      } else if (
        error instanceof ApiError &&
        [400, 413].includes(error.status)
      ) {
        apply({ ...active.current, pending: undefined });
        setStatus(error.message);
      } else {
        setStatus("Save needs retry. Your changes are still here.");
        const transient =
          error instanceof ApiError &&
          (error.status === 0 || error.status === 429 || error.status >= 500);
        if (transient && navigator.onLine && retries.current < 3) {
          const delay =
            error.status === 429 ? 60_000 : 5_000 * 2 ** retries.current;
          ++retries.current;
          schedule(delay);
        }
      }
    } finally {
      writing.current.delete(current.slot);
      if (!isActive()) {
        releases.current.get(current.slot)?.();
        releases.current.delete(current.slot);
        if (mounted.current) scan();
      }
    }
  }
  function reserve(slot: string) {
    if (releases.current.has(slot)) return;
    void claim(prefix(owner) + slot)
      .then((release) => {
        if (!release) return;
        if (
          (mounted.current && active.current.slot === slot) ||
          writing.current.has(slot)
        ) {
          releases.current.set(slot, release);
          // Text typed before the lock was granted was stored as unowned.
          if (active.current.slot === slot && dirty(active.current))
            persist(active.current);
        } else release();
      })
      .catch(() => {});
  }

  function switchTo(next: Draft) {
    const previous = active.current.slot;
    cancelRecallEdit();
    composition.current = null;
    ++reviewGeneration.current;
    ++recoveryGeneration.current;
    retries.current = 0;
    window.clearTimeout(timer.current);
    if (!writing.current.has(previous)) {
      releases.current.get(previous)?.();
      releases.current.delete(previous);
    }
    apply(next);
    reserve(next.slot);
    setLatest(null);
    setStatus("");
    scan();
  }
  async function recover(slot: string) {
    const generation = ++recoveryGeneration.current;
    const originSlot = active.current.slot;
    const isCurrent = () =>
      mounted.current &&
      recoveryGeneration.current === generation &&
      active.current.slot === originSlot;
    let release: (() => void) | null = null;
    try {
      const candidate = recoverable(owner).find((item) => item.slot === slot);
      if (!candidate) {
        scan();
        return;
      }
      // Older drafts carry no ownership marker. Treat those as copies too.
      if (navigator.locks && candidate.requiresCopy === false) {
        release = await claim(prefix(owner) + slot);
        if (!isCurrent()) return;
        if (!release) {
          setStatus("This draft is open in another tab.");
          return;
        }
      }
      const found = recoverable(owner).find((item) => item.slot === slot);
      if (!found) {
        scan();
        return;
      }
      const submissionKey = submissionKeyOf(found);
      // A missing route or an unavailable server does not establish deletion.
      try {
        if (found.noteId) await api(`/api/captures/${found.noteId}`);
        else if (
          (await api<{ deleted: boolean }>(`/api/submissions/${submissionKey}`))
            .deleted === true
        )
          throw new ApiError("Note deleted", 410, "capture_deleted");
      } catch (error) {
        if (confirmedDeletion(error)) {
          deleteNotebookDrafts(owner, {
            captureId: found.noteId ?? "",
            submissionKey,
          });
          if (isCurrent()) {
            scan();
            setStatus("This note was deleted. Its local draft was cleared.");
          }
          return;
        }
      }
      if (!isCurrent()) return;
      // Deletion can remove the target while verification is in flight.
      const available = recoverable(owner).find((item) => item.slot === slot);
      if (!available) {
        scan();
        return;
      }
      // The first checkpoint predates the read. Protect the text that is
      // actually in the editor now before replacing it.
      if (!checkpointNow()) return;
      if (release && available.requiresCopy === false) {
        releases.current.set(slot, release);
        release = null;
        switchTo(available);
      } else {
        // Keep the original recovery entry. Without its lock, another editor
        // may still own newer work there. The new slot only changes local
        // ownership: creation keys and frozen writes stay the same.
        switchTo({
          ...available,
          slot: crypto.randomUUID(),
          submissionKey: submissionKeyOf(available),
          origins: [
            ...(available.origins ?? []),
            { slot: available.slot, text: available.text },
          ],
        });
      }
      setStatus(
        available.conflict
          ? "This draft needs conflict review."
          : "Draft recovered",
      );
      input.current?.focus();
      schedule();
    } catch {
      if (isCurrent()) setStatus("This draft could not be reopened.");
    } finally {
      release?.();
    }
  }
  async function discard(slot: string) {
    let release: (() => void) | null = null;
    try {
      // Another tab holding the slot may be writing newer text into it. Only
      // the lock can rule that out, so without it nothing is removed.
      release = await claim(prefix(owner) + slot);
      if (!release) {
        setStatus("This draft is open in another tab.");
        keepDraft(slot);
        return;
      }
      localStorage.removeItem(prefix(owner) + slot);
      setDiscarding(null);
      setStatus("Draft discarded.");
      input.current?.focus();
    } catch {
      setStatus("This draft could not be discarded.");
      keepDraft(slot);
    } finally {
      release?.();
      scan();
    }
  }
  /** Close the confirmation and put focus back where it was opened. */
  function keepDraft(slot: string) {
    setDiscarding(null);
    requestAnimationFrame(() =>
      document.getElementById(`discard-${slot}`)?.focus(),
    );
  }
  function checkpointNow() {
    const current = active.current;
    if (dirty(current) && !persist(current)) {
      setStorageOk(false);
      void save();
      return false;
    }
    void save();
    return true;
  }

  const recoverySlots = recovery.map((item) => item.slot).join();
  useEffect(() => {
    let alive = true;
    // Only the server's word counts; offline or unsure leaves a draft as it is.
    function check() {
      for (const item of recovery)
        void api<{ deleted: boolean }>(
          item.noteId
            ? `/api/captures/${item.noteId}/deletion`
            : `/api/submissions/${submissionKeyOf(item)}`,
        )
          .then(({ deleted }) => {
            if (alive && deleted === true)
              setGone((slots) =>
                slots.includes(item.slot) ? slots : [...slots, item.slot],
              );
          })
          .catch(() => {});
    }
    check();
    window.addEventListener("online", check);
    return () => {
      alive = false;
      window.removeEventListener("online", check);
    };
  }, [recoverySlots]);

  useEffect(() => {
    mounted.current = true;
    reserve(active.current.slot);
    const legacy = loadDraft(owner);
    if (
      legacy?.originalText &&
      !capture &&
      !recoverable(owner).some(
        (item) =>
          submissionKeyOf(item) === legacy.idempotencyKey &&
          item.text === legacy.originalText,
      )
    ) {
      const migrated = {
        ...fresh(),
        submissionKey: legacy.idempotencyKey,
        text: legacy.originalText,
        capturedAt: legacy.capturedAt,
        pending: legacy.pending
          ? {
              create: {
                originalText: legacy.originalText,
                capturedAt: legacy.capturedAt,
                idempotencyKey: legacy.idempotencyKey,
              },
            }
          : undefined,
      };
      if (persist(migrated)) clearDraft(owner, legacy.idempotencyKey);
    }
    scan();
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty(active.current) && !persist(active.current)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const online = () => schedule(0);
    const refresh = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith(prefix(owner))) scan();
    };
    const onDelete = (event: Event) => {
      const data = (event as CustomEvent).detail;
      const current = active.current;
      if (
        current.noteId === data.captureId ||
        submissionKeyOf(current) === data.submissionKey
      ) {
        switchTo(fresh());
        setStatus("This note was deleted.");
      } else scan();
    };
    window.addEventListener("monolith:note-deleted", onDelete);
    window.addEventListener("beforeunload", warn);
    window.addEventListener("online", online);
    window.addEventListener("storage", refresh);
    return () => {
      mounted.current = false;
      ++reviewGeneration.current;
      ++recoveryGeneration.current;
      window.clearTimeout(timer.current);
      for (const [slot, release] of releases.current) {
        if (!writing.current.has(slot)) {
          release();
          releases.current.delete(slot);
        }
      }
      window.removeEventListener("monolith:note-deleted", onDelete);
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("online", online);
      window.removeEventListener("storage", refresh);
    };
  }, [owner, capture?.id]);

  useEffect(() => {
    if (checkpoint) {
      cancelRecallEdit();
      checkpointNow();
    } else {
      const current = active.current;
      if (!capture && current.noteId && !dirty(current)) {
        void api<{ capture: Capture }>(`/api/captures/${current.noteId}`)
          .then(({ capture: latest }) => {
            if (active.current === current)
              apply({ ...fresh(latest), slot: current.slot });
          })
          .catch(() => {});
      }
    }
  }, [checkpoint]);
  useEffect(() => {
    onCheckpoint?.(checkpointNow);
  });

  async function reviewConflict() {
    const { noteId, slot, conflict } = active.current;
    if (!noteId || !conflict) return;
    const generation = ++reviewGeneration.current;
    const isCurrent = () =>
      mounted.current &&
      generation === reviewGeneration.current &&
      active.current.slot === slot &&
      active.current.noteId === noteId &&
      active.current.conflict;
    setLatest(null);
    try {
      const { capture } = await api<{ capture: Capture }>(
        `/api/captures/${noteId}`,
      );
      if (isCurrent() && capture.id === noteId)
        setLatest({ capture, generation, slot });
    } catch (error) {
      if (isCurrent()) setStatus((error as Error).message);
    }
  }

  function resolveConflict(keepDraft: boolean) {
    const current = active.current;
    if (
      !latest ||
      !current.conflict ||
      latest.slot !== current.slot ||
      latest.capture.id !== current.noteId ||
      latest.generation !== reviewGeneration.current
    )
      return;
    ++reviewGeneration.current;
    cancelRecallEdit();
    if (!keepDraft) {
      persist({ ...current, text: current.saved, pending: undefined });
      switchTo(fresh(latest.capture));
      return;
    }
    apply({
      ...current,
      version: latest.capture.noteVersion ?? 0,
      saved: textOf(latest.capture),
      pending: undefined,
      conflict: false,
    });
    setLatest(null);
    void save();
  }

  function cancelRecallEdit() {
    ++editSequence.current;
    setWritingEdit(null);
  }

  function caretOffset(editor: HTMLTextAreaElement) {
    return [...editor.value.slice(0, editor.selectionEnd)].length;
  }

  function markWriting(editor: HTMLTextAreaElement, previous: string) {
    const normalize = (text: string) => text.trim().replace(/\s+/gu, " ");
    if (
      (normalize(editor.value) === normalize(previous) &&
        normalize(editor.value) === normalize(active.current.saved)) ||
      editor.value === active.current.saved ||
      editor.selectionStart !== editor.selectionEnd
    ) {
      cancelRecallEdit();
      return;
    }
    setWritingEdit({
      sequence: ++editSequence.current,
      at: performance.now(),
      text: editor.value,
      offset: caretOffset(editor),
    });
  }

  function write(text: string) {
    const current = active.current;
    const next = {
      ...current,
      text,
      capturedAt: current.capturedAt || new Date().toISOString(),
      editedAt: new Date().toISOString(),
    };
    apply(next);
    if (current.conflict) return;
    setStatus(
      next.text === next.saved && !next.pending
        ? next.noteId
          ? "Saved"
          : ""
        : next.text.trim()
          ? "Changes waiting to save"
          : next.noteId
            ? "A saved note needs text. Add text or delete the note."
            : "",
    );
    schedule();
  }

  return (
    <section className="notebook" aria-label="Note editor">
      <div className="notebook-surface">
        <label
          className="sr-only"
          htmlFor={capture ? "existing-note" : "new-note"}
        >
          Note text
        </label>
        <textarea
          id={capture ? "existing-note" : "new-note"}
          ref={input}
          autoFocus={
            !location.hash &&
            !capture &&
            !window.matchMedia("(pointer: coarse)").matches
          }
          placeholder="Start writing…"
          value={draft.text}
          maxLength={10000}
          onFocus={() => setEditorFocused(true)}
          onBlur={() => {
            blurredEdit.current = editSequence.current;
            setEditorFocused(false);
          }}
          onSelect={({ currentTarget: editor }) => {
            if (
              writingEdit?.text === editor.value &&
              (editor.selectionStart !== editor.selectionEnd ||
                caretOffset(editor) !== writingEdit.offset)
            )
              cancelRecallEdit();
          }}
          onCompositionStart={() => {
            composition.current = active.current.text;
            cancelRecallEdit();
          }}
          onCompositionEnd={({ currentTarget: editor }) => {
            const previous = composition.current;
            composition.current = null;
            if (previous !== null) markWriting(editor, previous);
            if (editor.value !== active.current.text) write(editor.value);
          }}
          onChange={({ currentTarget: editor }) => {
            if (
              composition.current === null &&
              editor.value !== active.current.text
            )
              markWriting(editor, active.current.text);
            write(editor.value);
          }}
        />
        <div className="notebook-actions">
          <span className="small-note" role="status">
            {status || (draft.noteId ? "Saved" : "")}
          </span>
          {!capture && (draft.text || draft.noteId || draft.pending) && (
            <button
              className="text-button"
              onClick={() => {
                if (!checkpointNow()) return;
                switchTo(fresh());
                input.current?.focus();
              }}
            >
              New note <span aria-hidden="true">+</span>
            </button>
          )}
          {status.startsWith("Save needs retry") && (
            <button
              className="text-button"
              onClick={() => {
                window.clearTimeout(timer.current);
                retries.current = 0;
                void save();
              }}
            >
              Retry save
            </button>
          )}
        </div>
      </div>
      {draft.text.length >= 10000 && (
        <p className="small-note" aria-live="polite">
          This note has reached 10,000 characters. Text past that limit is not
          added.
        </p>
      )}
      {!storageOk && (
        <p className="error" role="alert">
          Draft recovery is unavailable. Keep this page open or copy your text
          before leaving.
        </p>
      )}
      {draft.conflict && (
        <div className="note-conflict">
          {draft.noteId && (
            <button
              className="text-button"
              onClick={() => void reviewConflict()}
            >
              Review saved version
            </button>
          )}
          {latest && (
            <>
              <pre className="original-text">{textOf(latest.capture)}</pre>
              <button
                className="text-button"
                onClick={() => resolveConflict(false)}
              >
                Use saved version
              </button>
              <button
                className="text-button"
                onClick={() => resolveConflict(true)}
              >
                Save my text as a new revision
              </button>
            </>
          )}
          {!draft.noteId && (
            <button
              className="text-button"
              onClick={() => {
                persist({ ...draft, text: draft.saved, pending: undefined });
                const next = {
                  ...fresh(),
                  text: draft.text,
                  capturedAt: draft.capturedAt,
                };
                switchTo(next);
                schedule();
              }}
            >
              Keep as a separate note
            </button>
          )}
        </div>
      )}
      {recovery.length > 0 && (
        <section className="note-recovery" aria-label="Recover drafts">
          <h3>Recover drafts</h3>
          <ul>
            {recovery.map((item) => {
              const text = item.text || item.saved;
              const name = `draft-${item.slot}`;
              const edited = item.editedAt || item.capturedAt;
              const deleted = gone.includes(item.slot);
              const shown = revealed.includes(item.slot);
              return (
                <li key={item.slot}>
                  {deleted ? (
                    <>
                      <p className="small-note" id={name}>
                        This draft belongs to a deleted note.
                      </p>
                      {shown && <p className="draft-text">{text}</p>}
                      <button
                        className="text-button"
                        aria-expanded={shown}
                        onClick={() =>
                          setRevealed((slots) =>
                            shown
                              ? slots.filter((slot) => slot !== item.slot)
                              : [...slots, item.slot],
                          )
                        }
                      >
                        {shown ? "Hide draft text" : "Show draft text"}
                      </button>
                    </>
                  ) : (
                    <button
                      className="text-button"
                      aria-labelledby={name}
                      aria-describedby={`${name}-detail`}
                      onClick={() => {
                        if (checkpointNow()) void recover(item.slot);
                      }}
                    >
                      <span id={name}>{title(text)}</span>
                      <span className="draft-detail" id={`${name}-detail`}>
                        {edited && (
                          <time dateTime={edited}>
                            {draftDate.format(new Date(edited))}
                          </time>
                        )}
                        {edited && " · "}
                        {clip(text.trim().replace(/\s+/gu, " "))}
                      </span>
                    </button>
                  )}
                  {discarding === item.slot ? (
                    <div
                      className="draft-discard"
                      role="group"
                      aria-label="Confirm discarding this draft"
                    >
                      <p className="small-note">
                        Discard this draft? Its unsaved text cannot be brought
                        back.
                      </p>
                      <button
                        className="text-button"
                        onClick={() => void discard(item.slot)}
                      >
                        Discard permanently
                      </button>
                      <button
                        autoFocus
                        className="text-button"
                        onClick={() => keepDraft(item.slot)}
                      >
                        Keep draft
                      </button>
                    </div>
                  ) : (
                    // Without Web Locks another tab's draft cannot be told
                    // from an abandoned one, so none is offered for removal.
                    navigator.locks && (
                      <button
                        id={`discard-${item.slot}`}
                        className="text-button draft-discard-open"
                        aria-describedby={name}
                        onClick={() => setDiscarding(item.slot)}
                      >
                        {deleted ? "Remove draft" : "Discard"}
                      </button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <ContextualRecall
        key={`${owner}:${draft.slot}`}
        enabled={contextualRecallEnabled && !checkpoint}
        captureId={draft.noteId}
        noteVersion={draft.version}
        savedText={dirty(draft) || draft.conflict ? undefined : draft.saved}
        edit={writingEdit}
        focused={editorFocused && writingEdit?.sequence !== blurredEdit.current}
        editor={input}
        editSequence={editSequence}
        onReview={onRelationshipsChanged}
      />
      {draft.noteId && !checkpoint && (
        <NoteOrganizationPanel
          key={draft.slot + ":" + draft.noteId}
          captureId={draft.noteId}
          noteVersion={draft.version}
          revision={organizationRevision}
          hasUnsavedText={dirty(draft)}
          onChanged={onOrganizationChanged}
        />
      )}
      {draft.noteId && !checkpoint && (
        <NoteRelationships
          key={`${draft.slot}:${draft.noteId}:${draft.version}`}
          captureId={draft.noteId}
          noteVersion={draft.version}
          revision={organizationRevision}
          hasUnsavedText={dirty(draft)}
          onOpen={(passage) => {
            if (checkpointNow()) onOpenRelatedPassage(passage);
          }}
          onChanged={onRelationshipsChanged}
        />
      )}
      {capture && (
        <NoteHistory
          capture={capture}
          version={draft.version}
          onRestore={(text) => {
            cancelRecallEdit();
            write(text);
            input.current?.focus();
          }}
        />
      )}
    </section>
  );
}

export function deleteNotebookDrafts(
  owner: string,
  receipt: { captureId: string; submissionKey: string },
) {
  for (const item of recoverable(owner)) {
    if (
      item.noteId !== receipt.captureId &&
      submissionKeyOf(item) !== receipt.submissionKey
    )
      continue;
    try {
      localStorage.removeItem(prefix(owner) + item.slot);
    } catch {
      /* Best effort. */
    }
  }
}

export function NoteHistory({
  capture,
  version,
  onRestore,
}: {
  capture: Capture;
  version?: number;
  onRestore?: (text: string) => void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const [history, setHistory] = useState<NoteRevision[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [error, setError] = useState("");
  async function load(more = false) {
    try {
      const result = await api<{
        revisions: NoteRevision[];
        nextVersion: number | null;
      }>(
        `/api/captures/${capture.id}/revisions${more && before ? "?before=" + before : ""}`,
      );
      setHistory((old) =>
        more ? [...old, ...result.revisions] : result.revisions,
      );
      setBefore(result.nextVersion);
      setError("");
    } catch (error) {
      setError((error as Error).message);
    }
  }
  useEffect(() => {
    if (details.current?.open) void load();
  }, [capture.id, version]);
  return (
    <details
      ref={details}
      className="intelligence-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) void load();
      }}
    >
      <summary>Note history</summary>
      {error && (
        <p role="alert">
          {error} <button onClick={() => void load()}>Retry</button>
        </p>
      )}
      {history.map((entry) => (
        <details key={entry.version}>
          <summary>
            Revision {entry.version} ·{" "}
            {new Date(entry.createdAt).toLocaleString()}
          </summary>
          <div className="original-text">{entry.text}</div>
          {onRestore && entry.version !== version && (
            <button
              className="text-button"
              onClick={() => onRestore(entry.text)}
            >
              Restore revision {entry.version}
            </button>
          )}
        </details>
      ))}
      {before !== null && (
        <button className="text-button" onClick={() => void load(true)}>
          Earlier revisions
        </button>
      )}
      <details>
        <summary>
          First version · {new Date(capture.createdAt).toLocaleString()}
        </summary>
        <div className="original-text" data-testid="original-text">
          {capture.originalText}
        </div>
        {onRestore && !!version && (
          <button
            className="text-button"
            onClick={() => onRestore(capture.originalText)}
          >
            Restore first version
          </button>
        )}
      </details>
    </details>
  );
}
