import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import type {
  Capture,
  CaptureList,
  Session,
  DeletionReceipt,
  MemoryExportDocument,
  IntelligenceStatus,
  ModelMode,
  QueueHealth,
  RecallResponse,
} from "@monolith/contracts";
const SourcesPanel = lazy(() =>
  import("./SourcesPanel").then((m) => ({ default: m.SourcesPanel })),
);
import { GithubCitation } from "./GithubCitation";
import { RememberPage } from "./RememberPage";
const ExplorePage = lazy(() => import("./ExplorePage"));
import { Brand } from "./Brand";
import { LinkArrow } from "./LinkArrow";
import { Atmosphere } from "./Atmosphere";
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
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/sora/400.css";
import "@fontsource/sora/500.css";
import "@fontsource/sora/600.css";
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
  const [mobileHome, setMobileHome] = useState(
    () => window.matchMedia("(max-width: 650px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(max-width: 650px)");
    const update = () => setMobileHome(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const [focusIds, setFocusIds] = useState<string[]>([]);
  const lifecycleSender = useRef(crypto.randomUUID());
  const [initialQuestion, setInitialQuestion] = useState("");
  const [page, setPage] = useState<"home" | "remember" | "explore">("home");
  const [recent, setRecent] = useState<Capture[]>([]);
  const [recentError, setRecentError] = useState("");
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentRevision, setRecentRevision] = useState(0);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [sessionEnded, setSessionEnded] = useState(false);
  useEffect(() => {
    const ended = () => setSessionEnded(true);
    const restored = () => setSessionEnded(false);
    window.addEventListener("monolith:session-ended", ended);
    window.addEventListener("monolith:session-restored", restored);
    return () => {
      window.removeEventListener("monolith:session-ended", ended);
      window.removeEventListener("monolith:session-restored", restored);
    };
  }, []);
  const [loadingSession, setLoadingSession] = useState(true);
  const initialSignInStarted = useRef(false);
  const [draft, setDraft] = useState<Draft>(newDraft);
  const [storageOk, setStorageOk] = useState(true);
  const [view, setView] = useState<
    | "write"
    | "see"
    | "speak"
    | "file"
    | "list"
    | "detail"
    | "recall"
    | "sources"
    | null
  >(
    new URLSearchParams(window.location.search).has("github")
      ? "sources"
      : null,
  );
  const [saveError, setSaveError] = useState("");
  const [saveConflict, setSaveConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [question, setQuestion] = useState("");
  const [modelMode, setModelMode] = useState<ModelMode>("disabled");
  const [queue, setQueue] = useState<QueueHealth | null>(null);
  const [recallResult, setRecallResult] = useState<RecallResponse | null>(null);
  const [intelligenceRevision, setIntelligenceRevision] = useState(0);
  const [sourcePanelRevision, setSourcePanelRevision] = useState(0);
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
    if (initialSignInStarted.current) return;
    initialSignInStarted.current = true;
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
      setRecentRevision((n) => n + 1);
      setIntelligenceRevision((n) => n + 1);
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
    if (saving || lifecycleBusy) return false;
    if (
      lifecycleDirty &&
      !window.confirm("Discard this unsaved interpretation?")
    )
      return false;
    ++readSequence.current;
    setView(null);
    setReadError("");
    if (location.hash)
      history.replaceState(null, "", location.pathname + location.search);
    return true;
  }
  function sourceChanged(
    captureId: string,
    publish = false,
    refreshLocal = true,
  ) {
    setIntelligenceRevision((n) => n + 1);
    if (refreshLocal) setSourcePanelRevision((n) => n + 1);
    if (view === "recall") {
      ++readSequence.current;
      setRecallResult(null);
      setReading(false);
      setReadError("");
    }
    if (publish)
      postLifecycle({
        type: "source_changed",
        captureId,
        sender: lifecycleSender.current,
      });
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
    setRecent((current) =>
      current.filter((item) => item.id !== receipt.captureId),
    );
    setRecentRevision((n) => n + 1);
    if (!session) return;
    setIntelligenceRevision((n) => n + 1);
    setSourcePanelRevision((n) => n + 1);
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
      if (e.data?.sender === lifecycleSender.current) return;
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
  useEffect(() => {
    if (!session) return;
    let active = true;
    setRecentLoading(true);
    void api<CaptureList>("/api/captures?q=")
      .then((result) => {
        if (active) {
          setRecent(result.captures.slice(0, 3));
          setRecentError("");
        }
      })
      .catch(() => {
        if (active) setRecentError("Recent memories could not be loaded.");
      })
      .finally(() => {
        if (active) setRecentLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, recentRevision]);
  function navigate(next: "home" | "remember" | "explore") {
    if (next !== "home" && !session) return;
    if (!close()) return;
    setPage(next);
  }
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
  const captureModes = [
    { label: "Speak", view: "speak", icon: "speak" },
    { label: "Write", view: "write", icon: "write" },
    { label: "Capture", view: "see", icon: "see" },
    { label: "Add File", view: "file", icon: "archive" },
  ] as const;
  const homeComposer = (
    <form
      key="home-composer"
      className="home-composer"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="sr-only" htmlFor="home-thought">
        Capture a thought
      </label>
      <Icon name="write" />
      <textarea
        rows={1}
        id="home-thought"
        placeholder="Capture a thought, decision, or experience…"
        value={draft.originalText}
        readOnly={saving || draft.pending}
        maxLength={10000}
        onChange={(event) => updateDraft(editDraft(draft, event.target.value))}
      />
      <button
        className="home-save"
        aria-label="Save capture"
        disabled={saving || !draft.originalText.trim()}
      >
        <Icon name="arrow" />
      </button>
    </form>
  );
  const captureActions = (
    <div
      key="capture-actions"
      className="capture-actions"
      aria-label="Capture a moment"
    >
      {(mobileHome
        ? [captureModes[2], captureModes[0], captureModes[1], captureModes[3]]
        : captureModes
      ).map((action) => (
        <button
          key={action.label}
          className={"capture-action capture-" + action.view}
          aria-label={action.label}
          onClick={() => {
            setNotice("");
            setView(action.view);
          }}
        >
          <Icon name={action.icon} />
          <span>{action.label}</span>
        </button>
      ))}
    </div>
  );
  return (
    <div className="shell">
      <Atmosphere />
      <header
        className={"app-header" + (page === "home" ? " home-header" : "")}
        aria-hidden={!!view}
      >
        <a
          className="wordmark"
          href="/"
          aria-label="Monolith home"
          onClick={(event) => {
            event.preventDefault();
            navigate("home");
          }}
        >
          <Brand />
        </a>
        <nav className="desktop-nav" aria-label="Main navigation">
          {(["home", "remember", "explore"] as const).map((item) => (
            <button
              key={item}
              aria-current={page === item ? "page" : undefined}
              disabled={item !== "home" && !session}
              onClick={() => navigate(item)}
            >
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </nav>
        <div className="header-actions">
          {session?.mode === "development" && (
            <span className="dev-label">Local development</span>
          )}
          <button
            className="saved-button"
            aria-label="Saved thoughts"
            disabled={!session}
            onClick={() => void loadList("")}
          >
            <Icon name="archive" />
            <span>Saved thoughts</span>
          </button>
        </div>
      </header>
      {sessionEnded && (
        <p className="session-banner" role="status">
          Your session has ended. Your draft is kept here.{" "}
          <a href="/cdn-cgi/access/login" target="_blank" rel="noopener">
            Sign in
          </a>{" "}
          in a new tab, then try again.
        </p>
      )}
      <main className={"app-main page-" + page} aria-hidden={!!view}>
        {page === "home" && (
          <section className="home" aria-labelledby="home-title">
            <div className="hero-brand">
              <Brand hero />
            </div>
            <div className="intro">
              <p className="greeting">
                {new Date().getHours() < 12
                  ? "Good morning."
                  : new Date().getHours() < 18
                    ? "Good afternoon."
                    : "Good evening."}
              </p>
              <h1 id="home-title">WHAT’S ON YOUR MIND?</h1>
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
                {mobileHome
                  ? [captureActions, homeComposer]
                  : [homeComposer, captureActions]}
                {!storageOk && view !== "write" && (
                  <p role="alert" className="error">
                    Browser draft storage is unavailable. Keep this page open
                    until saved.
                  </p>
                )}
                {saveError && view !== "write" && (
                  <p role="alert" className="error">
                    {saveError}{" "}
                    <button
                      className="text-button"
                      onClick={() => setView("write")}
                    >
                      Review draft
                    </button>
                  </p>
                )}
                {draft.pending && (
                  <p className="small-note">
                    Retry to confirm this submission before editing.
                  </p>
                )}
                <form
                  className="question-field home-recall"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (modelMode === "disabled")
                      void loadList(question.trim());
                    else void loadRecall(question.trim());
                  }}
                >
                  <input
                    aria-label="Ask Monolith"
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    maxLength={500}
                    placeholder="Ask something from your world…"
                  />
                  <button
                    aria-label={
                      modelMode === "disabled"
                        ? "Search your captures"
                        : "Recall your memories"
                    }
                  >
                    <Icon name="arrow" />
                  </button>
                </form>
                {modelMode === "fixture" && (
                  <p className="retrieval-hint">Deterministic fixture mode</p>
                )}
                {queueNotice(queue) && (
                  <p className="retrieval-hint" aria-live="polite">
                    {queueNotice(queue)}
                  </p>
                )}
                <section
                  className="recent-section"
                  aria-labelledby="recent-title"
                >
                  <div className="section-heading">
                    <h2 id="recent-title">Recent Memories</h2>
                    <button
                      className="text-button"
                      onClick={() => void loadList("")}
                    >
                      View all <LinkArrow />
                    </button>
                  </div>
                  {recentLoading && recent.length === 0 ? (
                    <p className="small-note" aria-live="polite">
                      Loading recent memories…
                    </p>
                  ) : recentError ? (
                    <p className="small-note">
                      {recentError}
                      <button
                        className="text-button"
                        onClick={() => setRecentRevision((n) => n + 1)}
                      >
                        Try again
                      </button>
                    </p>
                  ) : recent.length ? (
                    <div className="recent-grid">
                      {recent.map((item) => (
                        <button
                          className="recent-card"
                          key={item.id}
                          onClick={() => openCapture(item.id)}
                        >
                          <span className="recent-title">
                            {item.originalText.split(/(?<=[.!?])\s|\n/)[0]}
                          </span>
                          <span className="recent-preview">
                            {item.originalText
                              .slice(
                                item.originalText.split(/(?<=[.!?])\s|\n/)[0]
                                  .length,
                              )
                              .trim()}
                          </span>
                          <time dateTime={item.capturedAt}>
                            {date(item.capturedAt)}
                          </time>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="recent-empty">
                      Your world begins with a thought. Save something you'd
                      like to return to.
                    </p>
                  )}
                </section>
              </>
            )}
          </section>
        )}
        {session && (
          <div hidden={page !== "remember"}>
            <RememberPage
              revision={intelligenceRevision}
              mode={modelMode}
              onOpen={openCapture}
              initialQuestion={initialQuestion}
              onExplore={(ids: string[]) => {
                setFocusIds(ids);
                navigate("explore");
              }}
            />
          </div>
        )}
        {session && page === "explore" && (
          <Suspense fallback={<p role="status">Opening your connections…</p>}>
            <ExplorePage
              revision={intelligenceRevision}
              focusIds={focusIds}
              onOpen={openCapture}
              onAsk={(value) => {
                setInitialQuestion(value);
                navigate("remember");
              }}
            />
          </Suspense>
        )}
        <p role="status" aria-live="polite" className="save-notice">
          {notice}
        </p>
      </main>
      <footer aria-hidden={!!view}>
        <span>YOUR WORLD. CONNECTED.</span>
        <span className="privacy-note">
          <i />
          Private by design
        </span>
      </footer>
      <nav
        className="mobile-nav"
        aria-label="Mobile navigation"
        aria-hidden={!!view}
      >
        {(["home", "remember", "explore"] as const).map((item) => (
          <button
            key={item}
            aria-current={page === item ? "page" : undefined}
            disabled={item !== "home" && !session}
            onClick={() => navigate(item)}
          >
            <span aria-hidden="true">
              {item === "home" ? "⌂" : item === "remember" ? "◷" : "◎"}
            </span>
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </nav>
      {view && (
        <Modal
          title={
            view === "sources"
              ? "Sources"
              : view === "write"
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
                        : view === "file"
                          ? "Keep a file"
                          : "Let it out"
          }
          close={close}
        >
          {view === "sources" && (
            <Suspense fallback={<p>Loading sources…</p>}>
              <SourcesPanel onOpen={openCapture} />
            </Suspense>
          )}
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
          {(view === "see" || view === "speak" || view === "file") && (
            <div className="unavailable">
              <Icon name={view === "file" ? "archive" : view} />
              <p>
                {view === "see"
                  ? "Image capture is not available yet."
                  : view === "file"
                    ? "File capture is not available yet."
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
              <button
                className="text-button"
                onClick={() => setView("sources")}
              >
                Sources · GitHub
              </button>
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
              {capture.github && <GithubCitation source={capture.github} />}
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
                  <dd>
                    {capture.source === "github"
                      ? "Imported from GitHub"
                      : "Written in Monolith"}
                  </dd>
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
                key={capture.id + ":" + sourcePanelRevision}
                captureId={capture.id}
                onChanged={() => sourceChanged(capture.id, true, false)}
                mode={modelMode}
                revision={sourcePanelRevision}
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
