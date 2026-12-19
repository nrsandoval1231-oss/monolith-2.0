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
import type { GraphResponse } from "@monolith/contracts";
import "./explore.css";
import { LinkArrow } from "./LinkArrow";
import { Atmosphere } from "./Atmosphere";
import {
  mergeProjection,
  boundedFocusIds,
  projectionMatches,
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
export default function ExplorePage({
  revision,
  focusIds,
  onOpen,
  onAsk,
}: {
  revision: number;
  focusIds: string[];
  onOpen: (captureId: string) => void;
  onAsk: (question: string) => void;
}) {
  const [graph, setGraph] = useState<GraphResponse | null>(null),
    [overview, setOverview] = useState<GraphResponse | null>(null),
    [expanding, setExpanding] = useState(false),
    [expansionError, setExpansionError] = useState(""),
    [cluster, setCluster] = useState<string | null>(null),
    [selected, setSelected] = useState<string | null>(null),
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
    setError("");
    const params = new URLSearchParams();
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
    if (!cluster || !overview.bounds.truncated) return;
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
  const nodes = graph?.nodes ?? [],
    captures = graph?.captures ?? [];
  const matches = useMemo(
    () => projectionMatches({ nodes, captures }, query),
    [nodes, captures, query],
  );
  const node = nodes.find((n) => n.id === selected),
    capture = captures.find((c) => c.id === selected);
  const sourceId = node?.evidence.captureId ?? capture?.id;
  const ask = () => {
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
  };
  const selectCluster = (id: string) => {
    setCluster((c) => (c === id ? null : id));
  };
  const related =
    graph?.edges.filter(
      (e) => e.fromMemoryId === selected || e.toMemoryId === selected,
    ) ?? [];
  const listView = (
    <div
      className="explore-access-list"
      aria-label="Memories in this projection"
    >
      {nodes
        .filter((n) => !query || matches.has(n.id))
        .map((n) => (
          <button
            key={n.id}
            aria-pressed={selected === n.id}
            onClick={() => setSelected(n.id)}
          >
            <span>{n.evidence.subject || n.evidence.kind}</span>
            <p>{n.evidence.text}</p>
          </button>
        ))}
      {captures
        .filter((c) => !query || matches.has(c.id))
        .map((c) => (
          <button
            key={c.id}
            aria-pressed={selected === c.id}
            onClick={() => setSelected(c.id)}
          >
            {(c.currentText ?? c.originalText).slice(0, 160)}
          </button>
        ))}
    </div>
  );
  return (
    <section
      className="explore-page"
      aria-label="Explore your memories"
      aria-busy={loading}
    >
      <div className="explore-sky" aria-hidden="true">
        <Atmosphere />
      </div>
      <header className="explore-intro">
        <span className="explore-eyebrow">EXPLORE</span>
        <h1>The Living Mind</h1>
        <p>
          Your memories, ideas, decisions, projects, and experiences — all
          connected.
        </p>
        <div className="explore-search">
          <label className="explore-sr" htmlFor="explore-search">
            Search this projection
          </label>
          <input
            id="explore-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a thought…"
          />
          <span aria-hidden="true">⌕</span>
        </div>
        {loading && graph && <small role="status">Updating your view…</small>}
        {query && graph && (
          <small>{matches.size} matches in this projection</small>
        )}
      </header>
      <div className="explore-universe">
        {error ? (
          <div className="explore-state" role="alert">
            <p>{error}</p>
            <button onClick={() => setRetry((r) => r + 1)}>Try again</button>
          </div>
        ) : !graph ? (
          <div className="explore-state" role="status">
            Gathering your world…
          </div>
        ) : !nodes.length && !captures.length ? (
          <div className="explore-state">
            <span className="explore-empty-orb" />
            <h2>A world begins with a thought.</h2>
            <p>
              Save a memory to see it here. Connections appear when supported by
              evidence.
            </p>
          </div>
        ) : list ? (
          listView
        ) : (
          <SceneBoundary
            fallback={
              <div className="explore-fallback">
                <p>
                  The 3D view is unavailable. Your memories are available below.
                </p>
                {listView}
              </div>
            }
          >
            <Suspense
              fallback={
                <div className="explore-state">Opening your constellation…</div>
              }
            >
              <Scene
                graph={graph}
                cluster={cluster}
                selected={selected}
                matches={matches}
                searchActive={!!query}
                recenter={recenter}
                zoom={zoom}
                handoffIds={localFocusIds}
                onContextLoss={() => setList(true)}
                onSelect={(id) => setSelected(id || null)}
                onCluster={selectCluster}
                reducedMotion={reduced}
              />
            </Suspense>
          </SceneBoundary>
        )}
      </div>
      <aside className="explore-context" aria-live="polite">
        {focusNotice && <p role="status">{focusNotice}</p>}
        <div className="explore-panel-heading">
          <span>{node || capture ? "IN FOCUS" : "YOUR WORLD"}</span>
          {selected && (
            <button onClick={() => setSelected(null)} aria-label="Close memory">
              ×
            </button>
          )}
        </div>
        {node ? (
          <>
            <span className="explore-kind">
              {node.evidence.kind} · {node.evidence.reviewState}
            </span>
            <h2>{node.evidence.subject}</h2>
            <p>{node.evidence.text}</p>
            <span className="explore-eyebrow">
              {node.evidence.sourceKind === "correction"
                ? "USER CORRECTION"
                : node.evidence.noteVersion
                  ? `NOTE REVISION ${node.evidence.noteVersion}`
                  : "ORIGINAL SOURCE"}
            </span>
            <blockquote>“{node.evidence.quote}”</blockquote>
            <time>
              {new Date(node.evidence.capturedAt).toLocaleDateString(
                undefined,
                { year: "numeric", month: "short", day: "numeric" },
              )}
            </time>
            <p className="explore-source-note">
              {node.evidence.attribution === "uncertain"
                ? "Attribution uncertain. "
                : ""}
              Interpretation linked to your source.
            </p>
          </>
        ) : capture ? (
          <>
            <h2>Captured thought</h2>
            <blockquote>
              {capture.currentText ?? capture.originalText}
            </blockquote>
            <time>{new Date(capture.capturedAt).toLocaleDateString()}</time>
            <p>Original capture · {capture.state}</p>
          </>
        ) : (
          <>
            <h2>Your World</h2>
            <p className="explore-scope">In this projection</p>
            <div className="explore-stat-rows">
              <div>
                <span>{nodes.length ? "Memories" : "Captures"}</span>
                <strong>{nodes.length || captures.length}</strong>
              </div>
              <div>
                <span>Projects</span>
                <strong>
                  {nodes.filter((n) => n.clusterId === "project").length}
                </strong>
              </div>
              <div>
                <span>People</span>
                <strong>
                  {nodes.filter((n) => n.clusterId === "person").length}
                </strong>
              </div>
              <div>
                <span>Connections</span>
                <strong>{graph?.edges.length ?? 0}</strong>
              </div>
            </div>
            <span className="explore-discover">Discover</span>
            {expanding && <small role="status">Expanding this cluster…</small>}
            {expansionError && <small role="status">{expansionError}</small>}
            <nav aria-label="Memory clusters">
              {graph?.clusters.map((c) => (
                <button
                  className={cluster === c.id ? "active" : ""}
                  key={c.id}
                  onClick={() => selectCluster(c.id)}
                >
                  <i />
                  {c.label}
                  <span>{c.memoryIds.length || c.captureCount}</span>
                </button>
              ))}
            </nav>
            {graph?.mode === "disabled" && (
              <small>
                Memory processing is off. Available source captures remain
                accessible.
              </small>
            )}
            {graph && <small>Showing a recent view of your world.</small>}
          </>
        )}
        {related.length > 0 && (
          <div className="explore-related">
            <span className="explore-eyebrow">PERSISTED CONNECTIONS</span>
            {related.map((e) => (
              <details key={e.id}>
                <summary>
                  {e.type.replaceAll("_", " ")} · {e.status}
                </summary>
                <p>{e.rationale}</p>
                {e.evidence.map((v, i) => (
                  <blockquote key={i}>
                    {v.quote}
                    <button
                      className="explore-source"
                      onClick={() => onOpen(v.captureId)}
                    >
                      Open evidence <LinkArrow />
                    </button>
                  </blockquote>
                ))}
              </details>
            ))}
          </div>
        )}
        {sourceId && (
          <button className="explore-source" onClick={() => onOpen(sourceId)}>
            Open source memory <LinkArrow />
          </button>
        )}
        <button className="explore-ask" onClick={ask}>
          Ask Monolith{" "}
          <span>
            <LinkArrow />
          </span>
        </button>
      </aside>
      <footer className="explore-tools">
        <span>
          {list
            ? "A readable view of your world"
            : "Drag to orbit · Scroll to discover"}
        </span>
        <div>
          <button aria-label="Zoom in" onClick={() => setZoom((z) => z + 1)}>
            +
          </button>
          <button aria-label="Zoom out" onClick={() => setZoom((z) => z - 1)}>
            −
          </button>
          <button
            onClick={() => {
              setSelected(null);
              setCluster(null);
              setLocalFocusIds([]);
              setRecenter((r) => r + 1);
            }}
            aria-label="Recenter constellation"
          >
            ◎ <span>Recenter</span>
          </button>
          <button aria-pressed={list} onClick={() => setList((l) => !l)}>
            {list ? "◈ 3D view" : "☷ List view"}
          </button>
        </div>
      </footer>
    </section>
  );
}
