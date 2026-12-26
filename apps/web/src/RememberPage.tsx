import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  CaptureList,
  MemoryEvidence,
  ModelMode,
  RecallResponse,
} from "@monolith/contracts";
import { api, askRecall } from "./api";
import {
  connectionSummary,
  directLocation,
  evidenceLocation,
  keywordLocation,
  passageLocation,
  type PassageLocation,
} from "./connection-evidence";
import { isPassageFallback, RecallPanel } from "./RecallPanel";
import { LinkArrow } from "./LinkArrow";
import "./remember.css";

type Turn = {
  id: number;
  question: string;
  priorQuestion: string | null;
  result: RecallResponse;
};
type Props = {
  revision: number;
  onOpen: (captureId: string, passage?: PassageLocation) => void;
  onExplore: (memoryIds: string[]) => void;
  initialQuestion?: string;
  mode: ModelMode;
  unavailable?: boolean;
};
const tabs = ["Sources", "Timeline", "Related"] as const;
const outdated = "You marked this outdated";
const corrected = "You corrected this note";
const headings = {
  answered: "Answer",
  partial: "Part of the answer",
  unknown: "Not in your notes",
  clarify: "Which one did you mean?",
  conflict: "Your notes disagree",
} satisfies Record<NonNullable<RecallResponse["disposition"]>, string>;

/**
 * Context for a follow-up to a notes answer: the earlier context, which names
 * the subject, then the latest question. The latest question stays whole.
 */
function followContext(turn: Turn) {
  const question = [...turn.question].slice(0, 350).join("").trim();
  if (turn.result.answerSource !== "notes" || !turn.priorQuestion)
    return question;
  const room = 350 - [...question].length - 1;
  const earlier = [...turn.priorQuestion]
    .slice(0, Math.max(0, room))
    .join("")
    .trim();
  return earlier ? `${earlier} ${question}` : question;
}
const date = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});

function boundedTitle(firstLine: string) {
  const points = [...firstLine];
  return points.length > 88
    ? points.slice(0, 88).join("").trimEnd() + "…"
    : firstLine;
}

function keywordExcerpt(text: string, query: string) {
  const plain = text.trim().replace(/\s+/gu, " ");
  const points = [...plain];
  const limit = 240;
  if (points.length <= limit) return plain;
  const lower = plain.toLowerCase();
  const normalizedQuery = query.toLowerCase();
  const candidates = [
    normalizedQuery,
    ...normalizedQuery.split(/\s+/u).filter((part) => part.length > 2),
  ];
  const match =
    candidates.map((part) => lower.indexOf(part)).find((index) => index >= 0) ??
    0;
  const start = Math.max(
    0,
    Math.min(points.length - limit, [...plain.slice(0, match)].length - 50),
  );
  const end = start + limit;
  return (
    (start ? "…" : "") +
    points.slice(start, end).join("").trim() +
    (end < points.length ? "…" : "")
  );
}

