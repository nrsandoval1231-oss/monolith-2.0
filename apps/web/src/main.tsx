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
  IntelligenceStatus,
  ModelMode,
  QueueHealth,
  NoteRevision,
  NoteRelationshipPassage,
  Correction,
  CorrectionHistory,
} from "@monolith/contracts";
import type { PassageLocation } from "./connection-evidence";
const SourcesPanel = lazy(() =>
  import("./SourcesPanel").then((m) => ({ default: m.SourcesPanel })),
);
import { ExportDownloads, useExportStatus } from "./ExportDownloads";
import { GithubCitation } from "./GithubCitation";
import { RememberPage } from "./RememberPage";
const ExplorePage = lazy(() => import("./ExplorePage"));
import { Brand } from "./Brand";
import { LinkArrow } from "./LinkArrow";
import { SourceMemoryPanel } from "./SourceMemoryPanel";
import { MemoryControls } from "./MemoryControls";
import { api } from "./api";
import { matchingPassage } from "./excerpt";
import { Notebook, NoteHistory, deleteNotebookDrafts } from "./Notebook";
import { notifyRecallSourceChanged } from "./ContextualRecall";
import { CollectionFilter } from "./Organization";
import { relationshipPassagePath } from "./NoteRelationships";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/playfair-display/400.css";
import "@fontsource/playfair-display/400-italic.css";
import "@fontsource/playfair-display/500.css";
import "@monolith/ui/tokens.css";
import "./style.css";

type IconName =
  "arrow" | "close" | "archive" | "note" | "home" | "remember" | "explore";
