import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Capture, GraphResponse } from "@monolith/contracts";
import { api, ApiError } from "./api";
import type { CameraPose } from "./ExploreScene";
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
const Scene = lazy(() => import("./ExploreScene"));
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
export default function ExplorePage({
  dark,
  revision,
  focusIds,
  onOpen,
  onAsk,
}: {
  dark: boolean;
  revision: number;
  focusIds: string[];
  onOpen: (
    captureId: string,
    citation?: { version: number; start: number; end: number },
  ) => void;
  onAsk: (question: string) => void;
}) {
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
    [list, setList] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [focusNotice, setFocusNotice] = useState(""),
    [retry, setRetry] = useState(0),
    [recenter, setRecenter] = useState(0),
    [reduced, setReduced] = useState(false),
    [zoom, setZoom] = useState(0),
    [localFocusIds, setLocalFocusIds] = useState<string[]>(() =>
      boundedFocusIds(focusIds),
    );
  const overviewRevision = useRef<number | null>(null);
  const renderedRevision = useRef<number | null>(null);
  const cameraPose = useRef<CameraPose | null>(null);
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
  const readerTitle = source ? noteTitle(source) : "Note";
  const previous = trail.at(-1);
  const related =
    source && sourceId && activeGraph
      ? connectedSources(activeGraph, sourceId)
      : [];
  const activeCluster = activeGraph?.clusters.find(
    (item) => item.id === cluster,
  );
  const previewNode = nodes.find((item) => item.id === preview);
  const previewCapture = captures.find((item) => item.id === preview);
  const previewTitle = previewCapture
    ? noteTitle(previewCapture)
    : previewNode?.evidence.subject;
  const previewDate =
    previewCapture?.capturedAt ?? previewNode?.evidence.capturedAt;
  const previewExcerpt =
    previewNode?.evidence.quote ??
    previewCapture?.currentText ??
    previewCapture?.originalText;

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
    const location = { cluster, selected, camera: cameraPose.current };
    setTrail((items) => [...items.slice(-19), location]);
    setRestoredCamera(null);
    setPreview(null);
  }
  function back() {
    if (!previous) return;
    setSourceRead(null);
    setTrail((items) => items.slice(0, -1));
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
  const projectedNotes = visualNotes.length;
  const matchingNotes = visualNotes.filter(
    (note) =>
      matches.has(note.id) || note.memoryIds.some((id) => matches.has(id)),
  ).length;
  const projectedLinks = useMemo(
    () => (activeGraph ? noteGraphEdges(activeGraph).length : 0),
    [activeGraph],
  );
  const memoryById = new Map(nodes.map((node) => [node.id, node]));
  const listView = (
    <div className="explore-list">
      <nav aria-label="Memory clusters">
        {activeGraph?.clusters.map((item) => (
          <button
            key={item.id}
            type="button"
            className={cluster === item.id ? "active" : ""}
            aria-pressed={cluster === item.id}
            onClick={() => selectCluster(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div
        className="explore-access-list"
        aria-label="Memories in this projection"
      >
        {query.trim() && matches.size === 0 && (
          <p className="explore-no-results">No matching notes in this view.</p>
        )}
        {visualNotes
          .filter(
            (note) =>
              !query.trim() ||
              matches.has(note.id) ||
              note.memoryIds.some((id) => matches.has(id)),
          )
          .map((note) => {
            const id = representativeMemory(note, memoryById, {
              selected,
              preview,
              matches,
              searchActive: !!query.trim(),
              cluster,
              handoff: new Set(localFocusIds),
            });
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
      aria-busy={loading}
    >
      <div className="explore-stage">
        <header className="explore-intro">
          {!previous && !activeCluster && (
            <h1 className="explore-title">Universe</h1>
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
          <div className="explore-search">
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
                setPreview(null);
              }}
              placeholder="Find a note…"
            />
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
              className="explore-projection"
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
        <button
          type="button"
          className="explore-list-toggle"
          aria-pressed={list}
          onClick={() => setList((value) => !value)}
        >
          {list ? "3D view" : "List view"}
        </button>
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
                  onPreview={setPreview}
                  onOpen={openReader}
                  onCluster={selectCluster}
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
              onClick={() => setPreview(null)}
              aria-label="Close preview"
            >
              ×
            </button>
            <h2>{previewTitle}</h2>
            {previewDate && (
              <time dateTime={previewDate}>{shownDate(previewDate)}</time>
            )}
            <p>{previewExcerpt?.slice(0, 170)}</p>
            <button
              type="button"
              className="explore-text-button"
              onClick={() => openReader(preview)}
            >
              Open note <LinkArrow />
            </button>
          </section>
        )}
        <div className="explore-tools" aria-label="Universe controls">
          {!list && (
            <>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((value) => value + 1)}
              >
                +
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((value) => value - 1)}
              >
                −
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
              <circle cx="12" cy="12" r="6" />
              <path d="M12 2v4m0 12v4M2 12h4m12 0h4" />
            </svg>
          </button>
        </div>
      </div>
      {sourceId && (
        <aside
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
            <button
              type="button"
              className="explore-text-button"
              aria-label="Open source memory"
              onClick={() => onOpen(sourceId)}
            >
              Open source memory <LinkArrow />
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
            {readerTitle}
          </h2>
          <time dateTime={source?.capturedAt ?? node?.evidence.capturedAt}>
            {shownDate(source?.capturedAt ?? node!.evidence.capturedAt)}
          </time>
          {capture ? (
            <blockquote className="explore-original-text">
              {capture.currentText ?? capture.originalText}
            </blockquote>
          ) : (
            <>
              {source && (
                <div className="explore-original-text">
                  {source.currentText ?? source.originalText}
                </div>
              )}
              {!source && !loadedSource?.error && (
                <p role="status">Loading note…</p>
              )}
              {loadedSource?.error && (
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
              )}
              {source && node && (
                <details className="explore-evidence" open>
                  <summary>
                    {node.evidence.sourceKind === "correction"
                      ? "Owner correction"
                      : node.evidence.noteVersion
                        ? `Revision ${node.evidence.noteVersion} passage`
                        : "Original passage"}
                  </summary>
                  <blockquote>{node.evidence.quote}</blockquote>
                  <p>
                    {node.evidence.kind} · {node.evidence.reviewState}
                    {node.evidence.attribution === "uncertain"
                      ? " · Attribution uncertain"
                      : ""}
                  </p>
                  <p>{node.evidence.text}</p>
                </details>
              )}
            </>
          )}
          {source &&
            nodes.filter(
              (entry) =>
                entry.evidence.captureId === sourceId && entry.id !== selected,
            ).length > 0 && (
              <details className="explore-evidence">
                <summary>Other passages in this note</summary>
                {nodes
                  .filter(
                    (entry) =>
                      entry.evidence.captureId === sourceId &&
                      entry.id !== selected,
                  )
                  .map((entry) => (
                    <blockquote key={entry.id}>
                      {entry.evidence.quote}
                      <button
                        type="button"
                        className="explore-text-button"
                        onClick={() => openReader(entry.id)}
                      >
                        Read passage <LinkArrow />
                      </button>
                    </blockquote>
                  ))}
              </details>
            )}
          {related.length > 0 && (
            <section className="explore-related" aria-label="Connected notes">
              <h3>Connected notes</h3>
              <ul>
                {related.map(({ node: linked, edges }) => (
                  <li key={linked.evidence.captureId}>
                    <button
                      type="button"
                      className="explore-connected"
                      onClick={() => openReader(linked.id)}
                    >
                      <span>
                        {linked.evidence.subject === node?.evidence.subject ||
                        related.some(
                          ({ node: other }) =>
                            other.id !== linked.id &&
                            other.evidence.subject === linked.evidence.subject,
                        )
                          ? passageLabel(
                              linked.evidence.subject,
                              linked.evidence.quote,
                            )
                          : linked.evidence.subject || linked.evidence.kind}
                      </span>
                      <time dateTime={linked.evidence.capturedAt}>
                        {shownDate(linked.evidence.capturedAt)}
                      </time>
                      <LinkArrow />
                    </button>
                    <details className="explore-evidence">
                      <summary>
                        {edges.length === 1
                          ? connectionSummary(edges[0]!)
                          : `${edges.length} connections`}
                      </summary>
                      {edges.map((edge) => (
                        <div key={edge.id}>
                          {edges.length > 1 && <p>{connectionSummary(edge)}</p>}
                          <p>{edge.rationale}</p>
                          {edge.evidence.map((passage, index) => (
                            <blockquote key={index}>
                              {passage.quote}
                              <button
                                type="button"
                                className="explore-text-button"
                                onClick={() =>
                                  onOpen(
                                    passage.captureId,
                                    passageLocation(passage),
                                  )
                                }
                              >
                                Open evidence <LinkArrow />
                              </button>
                            </blockquote>
                          ))}
                        </div>
                      ))}
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <button
            type="button"
            className="explore-text-button explore-ask-action"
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
