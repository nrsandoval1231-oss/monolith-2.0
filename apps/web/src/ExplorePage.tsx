import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Capture, GraphResponse } from "@monolith/contracts";
import { api, ApiError } from "./api";
import type { CameraPose } from "./ExploreScene";
import {
  readPlacement,
  savePlacement,
  universeSceneEnabled,
  type Placement,
} from "./explore-placement";
import "./explore.css";
import { connectionSummary, passageLocation } from "./connection-evidence";
import { LinkArrow } from "./LinkArrow";
import {
  mergeProjection,
  boundedFocusIds,
  connectedSources,
  passageLabel,
  projectionMatches,
  noteGraphNodes,
  noteGraphEdges,
  representativeMemory,
} from "./graph-layout";
const ClassicScene = lazy(() => import("./ExploreScene"));
const UniverseScene = lazy(() => import("./UniverseScene"));
class SceneBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
type ViewLocation = {
  cluster: string | null;
  selected: string | null;
  camera: CameraPose | null;
};
const date = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
});
function shownDate(value: string) {
  return date.format(new Date(value));
}
function noteTitle(capture: Capture) {
  return (
    capture.title ||
    (capture.currentText ?? capture.originalText)
      .trim()
      .split("\n")[0]
      .slice(0, 120) ||
    "Untitled note"
  );
}
function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </svg>
  );
}
// Keep the two passage buttons and rationale out of the DOM until requested.
// A large notebook can have thousands of evidence records in a single view.
function ConnectionDetails({
  status,
  title,
  render,
}: {
  status: string;
  title: string;
  render: () => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const detail = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    // Keep the trigger and the start of its evidence together in a short sheet.
    const row = detail.current?.closest("li");
    const panel = row?.closest("aside");
    if (
      open &&
      row &&
      panel &&
      row.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom
    )
      row.scrollIntoView({ block: "start" });
  }, [open]);
  return (
    <details
      ref={detail}
      className="explore-evidence"
      name="memory-inspection"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        aria-label={`${status} · Why connected to ${title}?`}
        title="Why are these connected?"
      >
        {status}
      </summary>
      {open && render()}
    </details>
  );
}

