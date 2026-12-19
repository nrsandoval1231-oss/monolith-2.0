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
  NoteRevision,
  NoteRelationshipPassage,
} from "@monolith/contracts";
const SourcesPanel = lazy(() =>
  import("./SourcesPanel").then((m) => ({ default: m.SourcesPanel })),
);
import { GithubCitation } from "./GithubCitation";
import { RememberPage } from "./RememberPage";
const ExplorePage = lazy(() => import("./ExplorePage"));
import { Brand } from "./Brand";
import { LinkArrow } from "./LinkArrow";
import { SourceMemoryPanel } from "./SourceMemoryPanel";
import { MemoryControls } from "./MemoryControls";
import { api } from "./api";
import { Notebook, NoteHistory, deleteNotebookDrafts } from "./Notebook";
import { notifyRecallSourceChanged } from "./ContextualRecall";
import { CollectionFilter } from "./Organization";
import { relationshipPassagePath } from "./NoteRelationships";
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
  const [view, setView] = useState<"list" | "detail" | "sources" | null>(
    new URLSearchParams(window.location.search).has("github")
      ? "sources"
      : null,
  );
  const homeCheckpoint = useRef<(() => boolean) | null>(null);
  const detailCheckpoint = useRef<(() => boolean) | null>(null);
  const returnToList = useRef(false);
  const listInvalidated = useRef(false);
  const [passage, setPassage] = useState<{
    version: number;
    start: number;
    end: number;
  } | null>(null);
  const [citedRevision, setCitedRevision] = useState<NoteRevision | null>(null);
  const citedPassage = useRef<HTMLElement | null>(null);
  const focusRelationshipPassage = useRef<string | null>(null);
  useEffect(() => {
    if (citedRevision && focusRelationshipPassage.current === location.hash) {
      focusRelationshipPassage.current = null;
      citedPassage.current?.focus();
    }
  }, [citedRevision]);
  const [notice, setNotice] = useState("");
  const [modelMode, setModelMode] = useState<ModelMode>("disabled");
  const [modelUnavailable, setModelUnavailable] = useState(false);
  const [queue, setQueue] = useState<QueueHealth | null>(null);
  const [intelligenceRevision, setIntelligenceRevision] = useState(0);
  const [sourcePanelRevision, setSourcePanelRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [collection, setCollection] = useState<string | null>(null);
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
  const readSequence = useRef(0);
  const recentSequence = useRef(0);
  const lifecycleChannel = useRef<BroadcastChannel | null>(null);
  const lifecycleHandlers = useRef<{
    sourceChanged: (
      captureId: string,
      publish?: boolean,
      refreshLocal?: boolean,
      localSave?: boolean,
    ) => void;
    receiveDeletion: (receipt: DeletionReceipt) => void;
  } | null>(null);
  async function signIn() {
    setLoadingSession(true);
    setSessionError("");
    try {
      const s = await api<Session>("/api/session");
      setSession(s);
      setLoadingSession(false);
      try {
        const status = await api<IntelligenceStatus>(
          "/api/intelligence/status",
        );
        setModelMode(status.mode);
        setModelUnavailable(false);
        setQueue(status.queue ?? null);
      } catch {
        setModelMode("disabled");
        setModelUnavailable(true);
        setQueue(null);
      }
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
    const warn = (event: BeforeUnloadEvent) => {
      if (navigation.current.dirty || navigation.current.busy) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  async function loadDetail(route: string) {
    const [id, version, start, end] = route.split("/");
    const cite =
      version === undefined
        ? null
        : { version: Number(version), start: Number(start), end: Number(end) };
    setPassage(cite);
    setCitedRevision(null);
    detailCheckpoint.current = null;
    const seq = ++readSequence.current;
    setView("detail");
    setReading(true);
    setReadError("");
    setCapture(null);
    try {
      const result = await api<{ capture: Capture }>(
        "/api/captures/" + encodeURIComponent(id),
      );
      const revision = cite
        ? await api<{ revision: NoteRevision }>(
            `/api/captures/${id}/revisions/${cite.version}`,
          )
        : null;
      if (seq === readSequence.current) {
        setCapture(result.capture);
        setCitedRevision(revision?.revision ?? null);
      }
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
        active.captureId !== match?.[1]?.split("/")[0] &&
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
      if (
        active.captureId &&
        active.captureId !== match?.[1]?.split("/")[0] &&
        detailCheckpoint.current?.() === false
      ) {
        history.replaceState(
          null,
          "",
          location.pathname + location.search + "#capture/" + active.captureId,
        );
        return;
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
  async function loadList(
    q: string,
    more = false,
    filter: string | null = null,
  ) {
    const seq = ++readSequence.current;
    setView("list");
    setReading(true);
    setReadError("");
    setSearch(q);
    setCollection(filter);
    if (!more)
      setList({ captures: [], retrieval: "basic-keyword", nextCursor: null });
    const params = new URLSearchParams({ q });
    if (filter) params.set("collection", filter);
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
  function close() {
    if (
      lifecycleBusy ||
      (view === "detail" && detailCheckpoint.current?.() === false)
    )
      return false;
    if (
      lifecycleDirty &&
      !window.confirm("Discard this unsaved interpretation?")
    )
      return false;
    ++readSequence.current;
    if (view === "detail" && returnToList.current) {
      if (listInvalidated.current) void loadList(search, false, collection);
      else setView("list");
    } else setView(null);
    listInvalidated.current = false;
    returnToList.current = false;
    setReadError("");
    if (location.hash)
      history.replaceState(null, "", location.pathname + location.search);
    return true;
  }
  function organizationChanged() {
    ++recentSequence.current;
    setRecentRevision((n) => n + 1);
    if (view === "list") void loadList(search, false, collection);
    if (returnToList.current) listInvalidated.current = true;
  }
  function sourceChanged(
    captureId: string,
    publish = false,
    refreshLocal = true,
    localSave = false,
  ) {
    notifyRecallSourceChanged(captureId, localSave);
    setIntelligenceRevision((n) => n + 1);
    if (refreshLocal) setSourcePanelRevision((n) => n + 1);
    organizationChanged();
    if (publish)
      postLifecycle({
        type: "source_changed",
        captureId,
        sender: lifecycleSender.current,
      });
  }
  function relationshipsChanged(captureId: string) {
    notifyRecallSourceChanged(captureId);
    setIntelligenceRevision((n) => n + 1);
    setSourcePanelRevision((n) => n + 1);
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
    ++recentSequence.current;
    setRecent((current) =>
      current.filter((item) => item.id !== receipt.captureId),
    );
    setRecentRevision((n) => n + 1);
    if (!session) return;
    setIntelligenceRevision((n) => n + 1);
    setSourcePanelRevision((n) => n + 1);
    deleteNotebookDrafts(session.id, receipt);
    window.dispatchEvent(
      new CustomEvent("monolith:note-deleted", { detail: receipt }),
    );
    setList((previous) => ({
      ...previous,
      captures: previous.captures.filter((x) => x.id !== receipt.captureId),
    }));
    // Invalidate all reads begun before this deletion notification, including
    // details not yet loaded and list snapshots that still contain the source.
    ++readSequence.current;
    setReading(false);
    if (returnToList.current) listInvalidated.current = true;
    const selected = location.hash.split("/")[1] === receipt.captureId;
    setCapture((current) =>
      current?.id === receipt.captureId ? null : current,
    );
    if (view === "detail" && selected) {
      setView(null);
      setLifecycleDirty(false);
      setLifecycleBusy(false);
      history.replaceState(null, "", location.pathname + location.search);
    } else if (view === "list") void loadList(search, false, collection);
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
    const sequence = ++recentSequence.current;
    setRecentLoading(true);
    void api<CaptureList>("/api/captures?q=")
      .then((result) => {
        if (sequence === recentSequence.current) {
          setRecent(result.captures.slice(0, 3));
          setRecentError("");
        }
      })
      .catch(() => {
        if (sequence === recentSequence.current)
          setRecentError("Recent memories could not be loaded.");
      })
      .finally(() => {
        if (sequence === recentSequence.current) setRecentLoading(false);
      });
    return () => {
      ++recentSequence.current;
    };
  }, [session, recentRevision]);
  function navigate(next: "home" | "remember" | "explore") {
    if (next !== "home" && !session) return;
    if (homeCheckpoint.current?.() === false || !close()) return;
    setView(null);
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
  function openCapture(
    id: string,
    citation?: { version: number; start: number; end: number },
  ) {
    if (homeCheckpoint.current?.() === false) return;
    returnToList.current = view === "list";
    listInvalidated.current = false;
    location.hash =
      "capture/" +
      id +
      (citation
        ? `/${citation.version}/${citation.start}/${citation.end}`
        : "");
  }
  function openRelationshipPassage(source: NoteRelationshipPassage) {
    const hash = relationshipPassagePath(source);
    if (hash === location.hash) {
      citedPassage.current?.focus();
      return;
    }
    if (
      view === "detail" &&
      capture?.id === source.captureId &&
      (lifecycleBusy ||
        (lifecycleDirty &&
          !window.confirm("Discard this unsaved interpretation?")))
    )
      return;
    openCapture(source.captureId, {
      version: source.noteVersion,
      start: source.spanStart,
      end: source.spanEnd,
    });
    if (location.hash === hash) focusRelationshipPassage.current = hash;
  }
  const date = (value: string) =>
    new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  return (
    <div className="shell">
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
            aria-label="All notes"
            disabled={!session}
            onClick={() => void loadList("")}
          >
            <Icon name="archive" />
            <span>All notes</span>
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
        {(session || page === "home") && (
          <section
            hidden={page !== "home"}
            className="home notebook-home"
            aria-labelledby="home-title"
          >
            <h1 id="home-title">What’s on your mind?</h1>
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
                <Notebook
                  key={session.id}
                  session={session}
                  checkpoint={page !== "home" || !!view}
                  onCheckpoint={(checkpoint) => {
                    homeCheckpoint.current = checkpoint;
                  }}
                  onSaved={(id) =>
                    lifecycleHandlers.current?.sourceChanged(
                      id,
                      true,
                      true,
                      true,
                    )
                  }
                  contextualRecallEnabled={modelMode !== "disabled"}
                  organizationRevision={intelligenceRevision}
                  onOrganizationChanged={organizationChanged}
                  onOpenRelatedPassage={openRelationshipPassage}
                  onRelationshipsChanged={relationshipsChanged}
                  onDeletedDraft={() => {
                    setRecentRevision((n) => n + 1);
                    setIntelligenceRevision((n) => n + 1);
                  }}
                />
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
                    <h2 id="recent-title">Recent notes</h2>
                    <button
                      className="text-button"
                      onClick={() => void loadList("")}
                    >
                      View all <LinkArrow />
                    </button>
                  </div>
                  {recentLoading && recent.length === 0 ? (
                    <p className="small-note" aria-live="polite">
                      Loading recent notes…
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
                            {item.title ??
                              (item.currentText ?? item.originalText)
                                .trim()
                                .split("\n")[0]}
                          </span>
                          <span className="recent-preview">
                            {(item.currentText ?? item.originalText)
                              .trim()
                              .split("\n")
                              .slice(item.title ? 0 : 1)
                              .join("\n")
                              .trim()}
                          </span>
                          <time dateTime={item.updatedAt ?? item.createdAt}>
                            {date(item.updatedAt ?? item.createdAt)}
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
              unavailable={modelUnavailable}
              onKeyword={(value) => void loadList(value)}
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
              : view === "list"
                ? "All notes"
                : "Note"
          }
          close={close}
        >
          {view === "sources" && (
            <Suspense fallback={<p>Loading sources…</p>}>
              <SourcesPanel onOpen={openCapture} />
            </Suspense>
          )}
          {view === "list" && (
            <>
              <form
                className="notes-search"
                onSubmit={(event) => {
                  event.preventDefault();
                  void loadList(
                    String(
                      new FormData(event.currentTarget).get("q") ?? "",
                    ).trim(),
                    false,
                    collection,
                  );
                }}
              >
                <input
                  aria-label="Search notes"
                  name="q"
                  defaultValue={search}
                  placeholder="Search notes…"
                  maxLength={500}
                />
                <button className="text-button">Search</button>
              </form>
              <CollectionFilter
                value={collection}
                onChange={(filter) => void loadList(search, false, filter)}
                revision={recentRevision}
              />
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
              {list.captures.length > 0 && (
                <ol className="capture-list">
                  {list.captures.map((item) => (
                    <li key={item.id}>
                      <button onClick={() => openCapture(item.id)}>
                        {item.title && (
                          <strong className="recent-title">{item.title}</strong>
                        )}
                        <span className="capture-preview">
                          {item.currentText ?? item.originalText}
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
                      : collection
                        ? "No notes in this collection."
                        : "Your first thought belongs here."}
                  </p>
                  <span>
                    {search
                      ? "Try a word you remember using."
                      : collection
                        ? "Choose another collection or return to all notes."
                        : "Write something you’d like to return to."}
                  </span>
                </div>
              )}
              {list.nextCursor && !reading && (
                <button
                  className="text-button"
                  onClick={() => void loadList(search, true, collection)}
                >
                  Load more
                </button>
              )}
            </>
          )}
          {view === "detail" && capture && (
            <>
              {session && capture.source === "web" ? (
                <Notebook
                  key={capture.id}
                  session={session}
                  capture={capture}
                  checkpoint={false}
                  onCheckpoint={(checkpoint) => {
                    detailCheckpoint.current = checkpoint;
                  }}
                  onSaved={(id) =>
                    lifecycleHandlers.current?.sourceChanged(
                      id,
                      true,
                      true,
                      true,
                    )
                  }
                  contextualRecallEnabled={modelMode !== "disabled"}
                  organizationRevision={intelligenceRevision}
                  onOrganizationChanged={organizationChanged}
                  onOpenRelatedPassage={openRelationshipPassage}
                  onRelationshipsChanged={relationshipsChanged}
                  onDeletedDraft={() => {
                    setCapture(null);
                    setView(null);
                    history.replaceState(
                      null,
                      "",
                      location.pathname + location.search,
                    );
                  }}
                />
              ) : (
                <div className="original-text">
                  {capture.currentText ?? capture.originalText}
                </div>
              )}
              {capture.github && <GithubCitation source={capture.github} />}
              {citedRevision && passage && (
                <section
                  aria-label="Cited passage"
                  tabIndex={-1}
                  ref={citedPassage}
                >
                  <h3>
                    {citedRevision.version === 0
                      ? "First version"
                      : `Cited revision ${citedRevision.version}`}
                  </h3>
                  {citedRevision.version !== (capture.noteVersion ?? 0) && (
                    <p className="small-note">Earlier saved revision</p>
                  )}
                  <div className="original-text">
                    {Array.from(citedRevision.text)
                      .slice(0, passage.start)
                      .join("")}
                    <mark>
                      {Array.from(citedRevision.text)
                        .slice(passage.start, passage.end)
                        .join("")}
                    </mark>
                    {Array.from(citedRevision.text).slice(passage.end).join("")}
                  </div>
                </section>
              )}
              {capture.source !== "web" && <NoteHistory capture={capture} />}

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
                  <dt>First saved</dt>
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
          {reading && (view === "list" || view === "detail") && (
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
                    : void loadList(search, false, collection)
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