function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    arrow: <path d="M7 16h18m-7-7 7 7-7 7" />,
    close: <path d="m9 9 14 14M23 9 9 23" />,
    archive: (
      <path d="M16 8c-4-3-8-3-12-2v19c4-1 8-1 12 2 4-3 8-3 12-2V6c-4-1-8-1-12 2Zm0 0v19" />
    ),
    note: (
      <path d="M9 3h10l6 6v20H7V5a2 2 0 0 1 2-2Zm10 0v7h6M11 16h10m-10 5h8" />
    ),
    home: <path d="m4 14 12-10 12 10v14h-9v-9h-6v9H4Z" />,
    remember: <path d="M22 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 8 8" />,
    explore: (
      <>
        <circle cx="16" cy="16" r="9" />
        <ellipse cx="16" cy="16" rx="14" ry="5" transform="rotate(-35 16 16)" />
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
    return queue.quotaCap === "total"
      ? "Total model usage limit reached; waiting thoughts stay queued until the limit is raised."
      : queue.quotaCap === "monthly"
        ? "Monthly model usage limit reached; waiting thoughts will retry when it resets."
        : "Daily model usage limit reached; waiting thoughts will retry tomorrow.";
  if (queue.waiting > 0 && queue.oldestWaitingSeconds > 600)
    return `${queue.waiting} ${queue.waiting === 1 ? "thought has" : "thoughts have"} waited over 10 minutes to process — the processor may be stopped or set to a different model.`;
  if (queue.failed > 0)
    return `${queue.failed} ${queue.failed === 1 ? "thought needs" : "thoughts need"} processing attention.`;
  if (queue.answerIndexFailed)
    return `${queue.answerIndexFailed} ${queue.answerIndexFailed === 1 ? "note is" : "notes are"} not ready for answers yet. Everything stays saved and searchable.`;
  return null;
}
const pageName = (page: string) => page[0].toUpperCase() + page.slice(1);
/** Offsets are Unicode code points, [start,end). */
function CitedText({
  text,
  start,
  end,
}: {
  text: string;
  start: number;
  end: number;
}) {
  const points = Array.from(text);
  return (
    <div className="original-text">
      {points.slice(0, start).join("")}
      <mark>{points.slice(start, end).join("")}</mark>
      {points.slice(end).join("")}
    </div>
  );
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
    start: number;
    end: number;
  } | null>(null);
  const [citedRevision, setCitedRevision] = useState<NoteRevision | null>(null);
  const [citedCorrection, setCitedCorrection] = useState<Correction | null>(
    null,
  );
  const citedPassage = useRef<HTMLElement | null>(null);
  const rememberReturn = useRef<{
    scroll: number;
    opener: HTMLElement | null;
  } | null>(null);
  useEffect(() => {
    if (!citedRevision && !citedCorrection) return;
    citedPassage.current?.focus({ preventScroll: true });
    citedPassage.current
      ?.querySelector("mark")
      ?.scrollIntoView({ block: "nearest" });
  }, [citedRevision, citedCorrection]);
  useEffect(() => {
    if (view || !rememberReturn.current) return;
    const saved = rememberReturn.current;
    rememberReturn.current = null;
    if (page !== "remember") return;
    const frame = requestAnimationFrame(() => {
      if (saved.opener?.isConnected)
        saved.opener.focus({ preventScroll: true });
      window.scrollTo(0, saved.scroll);
    });
    return () => cancelAnimationFrame(frame);
  }, [page, view]);
  const [notice, setNotice] = useState("");
  // Unfinished cleanup is something to act on: it waits to be dismissed.
  const [cleanupPending, setCleanupPending] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 10_000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const main = useRef<HTMLElement>(null);
  const shownPage = useRef<string>("home");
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
  const exportStatus = useExportStatus();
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
  // Processing moves on while the owner is away: read it again on their return.
  useEffect(() => {
    if (!session) return;
    let alive = true;
    const returned = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const status = await api<IntelligenceStatus>(
          "/api/intelligence/status",
        );
        if (!alive) return;
        setModelMode(status.mode);
        setModelUnavailable(false);
        setQueue(status.queue ?? null);
      } catch {
        // Keep what was last known; the next return reads again.
      }
    };
    window.addEventListener("focus", returned);
    document.addEventListener("visibilitychange", returned);
    return () => {
      alive = false;
      window.removeEventListener("focus", returned);
      document.removeEventListener("visibilitychange", returned);
    };
  }, [session]);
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
    const [id, source, start, end] = route.split("/");
    // The cited text is either a note revision or one of its corrections.
    const correctionId = source?.startsWith("correction-")
      ? source.slice("correction-".length)
      : null;
    const cite =
      source === undefined
        ? null
        : {
            version: correctionId ? null : Number(source),
            start: Number(start),
            end: Number(end),
          };
    setPassage(cite);
    setCitedRevision(null);
    setCitedCorrection(null);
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
      const revision =
        cite && !correctionId
          ? await api<{ revision: NoteRevision }>(
              `/api/captures/${id}/revisions/${cite.version}`,
            )
          : null;
      // Newest first, and an answer cites the latest one. If it cannot be
      // read the note still opens, with its corrections below.
      const correction = correctionId
        ? await api<CorrectionHistory>(`/api/captures/${id}/corrections`)
            .then(({ corrections }) =>
              corrections.find((item) => item.id === correctionId),
            )
            .catch(() => undefined)
        : undefined;
      if (seq === readSequence.current) {
        setCapture(result.capture);
        setCitedRevision(revision?.revision ?? null);
        setCitedCorrection(correction ?? null);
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
    if (receipt.objectCleanup === "pending") setCleanupPending(true);
    else setNotice("Thought deleted from active storage.");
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
    document.title =
      page === "home" ? "Monolith" : `${pageName(page)} · Monolith`;
    if (shownPage.current === page) return;
    shownPage.current = page;
    setNotice("");
    // Keyboard and screen-reader users continue from the new page.
    main.current?.focus({ preventScroll: true });
  }, [page]);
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
  function openCapture(id: string, citation?: PassageLocation) {
    if (homeCheckpoint.current?.() === false) return;
    if (page === "remember" && !view) {
      rememberReturn.current = {
        scroll: window.scrollY,
        opener:
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null,
      };
    }
    returnToList.current = view === "list";
    listInvalidated.current = false;
    location.hash =
      "capture/" +
      id +
      (citation
        ? `/${
            citation.correctionId
              ? "correction-" + citation.correctionId
              : citation.version
          }/${citation.start}/${citation.end}`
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
  }
  const date = (value: string) =>
    new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  const recentDate = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  });
  return (
    <div className="shell">
      <header className="app-header" aria-hidden={!!view}>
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
          <button
            className="saved-button"
            aria-label="All notes"
            title="All notes"
            disabled={!session}
            onClick={() => void loadList("")}
          >
            <Icon name="archive" />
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
      <main
        className={"app-main page-" + page}
        aria-hidden={!!view}
        aria-label={pageName(page)}
        tabIndex={-1}
        ref={main}
      >
        {(session || page === "home") && (
          <section
            hidden={page !== "home"}
            className="home notebook-home"
            aria-labelledby="home-title"
          >
            <h1 id="home-title" className="sr-only">
              Home
            </h1>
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
                    <h2 id="recent-title" aria-label="Recent notes">
                      Recents
                    </h2>
                    <button
                      className="text-button"
                      aria-label="View all notes"
                      onClick={() => void loadList("")}
                    >
                      All notes <LinkArrow />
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
                    <div className="recent-list">
                      {recent.map((item) => (
                        <button
                          className="recent-card"
                          key={item.id}
                          onClick={() => openCapture(item.id)}
                        >
                          <Icon name="note" />
                          <span className="recent-title">
                            {item.title ??
                              (item.currentText ?? item.originalText)
                                .trim()
                                .split("\n")[0]}
                          </span>
                          <time dateTime={item.updatedAt ?? item.createdAt}>
                            {recentDate.format(
                              new Date(item.updatedAt ?? item.createdAt),
                            )}
                          </time>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="small-note">No recent notes yet.</p>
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
          {cleanupPending
            ? "Thought deleted from active storage. Object cleanup is still pending."
            : notice}
        </p>
        {cleanupPending && (
          <button
            className="text-button"
            onClick={() => {
              setCleanupPending(false);
              setNotice("");
              main.current?.focus({ preventScroll: true });
            }}
          >
            Dismiss
          </button>
        )}
      </main>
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
            <Icon name={item} />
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
              <ExportDownloads {...exportStatus} />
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
                          {search
                            ? matchingPassage(
                                item.currentText ?? item.originalText,
                                search,
                              )
                            : (item.currentText ?? item.originalText)}
                        </span>
                        <time dateTime={item.updatedAt ?? item.createdAt}>
                          {date(item.updatedAt ?? item.createdAt)}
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
                        : "No notes yet."}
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
              {citedRevision && passage && (
                <section
                  className="cited-passage"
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
                  <CitedText text={citedRevision.text} {...passage} />
                </section>
              )}
              {citedCorrection && passage && (
                <section
                  className="cited-passage"
                  aria-label="Cited passage"
                  tabIndex={-1}
                  ref={citedPassage}
                >
                  <h3>Your correction</h3>
                  <CitedText text={citedCorrection.text} {...passage} />
                </section>
              )}
              {session && capture.source === "web" ? (
                <Notebook
                  key={`editor:${capture.id}`}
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
                key={`processing:${capture.id}:${sourcePanelRevision}`}
                captureId={capture.id}
                onChanged={() => sourceChanged(capture.id, true, false)}
                mode={modelMode}
                revision={sourcePanelRevision}
              />
              <MemoryControls
                key={`lifecycle:${capture.id}`}
                captureId={capture.id}
                onDeleted={deleted}
                onState={onLifecycleState}
                onCorrected={() => sourceChanged(capture.id, true)}
                revision={sourcePanelRevision}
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
