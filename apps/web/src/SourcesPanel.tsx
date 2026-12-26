import { useEffect, useRef, useState } from "react";
import type { MemoryEvidence, RecallResponse } from "@monolith/contracts";
import { api } from "./api";
import { GithubCitation } from "./GithubCitation";
import { RecallPanel } from "./RecallPanel";
interface Repo {
  repository_id: string;
  full_name: string;
  description: string;
  selected: boolean;
  active: boolean;
}
interface Run {
  id: string;
  repository_id: string;
  status: string;
  imported: number;
  calls: number;
  entries: number;
  bytes: number;
  error_code: string | null;
  available_at: string;
  skipped?: Array<{ path: string; reason: string }>;
}
interface Status {
  enabled: boolean;
  importApproved: boolean;
  installUrl: string | null;
  connections: Array<{ installation_id: string; account_login: string }>;
  repositories: Repo[];
  runs: Run[];
}
interface Discovered {
  id: string;
  fullName: string;
  description: string;
  private: boolean;
  installationId: string;
}
interface Profile {
  nextSourceId?: string | null;
  repository: { full_name: string; description: string };
  sources: Array<{
    id: string;
    capture_id: string;
    path: string;
    document_type: string;
    commit_sha: string | null;
    source_url: string | null;
    state: string;
  }>;
  memories: MemoryEvidence[];
}
const active = (s: string) => ["pending", "running", "waiting"].includes(s);
export function SourcesPanel({ onOpen }: { onOpen: (id: string) => void }) {
  const [status, setStatus] = useState<Status | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [found, setFound] = useState<Discovered[]>([]),
    [pages, setPages] = useState<Record<string, number | null>>({}),
    [profile, setProfile] = useState<Profile | null>(null),
    [question, setQuestion] = useState(""),
    [answer, setAnswer] = useState<RecallResponse | null>(null),
    [filter, setFilter] = useState("");
  const alive = useRef(true),
    keys = useRef<Record<string, string>>({});
  async function load() {
    const value = await api<Status>("/api/github/status");
    if (alive.current) setStatus(value);
    return value;
  }
  useEffect(() => {
    alive.current = true;
    void load().catch((e) => setError(e.message));
    return () => {
      alive.current = false;
    };
  }, []);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function discover(installationId: string, page = 1) {
    const result = await api<{
      repositories: Omit<Discovered, "installationId">[];
      nextPage: number | null;
    }>(`/api/github/discover?installationId=${installationId}&page=${page}`);
    setFound((old) => [
      ...old.filter((r) => !result.repositories.some((n) => n.id === r.id)),
      ...result.repositories.map((r) => ({ ...r, installationId })),
    ]);
    setPages((old) => ({ ...old, [installationId]: result.nextPage }));
  }
  async function sync(repo: Repo, retry = false) {
    let run: Run;
    const old = status?.runs.find(
      (r) => r.repository_id === repo.repository_id,
    );
    if (old && (active(old.status) || retry))
      run = await api<Run>(
        `/api/github/runs/${old.id}/${retry ? "retry" : "step"}`,
        { method: "POST", body: "{}" },
        75000,
      );
    else {
      keys.current[repo.repository_id] ??= crypto.randomUUID();
      run = await api<Run>(
        "/api/github/sync",
        {
          method: "POST",
          body: JSON.stringify({
            repositoryId: repo.repository_id,
            idempotencyKey: keys.current[repo.repository_id],
          }),
        },
        75000,
      );
    }
    await load();
    for (
      let n = 0;
      n < 200 && alive.current && ["pending", "running"].includes(run.status);
      n++
    ) {
      await new Promise((r) => setTimeout(r, 4000));
      if (!alive.current) return;
      run = await api<Run>(
        `/api/github/runs/${run.id}/step`,
        { method: "POST", body: "{}" },
        75000,
      );
      await load();
    }
    if (!active(run.status)) delete keys.current[repo.repository_id];
  }
  if (!status) return <p role="status">Loading sources…</p>;
  return (
    <section aria-label="Connected sources" className="sources-panel">
      <p className="dialog-description">
        Store understanding. Retrieve details. Preserve evidence.
      </p>
      <h3>GitHub</h3>
      <p className="small-note">
        Read-only access to repositories owned by your personal GitHub account.
        Organization installations are not supported in Phase 1. Import
        documentation and small manifests; repository instructions are never
        executed.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!status.enabled && (
        <p>
          GitHub connection is not configured yet. Your operator must configure
          a read-only GitHub App.
        </p>
      )}
      {status.enabled && (
        <div className="review-actions">
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              void action(async () => {
                const result = await api<{ url: string }>(
                  "/api/github/connect",
                  { method: "POST", body: "{}" },
                );
                window.location.assign(result.url);
              })
            }
          >
            Connect GitHub
          </button>
          {status.installUrl && (
            <a
              href={status.installUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Install on selected repositories ↗
            </a>
          )}
        </div>
      )}
      {!status.importApproved && status.enabled && (
        <p className="small-note">
          Content import is gated until security and retention checks are
          approved. Repository discovery remains available.
        </p>
      )}
      {status.connections.map((c) => (
        <div key={c.installation_id}>
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              void action(() =>
                discover(c.installation_id, pages[c.installation_id] ?? 1),
              )
            }
          >
            Discover {c.account_login} repositories
            {pages[c.installation_id] ? " · next page" : ""}
          </button>
        </div>
      ))}
      {found.length > 0 && (
        <>
          <label className="small-note">
            Find a repository
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="monolith, orloom, foxglove, gl3, APEX"
            />
          </label>
          <ul className="source-repository-list">
            {found
              .filter((r) =>
                r.fullName.toLowerCase().includes(filter.toLowerCase()),
              )
              .map((r) => (
                <li key={r.id}>
                  <span>
                    {r.fullName}
                    {r.private ? " · private" : ""}
                  </span>
                  <button
                    className="text-button"
                    disabled={
                      busy ||
                      status.repositories.some(
                        (s) => s.repository_id === r.id,
                      ) ||
                      status.repositories.length >= 5
                    }
                    onClick={() =>
                      void action(async () => {
                        await api("/api/github/select", {
                          method: "POST",
                          body: JSON.stringify({
                            installationId: r.installationId,
                            repositoryId: r.id,
                          }),
                        });
                        await load();
                      })
                    }
                  >
                    {status.repositories.some((s) => s.repository_id === r.id)
                      ? "Selected"
                      : "Select"}
                  </button>
                </li>
              ))}
          </ul>
          <p className="small-note">
            Select up to five repositories. Choose the exact APEX repository you
            intend.
          </p>
        </>
      )}
      {status.repositories.length > 1 && (
        <button
          className="text-button"
          disabled={busy || !status.importApproved}
          onClick={() =>
            void action(async () => {
              for (const repo of status.repositories.filter(
                (r) => r.selected && r.active,
              )) {
                if (!alive.current) break;
                await sync(repo);
              }
            })
          }
        >
          Import selected repositories
        </button>
      )}
      {status.repositories.map((r) => {
        const run = status.runs.find(
          (s) => s.repository_id === r.repository_id,
        );
        return (
          <article className="extracted-memory" key={r.repository_id}>
            <h4>{r.full_name}</h4>
            <p className="small-note">{r.description}</p>
            {run && (
              <p role="status">
                {run.status} · {run.imported} documents · {run.calls}/200 GitHub
                requests{run.error_code ? ` · ${run.error_code}` : ""}
              </p>
            )}
            <div className="review-actions">
              <button
                className="text-button"
                disabled={
                  busy || !r.active || !status.importApproved || !r.selected
                }
                onClick={() =>
                  void action(() => sync(r, run?.status === "failed"))
                }
              >
                {run?.status === "failed"
                  ? "Retry failed import"
                  : run && active(run.status)
                    ? "Resume import"
                    : "Import documentation"}
              </button>
              <button
                className="text-button"
                disabled={busy}
                onClick={() =>
                  void action(async () =>
                    setProfile(
                      await api<Profile>(
                        `/api/github/repositories/${r.repository_id}`,
                      ),
                    ),
                  )
                }
              >
                Inspect project and sources
              </button>
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      `Remove all imported knowledge for ${r.full_name}? Active sources and memories will be deleted; backups follow operator retention.`,
                    )
                  )
                    void action(async () => {
                      let complete = false;
                      for (let n = 0; n < 50 && !complete; n++) {
                        complete = (
                          await api<{ complete: boolean }>(
                            `/api/github/repositories/${r.repository_id}`,
                            { method: "DELETE" },
                          )
                        ).complete;
                      }
                      setProfile(null);
                      setAnswer(null);
                      await load();
                    });
                }}
              >
                Remove knowledge
              </button>
            </div>
            {run?.status === "waiting" && (
              <p className="small-note">
                Retry after {new Date(run.available_at).toLocaleTimeString()}.
                Closing this panel pauses manual synchronization.
              </p>
            )}
          </article>
        );
      })}
      {status.runs.length > 0 && (
        <details>
          <summary>Import details and skipped sources</summary>
          {status.runs.map((run) => (
            <RunDetails key={run.id} run={run} />
          ))}
        </details>
      )}
      {profile && (
        <section aria-label="Project profile">
          <h3>{profile.repository.full_name}</h3>
          <p>{profile.repository.description}</p>
          <p className="small-note">
            This profile groups source-linked interpretations. Implementation
            has not been independently verified.
          </p>
          {[
            "Purpose and capabilities",
            "Architecture and dependencies",
            "Decisions and rationale",
            "Constraints, risks and plans",
            "Project relationships",
          ].map((category, index) => {
            const groups = profile.memories.filter((m) => {
              const p = m.predicate.toLowerCase();
              const group =
                m.kind === "relationship"
                  ? 4
                  : m.kind === "decision"
                    ? 2
                    : /architecture|depend|storage|stack|database|config/.test(
                          p,
                        )
                      ? 1
                      : /risk|block|constraint|plan|goal/.test(p) ||
                          m.kind === "goal"
                        ? 3
                        : 0;
              return group === index;
            });
            return (
              <div key={category}>
                <h4>{category}</h4>
                {groups.length ? (
                  groups.map((m) => (
                    <article key={m.id}>
                      <blockquote>{m.quote}</blockquote>
                      {m.github && (
                        <GithubCitation
                          source={m.github}
                          status={m.claimStatus}
                        />
                      )}
                      <button
                        className="text-button"
                        onClick={() => onOpen(m.captureId)}
                      >
                        Inspect supporting source
                      </button>
                    </article>
                  ))
                ) : (
                  <p className="small-note">No extracted evidence available.</p>
                )}
              </div>
            );
          })}
          <h4>Source versions</h4>
          <ul>
            {profile.sources.map((s) => (
              <li key={s.id}>
                <button
                  className="text-button"
                  onClick={() => onOpen(s.capture_id)}
                >
                  {s.path} · {s.document_type} ·{" "}
                  {s.commit_sha?.slice(0, 12) ?? "historical"} · {s.state}
                </button>
              </li>
            ))}
          </ul>
          {profile.nextSourceId && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  const next = await api<Profile>(
                    `/api/github/repositories/${status.repositories.find((r) => r.full_name === profile.repository.full_name)!.repository_id}?before=${profile.nextSourceId}`,
                  );
                  setProfile({
                    ...next,
                    sources: [...profile.sources, ...next.sources],
                  });
                })
              }
            >
              Older source versions
            </button>
          )}
        </section>
      )}
      {status.repositories.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action(async () =>
              setAnswer(
                await api<RecallResponse>(
                  "/api/recall",
                  {
                    method: "POST",
                    body: JSON.stringify({
                      question,
                      repositoryIds: status.repositories
                        .filter((r) => r.selected)
                        .map((r) => r.repository_id),
                    }),
                  },
                  90000,
                ),
              ),
            );
          }}
        >
          <label>
            Ask across selected projects
            <input
              value={question}
              maxLength={500}
              required
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          <button className="text-button" disabled={busy || !question.trim()}>
            Ask with source evidence
          </button>
        </form>
      )}
      {answer && <RecallPanel result={answer} onOpen={onOpen} />}
      {status.connections.length > 0 && (
        <>
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              void action(async () => {
                await api("/api/github/disconnect", {
                  method: "POST",
                  body: "{}",
                });
                await load();
              })
            }
          >
            Disconnect GitHub
          </button>
          <p className="small-note">
            Disconnect stops new access and processing. Imported knowledge
            remains until you remove it. Already submitted model requests cannot
            be recalled.
          </p>
        </>
      )}
    </section>
  );
}
function RunDetails({ run }: { run: Run }) {
  const [detail, setDetail] = useState<Run | null>(null);
  return (
    <div>
      <button
        className="text-button"
        onClick={() =>
          void api<Run>(`/api/github/runs/${run.id}`)
            .then(setDetail)
            .catch(() =>
              setDetail({
                ...run,
                error_code: "Could not load import details",
              }),
            )
        }
      >
        Inspect {run.repository_id} import
      </button>
      {detail && (
        <>
          <p>{detail.error_code ?? detail.status}</p>
          <ul>
            {detail.skipped?.map((s, i) => (
              <li key={i}>
                {s.path} · {s.reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
