import { GithubCitation } from "./GithubCitation";
import { useEffect, useRef, useState } from "react";
import type {
  CaptureIntelligence,
  MemoryConnection,
  MemoryEvidence,
  MemoryReview,
  ModelMode,
} from "@monolith/contracts";
import { api, ApiError } from "./api";

const quotaLabels: Partial<Record<string, string>> = {
  model_quota_exceeded: "Daily model usage limit reached",
  model_quota_monthly_exceeded: "Monthly model usage limit reached",
  model_quota_total_exceeded: "Total model usage limit reached",
};
/** Inspect source-derived interpretations and human review history while retaining retry-safe actions. */
export function SourceMemoryPanel({
  captureId,
  mode,
  revision,
  onChanged,
}: {
  captureId: string;
  mode: ModelMode;
  revision: number;
  onChanged?: () => void;
}) {
  const [detail, setDetail] = useState<CaptureIntelligence | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [stalled, setStalled] = useState(false);
  const requestKey = useRef(crypto.randomUUID());
  const [refresh, setRefresh] = useState(0);
  const reviewing = useRef<
    Record<
      string,
      {
        decision: MemoryReview["decision"];
        expectedVersion: number;
        idempotencyKey: string;
      }
    >
  >({});
  useEffect(() => {
    setStalled(false);
    let alive = true,
      timer: ReturnType<typeof setTimeout> | undefined,
      polls = 0,
      unsettled = false;
    /** Refresh bounded processing detail and poll unsettled work only while this view remains mounted. */
    async function load() {
      try {
        const result = await api<CaptureIntelligence>(
          "/api/captures/" + captureId + "/intelligence",
        );
        if (!alive) return;
        setDetail(result);
        setError("");
        const latest = result.jobs[0];
        // A usage limit lasts until the next period, so it is not polled.
        unsettled =
          result.jobs.some(
            (j) => j.status === "pending" || j.status === "running",
          ) ||
          Boolean(latest?.retrying && !quotaLabels[latest.errorCode ?? ""]);
        if (unsettled) {
          if (++polls < 40) timer = setTimeout(() => void load(), 1500);
          else setStalled(true);
        } else setStalled(false);
      } catch (e) {
        if (!alive) return;
        setError((e as Error).message);
        // A failed read must not end the watch on unfinished work.
        if (unsettled && ++polls < 40)
          timer = setTimeout(() => void load(), 1500);
      }
    }
    void load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [captureId, revision, refresh]);
  useEffect(() => {
    const returned = () => {
      if (document.visibilityState === "visible") setRefresh((n) => n + 1);
    };
    window.addEventListener("focus", returned);
    document.addEventListener("visibilitychange", returned);
    return () => {
      window.removeEventListener("focus", returned);
      document.removeEventListener("visibilitychange", returned);
    };
  }, []);
  /** Queue reprocessing with a stable retry key, rotating it only after acknowledged success. */
  async function process() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/captures/" + captureId + "/reprocess", {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: requestKey.current }),
      });
      requestKey.current = crypto.randomUUID();
      setNotice("Processing queued. Your original stays unchanged.");
      onChanged?.();
      setRefresh((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  /** Confirm, reject or reopen one suggested connection. The decision is a plain state, so a retry is safe. */
  async function reviewConnection(
    link: MemoryConnection,
    decision: MemoryConnection["status"],
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/connections/" + link.id + "/review", {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setRefresh((n) => n + 1);
      setNotice(
        decision === "rejected"
          ? "Connection rejected. It no longer appears in recall or Explore."
          : decision === "accepted"
            ? "Connection confirmed."
            : "Connection returned to suggested.",
      );
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  /** Submit the memory’s current review version; refresh conflicts while retaining retry keys for ambiguous failures. */
  async function review(
    memory: MemoryEvidence,
    decision: MemoryReview["decision"],
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    const latest = memory.reviewVersion;
    const pending = reviewing.current[memory.id];
    const input =
      pending?.decision === decision
        ? pending
        : {
            decision,
            expectedVersion: latest,
            idempotencyKey: crypto.randomUUID(),
          };
    reviewing.current[memory.id] = input;
    try {
      await api("/api/memories/" + memory.id + "/review", {
        method: "POST",
        body: JSON.stringify(input),
      });
      delete reviewing.current[memory.id];
      setRefresh((n) => n + 1);
      setNotice("Your interpretation review was saved.");
      onChanged?.();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        delete reviewing.current[memory.id];
        setNotice(e.message);
        setRefresh((n) => n + 1);
        return;
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!detail && mode === "disabled" && !error) return null;
  if (
    detail &&
    mode === "disabled" &&
    !detail.current.length &&
    !detail.history.length &&
    !error
  )
    return null;
  const latestJob = detail?.jobs[0];
  return (
    <section className="source-intelligence" aria-label="Memory intelligence">
      <h3>Extracted interpretations</h3>
      <p className="small-note">
        These are interpretations of your source, never automatically verified
        facts.
        {mode === "fixture" ? " This uses the deterministic test corpus." : ""}
      </p>
      {latestJob && (
        <p className="processing-label">
          {latestJob.status === "completed"
            ? "Processing complete"
            : latestJob.status === "failed"
              ? (quotaLabels[latestJob.errorCode ?? ""] ??
                (latestJob.errorCode === "model_request_over_budget"
                  ? "This thought is larger than the daily model limit"
                  : latestJob.retrying
                    ? "Processing did not finish. It will be retried."
                    : "Processing needs attention"))
              : stalled
                ? "Still processing — refresh to check"
                : latestJob.status === "running"
                  ? "Understanding this thought…"
                  : "Waiting to process…"}
        </p>
      )}
      {detail?.answerIndex && (
        <p className="small-note">
          Not ready for answers yet. Your note is saved and searchable;{" "}
          {detail.answerIndex === "paused"
            ? "it will be prepared when model usage allows."
            : "preparing it will be retried."}
        </p>
      )}
      {detail?.current.map((memory) => (
        <article
          className="extracted-memory"
          data-testid="extracted-memory"
          key={memory.id}
        >
          <p className="basic-label">
            {memory.kind} · {memory.temporalState}
          </p>
          <p className="memory-quote">{memory.text}</p>
          {memory.github && (
            <GithubCitation
              source={memory.github}
              status={memory.claimStatus}
            />
          )}
          <p className="small-note">
            {memory.reviewState === "accepted"
              ? memory.reviewOrigin === "carried"
                ? "Accepted · carried from your earlier review"
                : "Reviewed by you"
              : memory.reviewState === "rejected"
                ? memory.reviewOrigin === "carried"
                  ? "Rejected · carried from your earlier review"
                  : "Rejected by you"
                : "Unreviewed"}{" "}
            ·{" "}
            {memory.attribution === "owner"
              ? "Owner statement"
              : memory.attribution === "third_party"
                ? "Third-party attribution"
                : "Attribution uncertain"}
          </p>
          <details>
            <summary>Source evidence</summary>
            <blockquote>{memory.quote}</blockquote>
            <p className="small-note">
              {memory.sourceKind === "correction"
                ? "User interpretation source"
                : memory.noteVersion
                  ? `Note revision ${memory.noteVersion}`
                  : "Original capture source"}{" "}
              · characters {memory.spanStart}–{memory.spanEnd}
              <br />
              Extracted {new Date(memory.extractedAt).toLocaleString()} ·{" "}
              {memory.processingVersion}
            </p>
          </details>
          <div className="review-actions">
            <button
              className="text-button"
              disabled={busy || memory.reviewState === "accepted"}
              onClick={() => void review(memory, "accepted")}
            >
              Accept interpretation
            </button>
            <button
              className="text-button"
              disabled={busy || memory.reviewState === "rejected"}
              onClick={() => void review(memory, "rejected")}
            >
              Reject interpretation
            </button>
            <button
              className="text-button"
              disabled={busy}
              onClick={() => void review(memory, "superseded")}
            >
              Mark superseded
            </button>
            <button
              className="text-button"
              disabled={busy}
              onClick={() => void review(memory, "active")}
            >
              Mark current
            </button>
          </div>
        </article>
      ))}
      {detail && detail.current.length === 0 && (
        <p className="small-note">
          No current durable interpretation is available. Your original is still
          kept exactly.
        </p>
      )}
      {detail && detail.relationships.length > 0 && (
        <details className="intelligence-disclosure">
          <summary>Connected memories</summary>
          {detail.relationships.map((link) => (
            <div className="connection" key={link.id}>
              <p>{link.rationale}</p>
              <p className="small-note">
                {link.type.replaceAll("_", " ")} ·{" "}
                {link.status === "accepted"
                  ? "Confirmed by you"
                  : link.status === "rejected"
                    ? "Rejected by you · hidden from recall and Explore"
                    : "Suggested, not user-confirmed"}
              </p>
              {link.evidence.map((source) => (
                <blockquote key={source.memoryId}>{source.quote}</blockquote>
              ))}
              {link.grounded ? (
                <p className="small-note">
                  Review this link in Related notes in the editor.
                </p>
              ) : (
                <div className="review-actions">
                  <button
                    className="text-button"
                    disabled={busy || link.status === "accepted"}
                    onClick={() => void reviewConnection(link, "accepted")}
                  >
                    Confirm connection
                  </button>
                  <button
                    className="text-button"
                    disabled={busy || link.status === "rejected"}
                    onClick={() => void reviewConnection(link, "rejected")}
                  >
                    Reject connection
                  </button>
                  {link.status !== "suggested" && (
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() => void reviewConnection(link, "suggested")}
                    >
                      Undo
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </details>
      )}
      {detail && (detail.history.length > 0 || detail.reviews.length > 0) && (
        <details className="intelligence-disclosure">
          <summary>Interpretation history</summary>
          {detail.history.map((memory) => (
            <div className="connection" key={memory.id}>
              <p>{memory.text}</p>
              <p className="small-note">
                Previous extraction · {memory.processingVersion} ·{" "}
                {new Date(memory.extractedAt).toLocaleString()}
              </p>
            </div>
          ))}
          {detail.reviews.map((review) => (
            <p className="small-note" key={review.id}>
              {review.origin === "carried"
                ? "Carried from your earlier review (reprocessing) #"
                : "Your review #"}
              {review.version}: {review.decision} ·{" "}
              {new Date(review.createdAt).toLocaleString()}
            </p>
          ))}
        </details>
      )}
      {mode !== "disabled" && (
        <button
          className="text-button"
          disabled={busy}
          onClick={() => void process()}
        >
          {detail?.jobs.length ? "Process again" : "Process this thought"}
        </button>
      )}
      {notice && (
        <p role="status" className="small-note">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