export function RememberPage({
  revision,
  onOpen,
  onExplore,
  initialQuestion = "",
  mode,
  unavailable,
}: Props) {
  const [question, setQuestion] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const [contextChoice, setContext] = useState<boolean | null>(null);
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState("");
  const recallController = useRef<AbortController | null>(null);
  const followInput = useRef<HTMLInputElement>(null);
  const askedFrom = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<(typeof tabs)[number]>("Sources");
  const [keywordQuery, setKeywordQuery] = useState<string | null>(null);
  const [keyword, setKeyword] = useState<CaptureList | null>(null);
  const [keywordPending, setKeywordPending] = useState(false);
  const [keywordError, setKeywordError] = useState("");
  const keywordController = useRef<AbortController | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const initial = useRef("");
  const active =
    keywordQuery === null
      ? turns.find((turn) => turn.id === selected)
      : undefined;
  const result = active?.result;
  const notes = result?.answerSource === "notes";
  const fallback = !!result && isPassageFallback(result);
  // On by default for an answer from notes; the owner's own choice wins.
  const context = contextChoice ?? notes;
  const keywordCursor = keyword?.nextCursor;
  const searchDisabled =
    !question.trim() ||
    !!pending ||
    (keywordPending && question.trim() === keywordQuery);

  useEffect(() => {
    setSlow(false);
    if (!pending) return;
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, [pending]);
  useLayoutEffect(() => {
    ++sequence.current;
    recallController.current?.abort();
    if (active || pending) {
      setInvalidated(true);
      setQuestion((value) => value || pending || active?.question || "");
    }
    setTurns([]);
    setSelected(null);
    setPending("");
    setError("");
    setContext(null);
    if (keywordQuery !== null) void loadKeywords(keywordQuery);
  }, [revision]);
  useEffect(
    () => () => {
      ++sequence.current;
      keywordController.current?.abort();
      recallController.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (initialQuestion && initialQuestion !== initial.current) {
      initial.current = initialQuestion;
      setQuestion([...initialQuestion].slice(0, 500).join(""));
    }
  }, [initialQuestion]);

  async function loadKeywords(value: string, cursor?: string) {
    const clean = value.trim();
    if (!clean) return;
    keywordController.current?.abort();
    const controller = new AbortController();
    keywordController.current = controller;
    setKeywordQuery(clean);
    setKeywordPending(true);
    setKeywordError("");
    setInvalidated(false);
    setError("");
    if (!cursor) setKeyword(null);
    const params = new URLSearchParams({ q: clean });
    if (cursor) params.set("cursor", cursor);
    try {
      const response = await api<CaptureList>(`/api/captures?${params}`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setKeyword((previous) => ({
        ...response,
        captures:
          cursor && previous
            ? [...previous.captures, ...response.captures]
            : response.captures,
      }));
    } catch (cause) {
      if (!controller.signal.aborted)
        setKeywordError(
          cause instanceof Error
            ? cause.message
            : "Search is unavailable. Please retry.",
        );
    } finally {
      if (!controller.signal.aborted) setKeywordPending(false);
    }
  }

  function clearKeywords() {
    keywordController.current?.abort();
    setKeywordQuery(null);
    setKeyword(null);
    setKeywordPending(false);
    setKeywordError("");
  }

  function clearSearch() {
    clearKeywords();
    setQuestion("");
    setFollowUp("");
    setSelected(null);
    setContext(null);
    setInvalidated(false);
    setError("");
    searchInput.current?.focus();
  }

  async function ask(value: string, follow = false) {
    const clean = value.trim();
    if (!clean || pending) return;
    if (follow && context && active && [...clean].length > 350) {
      setError(
        "Use up to 350 characters with retrieval context, or turn context off. Your full question is preserved.",
      );
      return;
    }
    const priorQuestion =
      follow && context && active ? followContext(active) : null;
    const id = ++sequence.current;
    clearKeywords();
    setInvalidated(false);
    setPending(clean);
    setError("");
    setFailed("");
    const controller = new AbortController();
    recallController.current = controller;
    askedFrom.current = follow ? followInput.current : searchInput.current;
    try {
      const response = await askRecall(
        priorQuestion
          ? { question: clean, context: priorQuestion }
          : { question: clean },
        controller.signal,
      );
      if (id !== sequence.current) return;
      setTurns((items) => [
        ...items,
        { id, question: clean, priorQuestion, result: response },
      ]);
      setSelected(id);
      setQuestion(clean);
      setFollowUp("");
      setTab("Sources");
    } catch (cause) {
      if (id === sequence.current) {
        const signedOut =
          cause instanceof Error && cause.message.includes("session");
        setFailed(signedOut ? "" : clean);
        setError(
          signedOut
            ? cause.message
            : "Could not retrieve your memories. Your question is still here; please retry.",
        );
      }
    } finally {
      if (id === sequence.current) setPending("");
    }
  }

  function cancel() {
    ++sequence.current;
    recallController.current?.abort();
    setPending("");
    // The field is disabled until the next paint.
    requestAnimationFrame(() => askedFrom.current?.focus());
  }

  function inspect(item: MemoryEvidence) {
    onOpen(item.captureId, evidenceLocation(item));
  }

  const directPassages = result?.directPassages ?? [];
  const contextualContent = result && (
    <>
      <div className="remember-tabs" role="tablist" aria-label="Recall context">
        {tabs.map((name, index) => (
          <button
            key={name}
            id={`remember-tab-${name}`}
            type="button"
            role="tab"
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            onKeyDown={(event) => {
              const next =
                event.key === "ArrowRight"
                  ? tabs[(index + 1) % tabs.length]
                  : event.key === "ArrowLeft"
                    ? tabs[(index + tabs.length - 1) % tabs.length]
                    : event.key === "Home"
                      ? tabs[0]
                      : event.key === "End"
                        ? tabs[tabs.length - 1]
                        : undefined;
              if (next) {
                event.preventDefault();
                setTab(next);
                document.getElementById(`remember-tab-${next}`)?.focus();
              }
            }}
            aria-controls="remember-context-content"
            onClick={() => setTab(name)}
          >
            {name}
            {name === "Sources"
              ? ` (${result.evidence.length + directPassages.length})`
              : ""}
          </button>
        ))}
      </div>
      <div
        id="remember-context-content"
        role="tabpanel"
        aria-labelledby={`remember-tab-${tab}`}
        className="remember-context-content"
      >
        {tab === "Sources" &&
          (result.evidence.length ? (
            result.evidence.map((item, index) => (
              <button
                className="remember-source"
                key={item.id}
                aria-label={"Inspect source " + (index + 1)}
                aria-describedby={`remember-source-${index}-origin remember-source-${index}-quote`}
                onClick={() => inspect(item)}
              >
                <span
                  className="remember-eyebrow"
                  id={`remember-source-${index}-origin`}
                >
                  <time dateTime={item.capturedAt}>
                    {date.format(new Date(item.capturedAt))}
                  </time>
                  {" · "}
                  {item.sourceKind === "correction"
                    ? "Interpretation source"
                    : item.noteVersion
                      ? "Note revision"
                      : "Original capture"}
                </span>
                <span
                  className="remember-quotation"
                  id={`remember-source-${index}-quote`}
                >
                  {item.quote}
                </span>
                <span className="remember-muted">
                  {item.reviewState === "accepted"
                    ? item.reviewOrigin === "carried"
                      ? "Accepted · carried from your earlier review"
                      : "Reviewed by you"
                    : "Extracted interpretation · unreviewed"}{" "}
                  ·{" "}
                  {item.attribution === "owner"
                    ? "Owner statement"
                    : item.attribution === "third_party"
                      ? "Third-party statement"
                      : "Uncertain attribution"}{" "}
                  · {item.temporalState}
                </span>
                <span className="remember-source-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            ))
          ) : directPassages.length === 0 ? (
            <p>No attributable sources were retrieved.</p>
          ) : null)}
        {tab === "Sources" && notes && directPassages.length > 0 && (
          <ol className="notes-sources" aria-label="Cited note passages">
            {directPassages.map((item, index) => (
              <li key={index}>
                <button
                  type="button"
                  className="remember-source"
                  onClick={() => onOpen(item.captureId, directLocation(item))}
                >
                  <span className="remember-eyebrow">
                    {index + 1}
                    {" · "}
                    <time dateTime={item.capturedAt}>
                      {date.format(new Date(item.capturedAt))}
                    </time>
                    {item.correctionId && " · Your correction"}
                  </span>
                  <span className="remember-quotation">{item.quote}</span>
                  {item.hasOwnerCorrection && (
                    <span className="remember-outdated">{corrected}</span>
                  )}
                  {item.markedOutdated && (
                    <span className="remember-outdated">{outdated}</span>
                  )}
                  <span className="remember-source-arrow" aria-hidden="true">
                    →
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {tab === "Sources" && !notes && directPassages.length > 0 && (
          <section aria-label="Matching note passages">
            {directPassages.map((item) => (
              <button
                type="button"
                className="remember-source"
                key={`${item.captureId}:${item.correctionId}:${item.spanStart}`}
                onClick={() => onOpen(item.captureId, directLocation(item))}
              >
                <span className="remember-eyebrow">
                  Matching passage ·{" "}
                  {item.correctionId
                    ? "Your correction"
                    : item.noteVersion
                      ? "Note revision"
                      : "Original capture"}
                  {" · "}
                  <time dateTime={item.capturedAt}>
                    {date.format(new Date(item.capturedAt))}
                  </time>
                </span>
                <span className="remember-quotation">{item.quote}</span>
                {item.hasOwnerCorrection && (
                  <span className="remember-outdated">{corrected}</span>
                )}
                {item.markedOutdated && (
                  <span className="remember-outdated">{outdated}</span>
                )}
                <span className="remember-source-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            ))}
          </section>
        )}
        {tab === "Timeline" &&
          (result.evidence.length ? (
            [...result.evidence]
              .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
              .map((item) => (
                <button
                  className="remember-source"
                  key={item.id}
                  onClick={() => inspect(item)}
                >
                  <time dateTime={item.capturedAt} className="remember-eyebrow">
                    {date.format(new Date(item.capturedAt))}
                  </time>
                  <span className="remember-quotation">{item.quote}</span>
                  <span className="remember-muted">{item.temporalState}</span>
                </button>
              ))
          ) : directPassages.length ? (
            [...directPassages]
              .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
              .map((item, index) => (
                <button
                  type="button"
                  className="remember-source"
                  key={index}
                  onClick={() => onOpen(item.captureId, directLocation(item))}
                >
                  <time dateTime={item.capturedAt} className="remember-eyebrow">
                    {date.format(new Date(item.capturedAt))}
                  </time>
                  <span className="remember-quotation">{item.quote}</span>
                  {item.correctionId && (
                    <span className="remember-muted">Your correction</span>
                  )}
                  {item.hasOwnerCorrection && (
                    <span className="remember-outdated">{corrected}</span>
                  )}
                  {item.markedOutdated && (
                    <span className="remember-outdated">{outdated}</span>
                  )}
                </button>
              ))
          ) : (
            <p>No source dates to show.</p>
          ))}
        {tab === "Related" &&
          (result.relationships.length ? (
            result.relationships.map((link) => (
              <article className="remember-related" key={link.id}>
                <p>{link.rationale}</p>
                <p className="remember-muted">{connectionSummary(link)}</p>
                {link.evidence.length > 0 && (
                  <details>
                    <summary>Supporting passages</summary>
                    {link.evidence.map((passage) => (
                      <blockquote key={passage.memoryId}>
                        {passage.quote}
                        <button
                          type="button"
                          className="text-button"
                          onClick={() =>
                            onOpen(passage.captureId, passageLocation(passage))
                          }
                        >
                          Open supporting passage <LinkArrow />
                        </button>
                      </blockquote>
                    ))}
                  </details>
                )}
              </article>
            ))
          ) : (
            <p>No supported connections were returned for this question.</p>
          ))}
      </div>
      {result.evidence.length > 0 && (
        <button
          className="text-button remember-explore"
          onClick={() =>
            onExplore([...new Set(result.evidence.map((item) => item.id))])
          }
        >
          Explore these memories <LinkArrow />
        </button>
      )}
    </>
  );

  return (
    <section
      className={`remember-page${result ? " remember-active" : ""}`}
      aria-label="Remember"
    >
      <div className="remember-search">
        <h1>Remember</h1>
        <form
          className="remember-question-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === "disabled") void loadKeywords(question);
            else void ask(question);
          }}
        >
          <div className="remember-input-shell">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            >
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m15.5 15.5 4.5 4.5" />
            </svg>
            <input
              ref={searchInput}
              aria-label="Your memory question"
              placeholder={
                mode === "disabled"
                  ? "Search notes…"
                  : "Search notes or ask a question…"
              }
              value={question}
              onChange={(event) =>
                setQuestion([...event.target.value].slice(0, 500).join(""))
              }
              disabled={!!pending}
            />
            {question && (
              <button
                type="button"
                className="remember-icon-button"
                aria-label="Clear search"
                disabled={!!pending}
                onClick={clearSearch}
              >
                <span aria-hidden="true">×</span>
              </button>
            )}
            <button
              className="remember-icon-button"
              aria-label={
                mode === "disabled" ? "Search text" : "Submit memory question"
              }
              title={mode === "disabled" ? "Search text" : "Ask a question"}
              disabled={searchDisabled}
              type="submit"
            >
              <span aria-hidden="true">→</span>
            </button>
          </div>
          {[...question].length >= 500 && (
            <p className="remember-muted" aria-live="polite">
              A question holds up to 500 characters. Text past that limit is not
              added.
            </p>
          )}
          <div className="remember-search-actions">
            {mode === "disabled" ? (
              <button
                type="button"
                className="text-button"
                disabled={!question.trim() || !!pending || keywordPending}
                onClick={() => void ask(question)}
              >
                Ask from sources
              </button>
            ) : (
              <button
                type="button"
                className="text-button"
                disabled={searchDisabled}
                onClick={() => void loadKeywords(question)}
              >
                Search text
              </button>
            )}
            {(unavailable || mode === "disabled") && (
              <p className="remember-muted">
                {unavailable
                  ? "Processing status unavailable."
                  : "AI processing disabled."}
              </p>
            )}
          </div>
        </form>
        {invalidated && (
          <p role="status" className="remember-muted">
            Your notes changed. Ask again for current evidence.
          </p>
        )}
      </div>
      {keywordQuery !== null && (
        <section
          aria-label="Search results"
          className="remember-keywords"
          aria-busy={keywordPending}
        >
          <p className="sr-only" aria-live="polite">
            {!keywordPending && !keywordError && keyword
              ? `${keyword.captures.length}${keyword.nextCursor ? " or more" : ""} ${keyword.captures.length === 1 && !keyword.nextCursor ? "note" : "notes"} found.`
              : ""}
          </p>
          {keywordPending && (
            <p role="status" className="remember-muted">
              Searching your notes…
            </p>
          )}
          {keywordError && (
            <p role="alert" className="remember-error">
              {keywordError}
            </p>
          )}
          {!!keyword?.captures.length && (
            <ol>
              {keyword.captures.map((item) => {
                const text = (item.currentText ?? item.originalText).trim();
                const [firstLine, ...remainingLines] = text.split(/\r?\n/u);
                const title = boundedTitle(
                  item.title || firstLine || "Untitled note",
                );
                const snippet = keywordExcerpt(
                  item.title || !remainingLines.length || title !== firstLine
                    ? text
                    : remainingLines.join("\n"),
                  keywordQuery,
                );
                return (
                  <li key={item.id}>
                    <h2>
                      <button
                        onClick={() => {
                          // Offsets are into the stored text, so it is not trimmed.
                          const at = keywordLocation(
                            item.currentText ?? item.originalText,
                            keywordQuery,
                          );
                          onOpen(
                            item.id,
                            at && { version: item.noteVersion ?? 0, ...at },
                          );
                        }}
                      >
                        {title}
                      </button>
                    </h2>
                    {snippet && snippet !== title && <p>{snippet}</p>}
                    <time dateTime={item.capturedAt}>
                      {date.format(new Date(item.capturedAt))}
                    </time>
                  </li>
                );
              })}
            </ol>
          )}
          {!keywordPending &&
            !keywordError &&
            keyword?.captures.length === 0 && (
              <p>No matching notes. Try a word you remember using.</p>
            )}
          {keywordCursor && (
            <button
              className="text-button"
              disabled={keywordPending}
              onClick={() => void loadKeywords(keywordQuery, keywordCursor)}
            >
              Load more
            </button>
          )}
        </section>
      )}
      {(active || pending || error) && (
        <div className="remember-response">
          <div className="remember-editorial">
            <div className="remember-conversation" aria-busy={!!pending}>
              <p className="sr-only" aria-live="polite">
                {result && !pending ? "Answer ready." : ""}
              </p>
              {pending && (
                <div className="remember-progress">
                  <p className="remember-loading" role="status">
                    {slow
                      ? "Still reading your notes… An answer often takes up to half a minute."
                      : "Looking for supporting notes…"}
                  </p>
                  <button
                    type="button"
                    className="text-button"
                    onClick={cancel}
                  >
                    Cancel
                  </button>
                </div>
              )}
              {error && (
                <div className="remember-failure">
                  <p role="alert" className="remember-error">
                    {error}
                  </p>
                  {failed && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void loadKeywords(failed)}
                    >
                      Search text
                    </button>
                  )}
                </div>
              )}
              {result && !pending && (
                <>
                  <h2>
                    {notes
                      ? headings[result.disposition ?? "answered"]
                      : !fallback
                        ? "Answer"
                        : result.evidence.length || directPassages.length
                          ? "Matching passages"
                          : "No written answer"}
                  </h2>
                  <RecallPanel
                    result={result}
                    onOpen={onOpen}
                    showEvidence={false}
                  />
                  {active?.priorQuestion && (
                    <details className="remember-query">
                      <summary>Retrieval context used</summary>
                      <p>
                        <strong>Prior question:</strong> {active.priorQuestion}
                      </p>
                      <p>
                        <strong>Current question:</strong> {active.question}
                      </p>
                    </details>
                  )}
                </>
              )}
            </div>
            {active && (
              <form
                className="remember-follow-up"
                onSubmit={(event) => {
                  event.preventDefault();
                  void ask(followUp, true);
                }}
              >
                <div className="remember-input-shell">
                  <input
                    ref={followInput}
                    aria-label="Your follow-up question"
                    placeholder="Ask a follow-up…"
                    value={followUp}
                    onChange={(event) =>
                      setFollowUp(
                        [...event.target.value]
                          .slice(0, context ? 350 : 500)
                          .join(""),
                      )
                    }
                    disabled={!!pending}
                  />
                  <button
                    className="remember-icon-button"
                    aria-label="Submit follow-up question"
                    type="submit"
                    disabled={!followUp.trim() || !!pending}
                  >
                    <span aria-hidden="true">→</span>
                  </button>
                </div>
                {[...followUp].length >= (context ? 350 : 500) && (
                  <p className="remember-muted" aria-live="polite">
                    This follow-up holds up to {context ? 350 : 500} characters.
                    Text past that limit is not added.
                  </p>
                )}
                <label className="remember-context-choice">
                  <input
                    type="checkbox"
                    checked={context}
                    onChange={(event) => setContext(event.target.checked)}
                  />
                  Include the previous question as retrieval context (up to 350
                  characters)
                </label>
              </form>
            )}
          </div>
          {result && !pending && (
            <details
              className="remember-context-panel"
              open={
                window.matchMedia("(min-width: 761px)").matches ||
                (directPassages.length > 0 &&
                  (fallback || result.evidence.length === 0))
              }
            >
              <summary>
                Sources & context <span aria-hidden="true">⌄</span>
              </summary>
              {contextualContent}
            </details>
          )}
        </div>
      )}
      {turns.length > 0 && (
        <details className="remember-session">
          <summary>This session</summary>
          <nav aria-label="This session">
            {[...turns].reverse().map((turn) => (
              <button
                key={turn.id}
                aria-current={active?.id === turn.id ? "true" : undefined}
                onClick={() => {
                  clearKeywords();
                  setSelected(turn.id);
                  setQuestion(turn.question);
                  setFollowUp("");
                  setError("");
                  setTab("Sources");
                }}
                disabled={!!pending}
              >
                {turn.question} <LinkArrow />
              </button>
            ))}
          </nav>
        </details>
      )}
    </section>
  );
}
