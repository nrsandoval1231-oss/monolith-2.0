import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  Capture,
  CaptureList,
  Session,
  DeletionReceipt,
  MemoryExportDocument,
  ModelMode,
  IntelligenceStatus,
  QueueHealth,
  RecallResponse,
} from "@monolith/contracts";
import { RecallPanel } from "./RecallPanel";
import { SourceMemoryPanel } from "./SourceMemoryPanel";
import { MemoryControls } from "./MemoryControls";
import { api, ApiError } from "./api";
import {
  clearDraft,
  editDraft,
  loadDraft,
  newDraft,
  storedDraftKey,
  storeDraft,
  type Draft,
} from "./draft";
import "@monolith/ui/tokens.css";
import "./style.css";

type IconName = "see" | "speak" | "write" | "arrow" | "close" | "archive";
function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    see: (
      <>
        <rect x="4" y="4" width="24" height="24" rx="6" />
        <circle cx="12" cy="12" r="2" />
        <path d="m5 24 8-8 5 5 4-4 5 6" />
      </>
    ),
    speak: (
      <>
        <rect x="12" y="3" width="8" height="17" rx="4" />
        <path d="M7 15v2a9 9 0 0 0 18 0v-2M16 26v4m-5 0h10" />
      </>
    ),
    write: (
      <>
        <path d="m7 22-1 5 5-1L26 11l-4-4L7 22Z" />
        <path d="m19 10 4 4M7 6h8M6 13h5M15 27h11" />
      </>
    ),
    arrow: <path d="M7 16h18m-7-7 7 7-7 7" />,
    close: <path d="m9 9 14 14M23 9 9 23" />,
    archive: (
      <>
        <rect x="6" y="8" width="20" height="20" rx="3" />
        <path d="M10 4h12M12 14h8" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    const dialog = ref.current!;
    mounted.current = true;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => {
      mounted.current = false;
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      // Browsers only let a cancel event be prevented once per user activation, so
      // a repeated Escape closes the dialog natively. The parent alone decides
      // when to close (by unmounting), so reopen it while it is still mounted.
      onClose={() => {
        if (mounted.current && !ref.current?.open) ref.current?.showModal();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-content">
        <div className="dialog-header">
          <h2 id="modal-title">{title}</h2>
          <button className="icon-button" aria-label="Close" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
/** Say plainly when thoughts are stuck, without ids or text; null when the queue is healthy. */
function queueNotice(queue: QueueHealth | null): string | null {
  if (!queue) return null;
  if (queue.quotaFailed > 0)
    return "Daily model usage limit reached; waiting thoughts will retry tomorrow.";
  if (queue.waiting > 0 && queue.oldestWaitingSeconds > 600)
    return `${queue.waiting} ${queue.waiting === 1 ? "thought has" : "thoughts have"} waited over 10 minutes to process — the processor may be stopped or set to a different model.`;
  if (queue.failed > 0)
    return `${queue.failed} ${queue.failed === 1 ? "thought needs" : "thoughts need"} processing attention.`;
  return null;
}
function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [loadingSession, setLoadingSession] = useState(true);
  const [draft, setDraft] = useState<Draft>(newDraft);
  const [storageOk, setStorageOk] = useState(true);
  const [view, setView] = useState<
    "write" | "see" | "speak" | "list" | "detail" | "recall" | null
  >(null);
  const [saveError, setSaveError] = useState("");
  const [saveConflict, setSaveConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [question, setQuestion] = useState("");
  const [modelMode, setModelMode] = useState<ModelMode>("disabled");
  const [queue, setQueue] = useState<QueueHealth | null>(null);
  const [recallResult, setRecallResult] = useState<RecallResponse | null>(null);
  const [intelligenceRevision, setIntelligenceRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [list, setList] = useState<CaptureList>({
    captures: [],
    retrieval: "basic-keyword",
    nextCursor: null,
  });
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const [lifecycleDirty, setLifecycleDirty] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const onLifecycleState = useCallback((busy: boolean, dirty: boolean) => {
    navigation.current.busy = busy;
    navigation.current.dirty = dirty;
    setLifecycleBusy(busy);
    setLifecycleDirty(dirty);
  }, []);
  const [capture, setCapture] = useState<Capture | null>(null);
  const navigation = useRef({
    dirty: false,
    busy: false,
    captureId: null as string | null,
  });
  navigation.current = {
    dirty: lifecycleDirty,
    busy: lifecycleBusy,
    captureId: view === "detail" ? (capture?.id ?? null) : null,
  };
  const [readError, setReadError] = useState("");
  const [reading, setReading] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const readSequence = useRef(0);
  const lifecycleChannel = useRef<BroadcastChannel | null>(null);
  const lifecycleHandlers = useRef<{
    sourceChanged: (captureId: string) => void;
    receiveDeletion: (receipt: DeletionReceipt) => void;
  } | null>(null);
  async function signIn() {
    setLoadingSession(true);
    setSessionError("");
    try {
      const s = await api<Session>("/api/session");
      let recovered = loadDraft(s.id);
      if (recovered.originalText) {
        try {
          const status = await api<{ deleted: boolean }>(
            "/api/submissions/" + recovered.idempotencyKey,
          );
          if (status.deleted) {
            clearDraft(s.id, recovered.idempotencyKey);
            recovered = newDraft();
          }
        } catch {
          /* Keep entered text during an outage; server tombstones still reject deleted keys. */
        }
      }
      try {
        const status = await api<IntelligenceStatus>(
          "/api/intelligence/status",
        );
        setModelMode(status.mode);
        setQueue(status.queue ?? null);
      } catch {
        setModelMode("disabled");
        setQueue(null);
      }
      setDraft(recovered);
      setSession(s);
    } catch (e) {
      setSessionError((e as Error).message);
    } finally {
      setLoadingSession(false);
    }
  }
  useEffect(() => {
    void signIn();
  }, []);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      // The shared recovery copy holds one draft; another tab may have replaced
      // this tab's, so closing now would lose its text.
      const replaced =
        !!session &&
        !!draft.originalText &&
        storedDraftKey(session.id) !== draft.idempotencyKey;
      if (
        (draft.originalText && !storageOk) ||
        replaced ||
        navigation.current.dirty ||
        navigation.current.busy
      ) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft.originalText, draft.idempotencyKey, storageOk, session]);
  useEffect(() => {
    if (view === "write") textarea.current?.focus();
  }, [view]);
  async function loadDetail(id: string) {
    const seq = ++readSequence.current;
    setView("detail");
    setReading(true);
    setReadError("");
    setCapture(null);
    try {
      const result = await api<{ capture: Capture }>(
        "/api/captures/" + encodeURIComponent(id),
      );
      if (seq === readSequence.current) setCapture(result.capture);
    } catch (e) {
      if (seq === readSequence.current) setReadError((e as Error).message);
    } finally {
      if (seq === readSequence.current) setReading(false);
    }
  }
  useEffect(() => {
    if (!session) return;
    const route = () => {
      const match = location.hash.match(/^#capture\/(.+)$/);
      const active = navigation.current;
      if (
        active.captureId &&
        active.captureId !== match?.[1] &&
        (active.busy || active.dirty)
      ) {
        if (
          active.busy ||
          !window.confirm("Discard this unsaved interpretation?")
        ) {
          history.replaceState(
            null,
            "",
            location.pathname +
              location.search +
              "#capture/" +
              active.captureId,
          );
          return;
        }
      }
      if (match) void loadDetail(match[1]);
      else {
        ++readSequence.current;
        setView(null);
        setCapture(null);
      }
    };
    route();
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, [session]);
  function updateDraft(next: Draft) {
    setDraft(next);
    if (session) setStorageOk(storeDraft(session.id, next));
  }
  async function save() {
    if (!session || saving || !draft.originalText.trim()) return;
    setSaving(true);
    setSaveError("");
    setSaveConflict(false);
    const submitted = { ...draft, pending: true };
    updateDraft(submitted);
    try {
      await api<{ capture: Capture }>("/api/captures", {
        method: "POST",
        body: JSON.stringify({
          originalText: submitted.originalText,
          capturedAt: submitted.capturedAt,
          idempotencyKey: submitted.idempotencyKey,
        }),
      });
      clearDraft(session.id, submitted.idempotencyKey);
      setDraft(newDraft());
      setView(null);
      setNotice("Thought saved. It’s here when you need it.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 410) {
        clearDraft(session.id, submitted.idempotencyKey);
        setDraft(newDraft());
        setSaveError("");
        setView(null);
        setNotice("This thought was deleted. Its old draft was cleared.");
        return;
      }
      setSaveError((e as Error).message);
      setSaveConflict(e instanceof ApiError && e.status === 409);
      // A definite validation rejection can be edited. Ambiguous responses retain
      // the frozen payload and key until a retry confirms its committed state.
      if (e instanceof ApiError && [400, 413].includes(e.status))
        updateDraft({ ...submitted, pending: false });
    } finally {
      setSaving(false);
    }
  }
  async function loadList(q: string, more = false) {
    const seq = ++readSequence.current;
    setView("list");
    setReading(true);
    setReadError("");
    setSearch(q);
    if (!more)
      setList({ captures: [], retrieval: "basic-keyword", nextCursor: null });
    const params = new URLSearchParams({ q });
    if (more && list.nextCursor) params.set("cursor", list.nextCursor);
    try {
      const result = await api<CaptureList>("/api/captures?" + params);
      if (seq === readSequence.current)
        setList((previous) => ({
          ...result,
          captures: more
            ? [...previous.captures, ...result.captures]
            : result.captures,
        }));
    } catch (e) {
      if (seq === readSequence.current) setReadError((e as Error).message);
    } finally {
      if (seq === readSequence.current) setReading(false);
    }
  }
  async function loadRecall(q: string) {
    const seq = ++readSequence.current;
    setView("recall");
    setReading(true);
    setReadError("");
    setRecallResult(null);
    try {
      const result = await api<RecallResponse>(
        "/api/recall",
        { method: "POST", body: JSON.stringify({ question: q }) },
        30000,
      );
      if (seq === readSequence.current) setRecallResult(result);
    } catch (e) {
      if (seq === readSequence.current) setReadError((e as Error).message);
    } finally {
      if (seq === readSequence.current) setReading(false);
    }
  }
  function close() {
    if (saving || lifecycleBusy) return;
    if (
      lifecycleDirty &&
      !window.confirm("Discard this unsaved interpretation?")
    )
      return;
    ++readSequence.current;
    setView(null);
    setReadError("");
    if (location.hash)
      history.replaceState(null, "", location.pathname + location.search);
  }
  function sourceChanged(
    captureId: string,
    publish = false,
    refreshLocal = true,
  ) {
    if (refreshLocal) setIntelligenceRevision((n) => n + 1);
    if (view === "recall") {
      ++readSequence.current;
      setRecallResult(null);
      setReading(false);
      setReadError("");
    }
    if (publish) postLifecycle({ type: "source_changed", captureId });
  }
  /** Post on the tab's one long-lived channel; the sender object never receives its own message. */
  function postLifecycle(message: unknown) {
    try {
      lifecycleChannel.current?.postMessage(message);
    } catch {
      /* Other clients refresh from the authoritative API. */
    }
  }
  function receiveDeletion(receipt: DeletionReceipt) {
    if (!session) return;
    setIntelligenceRevision((n) => n + 1);
    setRecallResult(null);
    clearDraft(session.id, receipt.submissionKey);
    setDraft((current) =>
      current.idempotencyKey === receipt.submissionKey ? newDraft() : current,
    );
    setList((previous) => ({
      ...previous,
      captures: previous.captures.filter((x) => x.id !== receipt.captureId),
    }));
    // Invalidate all reads begun before this deletion notification, including
    // details not yet loaded and list snapshots that still contain the source.
    ++readSequence.current;
    setReading(false);
    const selected = location.hash === "#capture/" + receipt.captureId;
    setCapture((current) =>
      current?.id === receipt.captureId ? null : current,
    );
    if (view === "detail" && selected) {
      setView(null);
      setLifecycleDirty(false);
      setLifecycleBusy(false);
      history.replaceState(null, "", location.pathname + location.search);
    } else if (view === "list") void loadList(search);
    else if (view === "detail" && reading && !capture) {
      const match = location.hash.match(/^#capture\/(.+)$/);
      if (match) void loadDetail(match[1]);
    }
    setNotice(
      "Thought deleted from active storage." +
        (receipt.objectCleanup === "pending"
          ? " Object cleanup is still pending."
          : ""),
    );
  }
  function deleted(receipt: DeletionReceipt) {
    receiveDeletion(receipt);
    postLifecycle(receipt);
  }
  // Handlers always read the latest render's state without re-creating the channel.
  lifecycleHandlers.current = { sourceChanged, receiveDeletion };
  useEffect(() => {
    if (!session) return;
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel("monolith:lifecycle:" + session.id);
    } catch {
      return;
    }
    channel.onmessage = (e) => {
      if (
        e.data?.type === "source_changed" &&
        typeof e.data.captureId === "string"
      ) {
        lifecycleHandlers.current?.sourceChanged(e.data.captureId);
        return;
      }
      const receipt = e.data as DeletionReceipt;
      if (
        receipt?.activeDataDeleted === true &&
        typeof receipt.captureId === "string" &&
        typeof receipt.submissionKey === "string"
      )
        lifecycleHandlers.current?.receiveDeletion(receipt);
    };
    lifecycleChannel.current = channel;
    return () => {
      lifecycleChannel.current = null;
      channel.close();
    };
  }, [session]);
  async function exportMemories() {
    setExporting(true);
    setExportError("");
    try {
      const exported = await api<MemoryExportDocument>(
        "/api/export",
        undefined,
        30000,
      );
      if (
        exported.schemaVersion !== "monolith.memory-export.v1" ||
        exported.complete !== true
      )
        throw new Error(
          "Export was incomplete. No file was created; please retry.",
        );
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(exported, null, 2)], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "monolith-memories-v1.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setExportError((e as Error).message);
    } finally {
      setExporting(false);
    }
  }
  function openCapture(id: string) {
    location.hash = "capture/" + id;
  }
  const date = (value: string) =>
    new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  return (
    <div className="shell">
      <header>
        <a className="wordmark" href="/" aria-label="Monolith home">
          <span className="monolith-mark" />
          MONOLITH<span className="edition"> / 01</span>
        </a>
        <div className="header-actions">
          {session?.mode === "development" && (
            <span className="dev-label">Local development</span>
          )}
          <button
            className="saved-button"
            disabled={!session}
            onClick={() => void loadList("")}
          >
            <Icon name="archive" />
            <span>Saved thoughts</span>
          </button>
        </div>
      </header>
      <main>
        <section className="home" aria-labelledby="home-title">
          <div className="intro">
            <p className="eyebrow">A PLACE FOR WHAT STAYS WITH YOU</p>
            <h1 id="home-title">
              Nothing lost.
              <br />
              <span>Everything, yours.</span>
            </h1>
            <p className="subheading">
              A thought. A moment. A little more of you.
            </p>
          </div>
          {loadingSession ? (
            <p className="session-message" role="status">
              Opening your memory…
            </p>
          ) : !session ? (
            <div className="session-message">
              <p role="alert">{sessionError}</p>
              <a href="/cdn-cgi/access/login">Sign in</a>
              <button className="text-button" onClick={() => void signIn()}>
                Try again
              </button>
            </div>
          ) : (
            <>
              <div className="capture-actions" aria-label="Capture a moment">
                {(["see", "speak", "write"] as const).map((action) => (
                  <button
                    key={action}
                    aria-label={action[0].toUpperCase() + action.slice(1)}
                    onClick={() => {
                      setNotice("");
                      setView(action);
                    }}
                    className={"capture-action " + action}
                  >
                    <span className="capture-symbol">
                      <Icon name={action} />
                    </span>
                    <span>{action[0].toUpperCase() + action.slice(1)}</span>
                    <span className="action-caption">
                      {action === "see"
                        ? "Keep a glimpse"
                        : action === "speak"
                          ? "Let it out"
                          : "Leave a thought"}
                    </span>
                  </button>
                ))}
              </div>
              <form
                className="question-field"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (modelMode === "disabled") void loadList(question.trim());
                  else void loadRecall(question.trim());
                }}
              >
                <input
                  aria-label="Ask Monolith"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  maxLength={500}
                  placeholder="What would you like to remember?"
                />
                <button
                  aria-label={
                    modelMode === "disabled"
                      ? "Search your captures"
                      : "Recall your memories"
                  }
                  title={
                    modelMode === "disabled"
                      ? "Search your captures"
                      : "Recall your memories"
                  }
                >
                  <Icon name="arrow" />
                </button>
              </form>
              <p className="retrieval-hint">
                {modelMode === "fixture"
                  ? "Deterministic fixture mode"
                  : modelMode === "remote"
                    ? "Recall with source evidence. Interpretations stay yours to review."
                    : "Search your saved words. Memory processing is not configured."}
              </p>
              {queueNotice(queue) && (
                <p className="retrieval-hint" role="status">
                  {queueNotice(queue)}
                </p>
              )}
            </>
          )}
          <p role="status" aria-live="polite" className="save-notice">
            {notice}
          </p>
        </section>
      </main>
      <footer>
        <span>YOUR LIFE, IN YOUR KEEPING.</span>
        <span className="privacy-note">
          <i />
          Private by design
        </span>
      </footer>
      {view && (
        <Modal
          title={
            view === "write"
              ? "Leave a thought"
              : view === "list"
                ? search
                  ? "Find a thought"
                  : "Saved thoughts"
                : view === "recall"
                  ? "Remembered, with evidence"
                  : view === "detail"
                    ? "The original"
                    : view === "see"
                      ? "Keep a glimpse"
                      : "Let it out"
          }
          close={close}
        >
          {view === "recall" && recallResult && (
            <RecallPanel result={recallResult} onOpen={openCapture} />
          )}
          {view === "recall" && !reading && !recallResult && !readError && (
            <p className="small-note">
              Your memories changed. Ask again for current evidence.
            </p>
          )}
          {view === "write" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <p className="dialog-description">
                It doesn’t need to be finished. Just worth keeping.
              </p>
              <label className="sr-only" htmlFor="thought">
                Your thought
              </label>
              <textarea
                ref={textarea}
                autoFocus
                data-initial-focus
                id="thought"
                placeholder="What’s on your mind?"
                value={draft.originalText}
                readOnly={saving || draft.pending}
                maxLength={10000}
                onChange={(e) => updateDraft(editDraft(draft, e.target.value))}
              />
              {!storageOk && (
                <p role="alert" className="error">
                  Browser draft storage is unavailable. Keep this page open
                  until saved.
                </p>
              )}
              {saveError && (
                <p className="error" role="alert">
                  {saveError}
                </p>
              )}
              {saveConflict && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    updateDraft({
                      ...draft,
                      idempotencyKey: crypto.randomUUID(),
                      pending: false,
                    });
                    setSaveConflict(false);
                    setSaveError("");
                  }}
                >
                  Keep as a new thought
                </button>
              )}
              {draft.pending && !saving && (
                <p className="small-note">
                  Retry to confirm this submission before editing. This prevents
                  duplicate thoughts.
                </p>
              )}
              <div className="composer-footer">
                <span>
                  {draft.originalText.length.toLocaleString()} / 10,000
                  <span className="draft-note">
                    {storageOk ? " · Draft kept on this device" : ""}
                  </span>
                </span>
                <button
                  className="primary-button"
                  disabled={saving || !draft.originalText.trim()}
                >
                  {saving ? "Saving…" : "Save thought"}
                  <Icon name="arrow" />
                </button>
              </div>
              {saveError.includes("Sign in") && (
                <a className="login-link" href="/cdn-cgi/access/login">
                  Sign in again
                </a>
              )}
            </form>
          )}
          {(view === "see" || view === "speak") && (
            <div className="unavailable">
              <Icon name={view} />
              <p>
                {view === "see"
                  ? "Image capture is not available yet."
                  : "Audio capture is not available yet."}
              </p>
              <p className="dialog-description">
                For now, leave it in words. Your original text is saved exactly
                as you write it.
              </p>
              <button
                className="primary-button"
                onClick={() => setView("write")}
              >
                Write a thought
                <Icon name="arrow" />
              </button>
            </div>
          )}
          {view === "list" && (
            <>
              <p className="dialog-description">
                {search ? `Matching “${search}”` : "Small things, safely kept."}
              </p>
              <button
                className="text-button"
                disabled={exporting}
                onClick={() => void exportMemories()}
              >
                {exporting ? "Preparing export…" : "Export my memories"}
              </button>
              {exportError && (
                <p className="error" role="alert">
                  {exportError}
                </p>
              )}
              <p className="basic-label">Basic text search</p>
              <p className="small-note">
                Literal word matching, without AI answers or inferred
                connections.
              </p>
              {list.captures.length > 0 && (
                <ol className="capture-list">
                  {list.captures.map((item) => (
                    <li key={item.id}>
                      <button onClick={() => openCapture(item.id)}>
                        <span className="capture-preview">
                          {item.originalText}
                        </span>
                        <time dateTime={item.capturedAt}>
                          {date(item.capturedAt)}
                        </time>
                        <Icon name="arrow" />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {!reading && !readError && list.captures.length === 0 && (
                <div className="empty-state">
                  <p>
                    {search
                      ? "No matching thoughts."
                      : "Your first thought belongs here."}
                  </p>
                  <span>
                    {search
                      ? "Try a word you remember using."
                      : "Write something you’d like to return to."}
                  </span>
                </div>
              )}
              {list.nextCursor && !reading && (
                <button
                  className="text-button"
                  onClick={() => void loadList(search, true)}
                >
                  Load more
                </button>
              )}
            </>
          )}
          {view === "detail" && capture && (
            <>
              <p className="basic-label">TEXT CAPTURE · ORIGINAL SOURCE</p>
              <div className="original-text" data-testid="original-text">
                {capture.originalText}
              </div>
              <dl className="source-meta">
                <div>
                  <dt>Captured</dt>
                  <dd>
                    <time dateTime={capture.capturedAt}>
                      {date(capture.capturedAt)}
                    </time>
                  </dd>
                </div>
                <div>
                  <dt>Saved</dt>
                  <dd>
                    <time dateTime={capture.createdAt}>
                      {date(capture.createdAt)}
                    </time>
                  </dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>Written in Monolith</dd>
                </div>
                <div>
                  <dt>Processing</dt>
                  <dd>
                    {modelMode === "disabled"
                      ? "Original stored · processing disabled"
                      : "Original retained · interpretations below"}
                  </dd>
                </div>
              </dl>
              <SourceMemoryPanel
                key={capture.id + ":" + intelligenceRevision}
                captureId={capture.id}
                onChanged={() => sourceChanged(capture.id, true, false)}
                mode={modelMode}
                revision={intelligenceRevision}
              />
              <MemoryControls
                key={capture.id}
                captureId={capture.id}
                onDeleted={deleted}
                onState={onLifecycleState}
                onCorrected={() => sourceChanged(capture.id, true)}
              />
            </>
          )}
          {reading &&
            (view === "list" || view === "detail" || view === "recall") && (
              <p role="status" className="small-note">
                Opening your thoughts…
              </p>
            )}
          {readError && (
            <div className="error" role="alert">
              {readError}
              <button
                className="text-button"
                onClick={() =>
                  view === "detail"
                    ? void loadDetail(location.hash.slice(9))
                    : view === "recall"
                      ? void loadRecall(question.trim())
                      : void loadList(search)
                }
              >
                Try again
              </button>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