export default function ExplorePage({
  owner,
  dark,
  revision,
  focusIds,
  onOpen,
  onAsk,
}: {
  owner: string;
  dark: boolean;
  revision: number;
  focusIds: string[];
  onOpen: (
    captureId: string,
    citation?: { version: number; start: number; end: number },
  ) => void;
  onAsk: (question: string) => void;
}) {
  const [universe] = useState(() => universeSceneEnabled(location.search));
  const Scene = universe ? UniverseScene : ClassicScene;
  const [layout, setLayout] = useState(() => readPlacement(owner, universe));
  function applyLayout(next: Placement) {
    setLayout(next);
    if (!savePlacement(owner, next, universe))
      setFocusNotice("This browser could not save the arrangement.");
  }
  const [graph, setGraph] = useState<GraphResponse | null>(null),
    [overview, setOverview] = useState<GraphResponse | null>(null),
    [expanding, setExpanding] = useState(false),
    [expansionError, setExpansionError] = useState(""),
    [cluster, setCluster] = useState<string | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [preview, setPreview] = useState<string | null>(null),
    [trail, setTrail] = useState<ViewLocation[]>([]),
    [restoredCamera, setRestoredCamera] = useState<CameraPose | null>(null),
    [sourceRead, setSourceRead] = useState<{
      id: string;
      selection: string;
      revision: number;
      source?: Capture;
      error?: string;
    } | null>(null),
    [sourceRetry, setSourceRetry] = useState(0),
    [query, setQuery] = useState(""),
    [focus, setFocus] = useState(false),
    [suggest, setSuggest] = useState(false),
    [showLinks, setShowLinks] = useState(false),
    [cursor, setCursor] = useState(0),
    [list, setList] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [focusNotice, setFocusNotice] = useState(""),
    [retry, setRetry] = useState(0),
    [recenter, setRecenter] = useState(0),
    [reduced, setReduced] = useState(
      () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
    [zoom, setZoom] = useState(0),
    [localFocusIds, setLocalFocusIds] = useState<string[]>(() =>
      boundedFocusIds(focusIds),
    );
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  const overviewRevision = useRef<number | null>(null);
  const renderedRevision = useRef<number | null>(null);
  const cameraPose = useRef<CameraPose | null>(null);
  const beforePreview = useRef<CameraPose | null>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const readerHeading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const focusKey = localFocusIds.join(",");
  useEffect(() => {
    setLocalFocusIds(boundedFocusIds(focusIds));
    setFocusNotice("");
  }, [focusIds.join(",")]);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    setCluster(null);
    setSelected(null);
    setQuery("");
    setPreview(null);
    setTrail([]);
    setFocus(false);
    setShowLinks(false);
    setRestoredCamera(null);
    setSourceRead(null);
    cameraPose.current = null;
  }, [revision]);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setLoading(true);
    overviewRevision.current = null;
    // Keep same-revision GPU resources alive while changing projections. Disposing
    // a software WebGL canvas can block delivery of an already completed read.
    // Lifecycle revisions still remove all old source data before the next read.
    if (renderedRevision.current !== revision) {
      renderedRevision.current = null;
      setGraph(null);
    }
    setOverview(null);
    setSelected(null);
    setPreview(null);
    setTrail([]);
    setFocus(false);
    setShowLinks(false);
    setRestoredCamera(null);
    setError("");
    const params = new URLSearchParams({ scope: "universe" });
    if (localFocusIds.length > 1) params.set("ids", focusKey);
    else if (localFocusIds[0]) params.set("focus", localFocusIds[0]);
    fetch("/api/graph?" + params, {
      credentials: "same-origin",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      headers: { Accept: "application/json" },
    })
      .then(async (r) => {
        if (r.status === 404 && !r.redirected && localFocusIds.length) {
          if (current) {
            renderedRevision.current = null;
            overviewRevision.current = null;
            setGraph(null);
            setOverview(null);
            setSelected(null);
            setFocusNotice(
              "Some focused memories are no longer available. Showing your current world.",
            );
            setLocalFocusIds([]);
            setCluster(null);
            setSelected(null);
            setRecenter((value) => value + 1);
          }
          return null;
        }
        if (!r.ok || r.redirected)
          throw new Error(
            r.status === 401
              ? "Your session has ended. Sign in again."
              : "Your world could not be loaded. Please retry.",
          );
        return r.json() as Promise<GraphResponse>;
      })
      .then((g) => {
        if (current && g) {
          overviewRevision.current = revision;
          renderedRevision.current = revision;
          setGraph(g);
          setOverview(g);
        }
      })
      .catch((e) => {
        if (current && e.name !== "AbortError") {
          renderedRevision.current = null;
          overviewRevision.current = null;
          setGraph(null);
          setOverview(null);
          setSelected(null);
          setCluster(null);
          setError(
            e.name === "TimeoutError"
              ? "Your world took too long to load. Please retry."
              : e.message,
          );
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [revision, focusKey, retry]);
  useEffect(() => {
    setExpansionError("");
    setExpanding(false);
    if (!overview || overviewRevision.current !== revision) return;
    setGraph(overview);
    if (!cluster || !overview.bounds.truncated || overview.scope === "universe")
      return;
    const controller = new AbortController();
    let current = true;
    setExpanding(true);
    fetch("/api/graph?cluster=" + encodeURIComponent(cluster), {
      credentials: "same-origin",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok || response.redirected)
          throw new Error(
            "Could not expand this cluster. The overview remains available.",
          );
        return response.json() as Promise<GraphResponse>;
      })
      .then((expansion) => {
        if (current) setGraph(mergeProjection(overview, expansion, cluster));
      })
      .catch((error) => {
        if (current && error.name !== "AbortError")
          setExpansionError(
            "Could not expand this cluster. The overview remains available.",
          );
      })
      .finally(() => {
        if (current) setExpanding(false);
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [overview, cluster, revision]);
  const activeGraph = renderedRevision.current === revision ? graph : null;
  const nodes = activeGraph?.nodes ?? [];
  const captures = activeGraph?.captures ?? [];
  const matches = useMemo(
    () => projectionMatches({ nodes, captures }, query),
    [nodes, captures, query],
  );
  const node = nodes.find((entry) => entry.id === selected);
  const capture = captures.find((entry) => entry.id === selected);
  const sourceId = node?.evidence.captureId ?? capture?.id;
  // The graph omits noteVersion for first-revision evidence.
  const selectedVersion = node?.evidence.noteVersion ?? 0;
  const loadedSource =
    sourceRead?.id === sourceId &&
    sourceRead?.selection === selected &&
    sourceRead?.revision === revision
      ? sourceRead
      : null;
  const source = capture ?? loadedSource?.source;
  const body = source?.currentText ?? source?.originalText;
  const readerTitle = source && (source.title || node?.evidence.subject);
  const evidence = node?.evidence;
  const otherPassages = source
    ? nodes.filter(
        (entry) =>
          entry.evidence.captureId === sourceId && entry.id !== selected,
      )
    : [];
  const previous = trail.at(-1);
  const sameNote =
    !!source &&
    previous?.selected &&
    nodes.some(
      (entry) =>
        entry.id === previous.selected && entry.evidence.captureId === sourceId,
    );
  const related = useMemo(() => {
    if (!source || !sourceId || !activeGraph) return [];
    const entries = connectedSources(activeGraph, sourceId);
    const counts = new Map<string, number>();
    for (const { node } of entries) {
      const title = node.evidence.subject;
      counts.set(title, (counts.get(title) ?? 0) + 1);
    }
    return entries.map(({ node, edges }) => {
      const { subject, quote, kind } = node.evidence;
      const title =
        subject === evidence?.subject || (counts.get(subject) ?? 0) > 1
          ? passageLabel(subject, quote)
          : subject || kind;
      return { node, edges, title };
    });
  }, [source, sourceId, activeGraph, evidence?.subject]);
  const activeCluster = activeGraph?.clusters.find(
    (item) => item.id === cluster,
  );
  const previewNode = nodes.find((item) => item.id === preview);
  const previewCapture = captures.find((item) => item.id === preview);
  const previewTitle = previewCapture
    ? noteTitle(previewCapture)
    : previewNode?.evidence.subject || previewNode?.evidence.kind;

  const previewExcerpt =
    previewNode?.evidence.quote ??
    previewCapture?.currentText ??
    previewCapture?.originalText;

  useEffect(() => {
    if (preview) previewHeading.current?.focus({ preventScroll: true });
  }, [preview]);
  useEffect(() => {
    if (selected) readerHeading.current?.focus({ preventScroll: true });
  }, [selected]);

  useEffect(() => {
    if (!selected || !sourceId || capture) return;
    const controller = new AbortController();
    const scope = { id: sourceId, selection: selected, revision };
    function refreshProjection() {
      if (controller.signal.aborted) return;
      renderedRevision.current = null;
      overviewRevision.current = null;
      cameraPose.current = null;
      setGraph(null);
      setOverview(null);
      setSourceRead(null);
      setSelected(null);
      setCluster(null);
      setFocusNotice("The source changed. Showing your current notes.");
      setRetry((value) => value + 1);
    }
    setSourceRead(scope);
    void api<{ capture: Capture }>(
      `/api/captures/${encodeURIComponent(sourceId)}`,
      { signal: controller.signal },
    )
      .then(({ capture: current }) => {
        if (controller.signal.aborted) return;
        if (selectedVersion !== (current.noteVersion ?? 0)) {
          refreshProjection();
          return;
        }
        setSourceRead({ ...scope, source: current });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (
          cause instanceof ApiError &&
          [401, 403, 404, 410].includes(cause.status)
        ) {
          refreshProjection();
          return;
        }
        setSourceRead({
          ...scope,
          error: "The full note could not be loaded.",
        });
      });
    return () => controller.abort();
  }, [selected, sourceId, capture, revision, selectedVersion, sourceRetry]);

  function rememberLocation() {
    const location = {
      cluster,
      selected,
      camera: preview ? beforePreview.current : cameraPose.current,
    };
    setTrail((items) => [...items.slice(-19), location]);
    setRestoredCamera(null);
    setPreview(null);
  }
  function back() {
    if (!previous) return;
    setSourceRead(null);
    setTrail((items) => items.slice(0, -1));
    if (!previous.selected) setFocus(false);
    setCluster(previous.cluster);
    setSelected(previous.selected);
    setRestoredCamera(previous.camera);
    setPreview(null);
    if (!previous.selected) search.current?.focus({ preventScroll: true });
  }
  function openReader(id: string) {
    if (id === selected) return;
    setSourceRead(null);

    rememberLocation();
    if (list) cameraPose.current = null;
    setSelected(id);
  }
  function closeReader() {
    const firstReader = trail.findIndex((item) => !item.selected);
    const initial = trail[firstReader];
    setTrail((items) => (initial ? items.slice(0, firstReader) : []));
    setSelected(null);
    setFocus(false);
    if (initial) setCluster(initial.cluster);
    setRestoredCamera(initial?.camera ?? null);
    setPreview(null);
    search.current?.focus({ preventScroll: true });
  }
  function selectCluster(id: string) {
    if (id === cluster) {
      back();
      return;
    }
    rememberLocation();
    if (list) cameraPose.current = null;
    setSelected(null);
    setCluster(id);
  }
  function recenterView() {
    setQuery("");
    setFocus(false);
    setSuggest(false);
    setTrail([]);
    setSelected(null);
    setPreview(null);
    setCluster(null);
    setLocalFocusIds([]);
    setRestoredCamera(null);
    cameraPose.current = null;
    setRecenter((value) => value + 1);
  }
  function ask() {
    const question =
      query.trim() ||
      (node
        ? `What do my memories say about ${node.evidence.subject}?`
        : "What connections are supported by my memories?");
    onAsk(
      node
        ? `${question}\nRelevant memory: ${node.evidence.subject}. Source excerpt: ${node.evidence.quote.slice(0, 500)}`
        : question,
    );
  }

  const visualNotes = useMemo(
    () => (activeGraph ? noteGraphNodes(activeGraph) : []),
    [activeGraph],
  );
  const listCluster = list ? cluster : null;
  const visibleNotes = useMemo(
    () =>
      listCluster
        ? visualNotes.filter((note) => note.clusters.includes(listCluster))
        : visualNotes,
    [visualNotes, listCluster],
  );
  const projectedNotes = visibleNotes.length;
  const matching = !query.trim()
    ? visibleNotes
    : visibleNotes.filter(
        (note) =>
          matches.has(note.id) || note.memoryIds.some((id) => matches.has(id)),
      );
  const matchingNotes = matching.length;
  const projectedLinks = useMemo(() => {
    if (!activeGraph) return 0;
    const links = noteGraphEdges(activeGraph);
    if (!listCluster) return links.length;
    const ids = new Set(visibleNotes.map((note) => note.id));
    return links.filter(({ from, to }) => ids.has(from) && ids.has(to)).length;
  }, [activeGraph, listCluster, visibleNotes]);
  const memoryById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  const handoff = useMemo(() => new Set(localFocusIds), [localFocusIds]);
  const previewSource = previewNode?.evidence.captureId ?? previewCapture?.id;
  const links = useMemo(
    () =>
      activeGraph && previewSource
        ? connectedSources(activeGraph, previewSource)
        : [],
    [activeGraph, previewSource],
  );
  function visit(id: string | null) {
    setSuggest(false);
    setShowLinks(false);
    setQuery("");
    if (id && list) cameraPose.current = null;
    if (id && !preview) beforePreview.current = cameraPose.current;
    setRestoredCamera(id ? null : beforePreview.current);
    if (selected && id) openReader(id);
    else setPreview(id);
    if (!id) {
      setFocus(false);
      if (!window.matchMedia("(pointer:coarse)").matches)
        search.current?.focus({ preventScroll: true });
    }
  }
  function resultId(note: (typeof visualNotes)[number]) {
    return representativeMemory(note, memoryById, {
      selected,
      preview,
      matches,
      searchActive: !!query.trim(),
      cluster,
      handoff,
    });
  }
  const needle = query.trim().toLocaleLowerCase();
  const results = !needle
    ? []
    : matching
        .sort((a, b) => {
          const rank = (title: string) =>
            title === needle
              ? 0
              : title.startsWith(needle)
                ? 1
                : title.includes(needle)
                  ? 2
                  : 3;
          return (
            rank(a.subject.toLocaleLowerCase()) -
            rank(b.subject.toLocaleLowerCase())
          );
        })
        .slice(0, 6);
  function choose(index: number) {
    if (!results[index]) return;
    const id = resultId(results[index]);
    setList(false);
    visit(id);
  }
  const listView = (
    <div className="explore-list">
      <nav aria-label="Memory clusters">
        {activeGraph?.clusters.map((item) => (
          <button
            key={item.id}
            type="button"
            className={cluster === item.id ? "active" : ""}
            aria-pressed={cluster === item.id}
            onClick={() => {
              setList(true);
              selectCluster(item.id);
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div
        className="explore-access-list"
        aria-label="Memories in this projection"
      >
        {query.trim() && matchingNotes === 0 && (
          <p className="explore-no-results">No matching notes in this view.</p>
        )}
        {matching.map((note) => {
          const id = resultId(note);
          const entry = memoryById.get(id);
          return (
            <button
              type="button"
              key={note.id}
              aria-pressed={selected === id}
              onClick={() => openReader(id)}
            >
              {entry ? (
                <>
                  <span>{entry.evidence.subject || entry.evidence.kind}</span>
                  <p>{entry.evidence.quote}</p>
                </>
              ) : (
                note.excerpt.slice(0, 160)
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <section
      className={"explore-page" + (sourceId ? " explore-reading" : "")}
      aria-label="Explore your memories"
      onKeyDown={(e) => {
        if (e.key === "Escape" && preview) visit(null);
      }}
      aria-busy={loading}
    >
      <div className="explore-stage">
        <header className="explore-intro">
          {!previous && !activeCluster && (
            <h1 className="explore-sr">Universe</h1>
          )}
          {(previous || activeCluster) && (
            <div className="explore-trail">
              {previous && (
                <button
                  type="button"
                  onClick={back}
                  aria-label="Back to previous view"
                >
                  ←
                </button>
              )}
              <span>
                Universe{activeCluster ? ` / ${activeCluster.label}` : ""}
              </span>
            </div>
          )}
          <div
            className="explore-search"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setSuggest(false);
            }}
          >
            <label className="explore-sr" htmlFor="explore-search">
              Search this projection
            </label>
            <SearchIcon />
            <input
              id="explore-search"
              ref={search}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSuggest(true);
                setCursor(0);
                setFocus(false);
                setPreview(null);
              }}
              onFocus={() => setSuggest(true)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape") {
                  setSuggest(false);
                  setQuery("");
                  return;
                }
                if (!query.trim() || !results.length) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  choose(cursor);
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setSuggest(true);
                  setCursor(
                    (cursor +
                      (e.key === "ArrowDown" ? 1 : -1) +
                      results.length) %
                      results.length,
                  );
                }
              }}
              aria-keyshortcuts="Meta+K Control+K"
              placeholder="Find a memory…"
            />
            {!query && <kbd aria-hidden="true">⌘ K</kbd>}
            {query.trim() && suggest && !list && results.length > 0 && (
              <div className="explore-results">
                {results.map((item, i) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-current={i === cursor}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(i)}
                  >
                    {memoryById.get(resultId(item))?.evidence.subject ||
                      item.subject}
                  </button>
                ))}
              </div>
            )}
            {query && (
              <button
                type="button"
                aria-label="Clear projection search"
                onClick={() => {
                  setQuery("");
                  setPreview(null);
                  search.current?.focus();
                }}
              >
                ×
              </button>
            )}
          </div>
          {loading && activeGraph && (
            <small role="status">Updating your view…</small>
          )}
          {focusNotice && <small role="status">{focusNotice}</small>}
          {expanding && <small role="status">Expanding this cluster…</small>}
          {expansionError && <small role="status">{expansionError}</small>}
          {activeGraph && (
            <small
              className={
                "explore-projection" +
                (!query &&
                !activeGraph.bounds.truncated &&
                projectedNotes > 6 &&
                !list
                  ? " explore-sr"
                  : "")
              }
              aria-live="polite"
              aria-atomic="true"
            >
              {query
                ? `${matchingNotes} ${matchingNotes === 1 ? "match" : "matches"} in this projection`
                : `${projectedNotes} ${projectedNotes === 1 ? "note" : "notes"} in this projection`}
              {!query &&
                ` · ${projectedLinks} ${projectedLinks === 1 ? "connection" : "connections"}`}
              {activeGraph.bounds.truncated &&
                (activeGraph.scope === "universe"
                  ? " · Partial archive"
                  : " · Bounded view")}
            </small>
          )}
        </header>
        <div className="explore-modes" role="group" aria-label="Explore modes">
          <button
            aria-label={list ? "Universe · 3D view" : "Universe"}
            aria-pressed={!list && !focus}
            onClick={() => {
              if (!list && !focus) recenterView();
              setList(false);
              setFocus(false);
            }}
          >
            <svg viewBox="0 0 24 24">
              <circle cx="14" cy="5" r="2.5" />
              <circle cx="5" cy="17" r="2.5" />
              <circle cx="20" cy="19" r="2.5" />
              <path d="M12 7 7 15m1 2 9 2M15 8l4 8" />
            </svg>
            Universe
          </button>
          <button
            aria-pressed={focus && !list}
            disabled={!projectedNotes || !matchingNotes}
            onClick={() => {
              setList(false);
              if (needle || (!selected && !preview)) {
                const item =
                  matching.reduce<(typeof matching)[number] | undefined>(
                    (best, n) =>
                      !best || n.characters > best.characters ? n : best,
                    undefined,
                  ) ?? visibleNotes[0];
                if (item) visit(resultId(item));
              }
              setFocus(true);
            }}
          >
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="10" />
              <circle cx="12" cy="12" r="4" />
            </svg>
            Focus
          </button>
          <button
            aria-label="List view"
            aria-pressed={list}
            onClick={() => {
              setList(true);
              setFocus(false);
              setPreview(null);
            }}
          >
            <svg viewBox="0 0 24 24">
              <path d="M8 5h13M8 12h13M8 19h13M2 5h2M2 12h2M2 19h2" />
            </svg>
            List
          </button>
        </div>
        <div className="explore-universe">
          {error ? (
            <div className="explore-state" role="alert">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => setRetry((value) => value + 1)}
              >
                Try again
              </button>
            </div>
          ) : !activeGraph ? (
            <div className="explore-state" role="status">
              Loading your notes…
            </div>
          ) : !nodes.length && !captures.length ? (
            <div className="explore-state">
              <h2>No notes to explore yet</h2>
              <p>
                Saved notes appear here. Connections appear when supported by
                evidence.
              </p>
            </div>
          ) : list ? (
            listView
          ) : (
            <SceneBoundary
              fallback={
                <div className="explore-fallback">
                  <p role="status">
                    The 3D view is unavailable. Browse your notes below.
                  </p>
                  {listView}
                </div>
              }
            >
              <Suspense
                fallback={
                  <div className="explore-state" role="status">
                    Opening the Universe…
                  </div>
                }
              >
                <Scene
                  dark={dark}
                  focus={focus && !!(selected || preview)}
                  graph={activeGraph}
                  cluster={cluster}
                  selected={selected}
                  preview={preview}
                  matches={matches}
                  searchActive={!!query.trim()}
                  recenter={recenter}
                  zoom={zoom}
                  handoffIds={localFocusIds}
                  cameraPose={cameraPose}
                  restore={restoredCamera}
                  onContextLoss={() => setList(true)}
                  onPreview={visit}
                  onOpen={openReader}
                  layout={layout}
                  onDrop={(id, position) =>
                    applyLayout({
                      pins: new Map(layout.pins).set(id, position),
                      pose:
                        selected || preview || cluster
                          ? layout.pose
                          : cameraPose.current,
                    })
                  }
                  reducedMotion={reduced}
                />
              </Suspense>
            </SceneBoundary>
          )}
        </div>
        {preview && previewTitle && !list && (
          <section className="explore-preview" aria-label="Note preview">
            <button
              type="button"
              className="explore-icon-button explore-preview-close"
              onClick={() => visit(null)}
              aria-label="Close preview"
            >
              ×
            </button>
            <h2 tabIndex={-1} ref={previewHeading}>
              {previewTitle}
            </h2>
            <p>{previewExcerpt?.slice(0, 170)}</p>
            <footer>
              <button
                type="button"
                disabled={!links.length}
                aria-expanded={showLinks}
                onClick={() => setShowLinks(!showLinks)}
              >
                <svg viewBox="0 0 24 24">
                  <circle cx="14" cy="5" r="2.5" />
                  <circle cx="5" cy="17" r="2.5" />
                  <circle cx="20" cy="19" r="2.5" />
                  <path d="M12 7 7 15m1 2 9 2M15 8l4 8" />
                </svg>
                {links.length}{" "}
                {links.length === 1 ? "connection" : "connections"}
              </button>
              <button
                type="button"
                className="explore-open"
                onClick={() => openReader(preview)}
              >
                Open memory <LinkArrow />
              </button>
            </footer>
            {showLinks && (
              <div className="preview-links">
                {links.map(({ node: peer, edges }) => (
                  <button key={peer.id} onClick={() => visit(peer.id)}>
                    <span>{peer.evidence.subject || peer.evidence.kind}</span>
                    <small>
                      {edges.every((edge) => edge.status === "suggested")
                        ? "Suggested"
                        : "Accepted"}
                    </small>
                    <LinkArrow />
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
        {!list && (
          <span className="explore-help">
            Drag a note to move · Drag space to rotate
            <span className="explore-sr"> · Shift + drag to pan</span>
          </span>
        )}
        <div className="explore-tools" aria-label="Universe controls">
          {!list && (
            <>
              {layout.pins.size > 0 && (
                <button
                  type="button"
                  aria-label="Restore automatic layout"
                  title="Restore automatic layout"
                  onClick={() => {
                    applyLayout({ pins: new Map(), pose: null });
                    recenterView();
                  }}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 11a8 8 0 1 1 2 7M4 5v6h6" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((value) => value - 1)}
              >
                −
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((value) => value + 1)}
              >
                +
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="Recenter constellation"
            onClick={recenterView}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6" />
            </svg>
          </button>
        </div>
      </div>
      {sourceId && (
        <aside
          key={selected}
          className="explore-context"
          aria-label="Reading panel"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              closeReader();
            }
          }}
        >
          <div className="explore-reader-actions">
            <time dateTime={source?.capturedAt ?? evidence?.capturedAt}>
              {shownDate(source?.capturedAt ?? node!.evidence.capturedAt)}
            </time>
            <button
              type="button"
              className="explore-text-button"
              aria-label="Open source memory"
              onClick={() => onOpen(sourceId)}
            >
              Open <LinkArrow />
            </button>
            <button
              type="button"
              className="explore-icon-button"
              aria-label="Close memory"
              onClick={closeReader}
            >
              ×
            </button>
          </div>
          <h2 ref={readerHeading} tabIndex={-1}>
            {readerTitle && readerTitle !== body ? readerTitle : "Memory"}
          </h2>
          {source ? (
            capture || evidence?.quote === body ? (
              <div className="explore-evidence">
                <blockquote className="explore-original-text">
                  {body}
                </blockquote>
              </div>
            ) : (
              <div className="explore-original-text">{body}</div>
            )
          ) : loadedSource?.error ? (
            <p role="status">
              {loadedSource.error}{" "}
              <button
                type="button"
                className="explore-text-button"
                onClick={() => setSourceRetry((value) => value + 1)}
              >
                Try again
              </button>
            </p>
          ) : (
            <p role="status">Loading note…</p>
          )}
          {source && evidence && (
            <details
              className="explore-evidence note-details"
              name="memory-inspection"
              open={!!sameNote}
            >
              <summary>Note details</summary>
              <p>
                {evidence.sourceKind === "correction"
                  ? "Owner correction"
                  : evidence.noteVersion
                    ? `Revision ${evidence.noteVersion} passage`
                    : "Original passage"}
                {" · "}
                {evidence.kind} · {evidence.reviewState}
                {evidence.attribution === "uncertain"
                  ? " · Attribution uncertain"
                  : ""}
              </p>
              {evidence.quote !== body && (
                <blockquote>{evidence.quote}</blockquote>
              )}
              {evidence.text !== evidence.quote && evidence.text !== body && (
                <p>Interpretation · {evidence.text}</p>
              )}
              {otherPassages.length > 0 && <p>Other passages in this note</p>}
              {otherPassages.map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  className="explore-passage"
                  onClick={() => openReader(entry.id)}
                >
                  {entry.evidence.quote}
                  <LinkArrow />
                </button>
              ))}
            </details>
          )}
          {related.length > 0 && (
            <section className="explore-related" aria-label="Connected notes">
              <h3>Related memories</h3>
              <ul>
                {related.map(({ node: linked, edges, title }) => {
                  const peer = linked.evidence;
                  const status =
                    edges.length > 1
                      ? `${edges.length} links`
                      : edges[0]!.status === "accepted"
                        ? "Confirmed"
                        : "Suggested";
                  return (
                    <li key={peer.captureId}>
                      <button
                        type="button"
                        className="explore-connected"
                        onClick={() => openReader(linked.id)}
                      >
                        <span>{title}</span>
                        <time className="explore-sr" dateTime={peer.capturedAt}>
                          {shownDate(peer.capturedAt)}
                        </time>
                      </button>
                      <ConnectionDetails
                        status={status}
                        title={title}
                        render={() =>
                          edges.map((edge) => (
                            <div key={edge.id} className="explore-reason">
                              <p>{connectionSummary(edge)}</p>
                              <p>{edge.rationale}</p>
                              {edge.evidence.map((passage, index) => (
                                <button
                                  key={index}
                                  type="button"
                                  className="explore-passage"
                                  onClick={() =>
                                    onOpen(
                                      passage.captureId,
                                      passageLocation(passage),
                                    )
                                  }
                                >
                                  <strong>
                                    {passage.captureId === sourceId
                                      ? "This memory"
                                      : title}{" "}
                                    <LinkArrow />
                                  </strong>
                                  {passage.quote}
                                </button>
                              ))}
                            </div>
                          ))
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <button
            type="button"
            className="explore-ask-action"
            disabled={!source}
            onClick={ask}
          >
            Ask Monolith <LinkArrow />
          </button>
        </aside>
      )}
    </section>
  );
}
