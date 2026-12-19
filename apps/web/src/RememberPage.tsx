import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ModelMode, RecallResponse } from "@monolith/contracts";
import { api } from "./api";
import { RecallPanel } from "./RecallPanel";
import { LinkArrow } from "./LinkArrow";
import "./remember.css";

type Turn = {
  id: number;
  question: string;
  /** The previous question sent as separate retrieval context, when the user opted in. */
  priorQuestion: string | null;
  result: RecallResponse;
};
type Props = {
  revision: number;
  onOpen: (
    captureId: string,
    passage?: { version: number; start: number; end: number },
  ) => void;
  onKeyword: (value: string) => void;
  onExplore: (memoryIds: string[]) => void;
  initialQuestion?: string;
  mode: ModelMode;
  unavailable?: boolean;
};
const prompts = [
  "What ideas have I been exploring?",
  "What decisions have I made recently?",
  "What would I like to revisit?",
];

export function RememberPage({
  revision,
  onOpen,
  onKeyword,
  onExplore,
  initialQuestion = "",
  mode,
  unavailable,
}: Props) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const [context, setContext] = useState(false);
  const [tab, setTab] = useState<"Sources" | "Timeline" | "Related">("Sources");
  const sequence = useRef(0);
  const initial = useRef("");
  const active = turns.find((turn) => turn.id === selected);
  const result = active?.result;
  const occupied = !!active || !!pending || !!error;
  useLayoutEffect(() => {
    ++sequence.current;
    if (active || pending) {
      setInvalidated(true);
      setQuestion((value) => value || pending || active?.question || "");
    }
    setTurns([]);
    setSelected(null);
    setPending("");
    setError("");
    setContext(false);
  }, [revision]);
  useEffect(
    () => () => {
      ++sequence.current;
    },
    [],
  );
  useEffect(() => {
    if (initialQuestion && initialQuestion !== initial.current) {
      initial.current = initialQuestion;
      setQuestion(initialQuestion.slice(0, 500));
    }
  }, [initialQuestion]);

  async function ask(value: string) {
    const clean = value.trim();
    if (!clean || pending) return;
    if (context && active && clean.length > 350) {
      setError(
        "Use up to 350 characters with retrieval context, or turn context off. Your full question is preserved.",
      );
      return;
    }
    // The prior question travels as a separate, weaker signal, never mixed into the question text.
    // Store exactly what is sent (and later shown): the server accepts at most 350 characters.
    const priorQuestion =
      context && active ? active.question.slice(0, 350).trim() : null;
    const id = ++sequence.current;
    setInvalidated(false);
    setPending(clean);
    setError("");
    try {
      const response = await api<RecallResponse>(
        "/api/recall",
        {
          method: "POST",
          body: JSON.stringify(
            priorQuestion
              ? { question: clean, context: priorQuestion }
              : { question: clean },
          ),
        },
        30000,
      );
      if (id !== sequence.current) return;
      setTurns((items) => [
        ...items,
        { id, question: clean, priorQuestion, result: response },
      ]);
      setSelected(id);
      setQuestion("");
    } catch (cause) {
      if (id === sequence.current)
        setError(
          cause instanceof Error && cause.message.includes("session")
            ? cause.message
            : "Could not retrieve your memories. Your question is still here; please retry.",
        );
    } finally {
      if (id === sequence.current) setPending("");
    }
  }

  const contextualContent = result && (
    <>
      <div className="remember-tabs" role="tablist" aria-label="Recall context">
        {(["Sources", "Timeline", "Related"] as const).map((name) => (
          <button
            key={name}
            id={`remember-tab-${name}`}
            type="button"
            role="tab"
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            onKeyDown={(event) => {
              const names = ["Sources", "Timeline", "Related"] as const;
              const position = names.indexOf(name);
              const next =
                event.key === "ArrowRight"
                  ? names[(position + 1) % 3]
                  : event.key === "ArrowLeft"
                    ? names[(position + 2) % 3]
                    : event.key === "Home"
                      ? names[0]
                      : event.key === "End"
                        ? names[2]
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
            {name === "Sources" ? ` · ${result.evidence.length}` : ""}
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
                onClick={() =>
                  onOpen(
                    item.captureId,
                    item.sourceKind === "capture"
                      ? {
                          version: item.noteVersion ?? 0,
                          start: item.spanStart,
                          end: item.spanEnd,
                        }
                      : undefined,
                  )
                }
              >
                <span className="remember-eyebrow">
                  [{index + 1}]{" "}
                  {item.sourceKind === "correction"
                    ? "Interpretation source"
                    : item.noteVersion
                      ? "Note revision"
                      : "Original capture"}
                </span>
                <span>{item.quote}</span>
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
                <span className="remember-muted">
                  {new Date(item.capturedAt).toLocaleDateString()} · Inspect
                  source <LinkArrow />
                </span>
              </button>
            ))
          ) : (
            <p>No attributable sources were retrieved.</p>
          ))}
        {tab === "Timeline" &&
          (result.evidence.length ? (
            [...result.evidence]
              .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
              .map((item) => (
                <button
                  className="remember-source"
                  key={item.id}
                  onClick={() =>
                    onOpen(
                      item.captureId,
                      item.sourceKind === "capture"
                        ? {
                            version: item.noteVersion ?? 0,
                            start: item.spanStart,
                            end: item.spanEnd,
                          }
                        : undefined,
                    )
                  }
                >
                  <time dateTime={item.capturedAt}>
                    {new Date(item.capturedAt).toLocaleDateString()}
                  </time>
                  <span>{item.quote}</span>
                  <span className="remember-muted">{item.temporalState}</span>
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
                <p className="remember-muted">
                  {link.status === "accepted"
                    ? "Confirmed by you."
                    : "Suggested · Interpretation, not a confirmed fact."}
                </p>
              </article>
            ))
          ) : (
            <p>No supported connections were returned for this question.</p>
          ))}
      </div>
      {result.evidence.length > 0 && (
        <button
          className="remember-explore"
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
      className={`remember-page ${occupied ? "remember-active" : "remember-empty"}`}
      aria-label="Remember"
    >
      <div className="remember-editorial">
        <div className="remember-intro">
          <p className="remember-eyebrow">REMEMBER</p>
          <h1>
            {occupied ? (
              "A little more clarity."
            ) : (
              <>
                What would you like
                <br />
                to remember?
              </>
            )}
          </h1>
          {!occupied && (
            <p className="remember-subtitle">
              Ask anything. Your memories, ideas, decisions, and experiences —
              connected and ready.
            </p>
          )}
        </div>
        {occupied && (
          <div
            className="remember-conversation"
            aria-live="polite"
            aria-busy={!!pending}
          >
            <p className="remember-eyebrow">YOUR QUESTION</p>
            <h2>{pending || active?.question || question}</h2>
            {pending && (
              <p className="remember-loading" role="status">
                Looking through your memories…
              </p>
            )}
            {error && (
              <p role="alert" className="remember-error">
                {error}
              </p>
            )}
            {active && !pending && (
              <>
                <RecallPanel
                  result={active.result}
                  onOpen={onOpen}
                  showEvidence={false}
                />
                {active.priorQuestion && (
                  <details className="remember-query">
                    <summary>Retrieval context used</summary>
                    <p>
                      <strong>Prior question:</strong> {active.priorQuestion}
                    </p>
                    <p>
                      <strong>Current question:</strong> {active.question}
                    </p>
                    <p>
                      Context guides source retrieval. Answers are grounded in
                      returned sources; this is not a stored conversation.
                    </p>
                  </details>
                )}
              </>
            )}
          </div>
        )}
        <form
          className="remember-question-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === "disabled") {
              setInvalidated(false);
              onKeyword(question.trim());
            } else void ask(question);
          }}
        >
          <div className="remember-input-shell">
            <span aria-hidden="true" className="remember-input-spark">
              ✧
            </span>
            <input
              aria-label={
                occupied ? "Your follow-up question" : "Your memory question"
              }
              placeholder={
                occupied ? "Ask a follow-up question…" : "Ask Monolith anything"
              }
              maxLength={context && active ? 350 : 500}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              disabled={!!pending}
            />
            <button
              aria-label={
                mode === "disabled"
                  ? "Search text"
                  : occupied
                    ? "Submit follow-up question"
                    : "Submit memory question"
              }
              title={mode === "disabled" ? "Search text" : "Ask Monolith"}
              disabled={!question.trim() || !!pending}
              type="submit"
            >
              ↑
            </button>
          </div>
          {mode === "disabled" ? (
            <button
              type="button"
              className="text-button"
              disabled={!question.trim() || !!pending}
              onClick={() => void ask(question)}
            >
              Ask from sources
            </button>
          ) : (
            <button
              type="button"
              className="text-button"
              disabled={!question.trim()}
              onClick={() => onKeyword(question.trim())}
            >
              Search text
            </button>
          )}
          {active && (
            <label className="remember-context-choice">
              <input
                type="checkbox"
                checked={context}
                onChange={(event) => {
                  setContext(event.target.checked);
                }}
              />
              Include the previous question as retrieval context (up to 350
              characters)
            </label>
          )}
          <p className="remember-capability">
            {unavailable
              ? "Text search · Processing status unavailable."
              : mode === "disabled"
                ? "Text search · AI processing disabled."
                : mode === "fixture"
                  ? "Development fixture mode · live model quality is not verified."
                  : "Grounded in your memories. Inspect the sources behind every answer."}
          </p>
        </form>
        {invalidated && (
          <p role="status" className="remember-capability">
            Your notes changed. Ask again for current evidence.
          </p>
        )}
        {!occupied && mode !== "disabled" && (
          <div className="remember-prompts">
            <p className="remember-eyebrow">
              A FEW WAYS TO BEGIN · GENERAL PROMPTS
            </p>
            <div>
              {prompts.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => {
                    setQuestion(prompt);
                    void ask(prompt);
                  }}
                >
                  {prompt}
                  <LinkArrow />
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.length > 0 && (
          <nav className="remember-session" aria-label="This session">
            <p className="remember-eyebrow">THIS SESSION</p>
            {[...turns].reverse().map((turn) => (
              <button
                key={turn.id}
                aria-current={selected === turn.id ? "true" : undefined}
                onClick={() => {
                  setSelected(turn.id);
                  setError("");
                }}
                disabled={!!pending}
              >
                {turn.question}
                <LinkArrow />
              </button>
            ))}
          </nav>
        )}
      </div>
      {result && !pending && (
        <details
          className="remember-context-panel"
          open={
            typeof window !== "undefined" &&
            window.matchMedia("(min-width: 761px)").matches
          }
        >
          <summary>
            Sources & context <span aria-hidden="true">⌄</span>
          </summary>
          {contextualContent}
        </details>
      )}
    </section>
  );
}
