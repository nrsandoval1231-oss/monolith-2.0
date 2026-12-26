import { GithubCitation } from "./GithubCitation";
import {
  directLocation,
  evidenceLocation,
  type PassageLocation,
} from "./connection-evidence";
import type { RecallResponse } from "@monolith/contracts";

type OpenSource = (id: string, passage?: PassageLocation) => void;

function citedAnswer(
  answer: string,
  evidence: RecallResponse["evidence"],
  onOpen: OpenSource,
  permitted?: readonly number[],
) {
  const parts = [];
  let start = 0;
  for (const marker of answer.matchAll(/\[(\d+)\](?=\n|$)/g)) {
    const citation = Number(marker[1]);
    const source = evidence[citation - 1];
    // The retrieval service appends citations after exact quoted passages.
    // A bracketed number written inside a note is kept as ordinary text.
    if (
      !source ||
      (permitted && !permitted.includes(citation)) ||
      !answer.slice(0, marker.index).endsWith(`“${source.quote}” `)
    )
      continue;
    parts.push(answer.slice(start, marker.index));
    parts.push(
      <button
        type="button"
        className="recall-citation"
        key={marker.index}
        aria-label={`Open cited passage ${marker[1]}`}
        onClick={() => onOpen(source.captureId, evidenceLocation(source))}
      >
        {marker[0]}
      </button>,
    );
    start = marker.index + marker[0].length;
  }
  return [...parts, answer.slice(start)];
}

const savedDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});

/** When the cited text was saved, and when the note was captured if another day. */
function citedDate(passage: { capturedAt: string; savedAt?: string }) {
  const captured = savedDate.format(new Date(passage.capturedAt));
  if (!passage.savedAt) return `note captured ${captured}`;
  const saved = savedDate.format(new Date(passage.savedAt));
  return saved === captured
    ? `note saved ${saved}`
    : `note saved ${saved}, captured ${captured}`;
}

/** An answer written from the owner's notes: one paragraph per claim, each cited. */
function NotesAnswer({
  result,
  onOpen,
}: {
  result: RecallResponse;
  onOpen: OpenSource;
}) {
  const passages = result.directPassages ?? [];
  const parts = result.parts?.length
    ? result.parts
    : [{ text: result.answer, passages: [] }];
  return (
    <div className="recall-answer notes-answer" data-testid="recall-answer">
      {parts.map((part, index) => {
        const cited = [...new Set(part.passages)].filter(
          (number) => passages[number - 1],
        );
        // Keep the first citation on the same line as the word it supports.
        const tail = cited.length
          ? (/\S{1,24}$/u.exec(part.text)?.[0] ?? "")
          : "";
        // Targets reach away from each other, so neighbours sit close.
        const reach = (position: number) =>
          cited.length === 1
            ? "center"
            : cited.length === 2
              ? position === 0
                ? "before"
                : "after"
              : "spaced";
        const citations = cited.map((number, position) => {
          const passage = passages[number - 1]!;
          return (
            <button
              type="button"
              className="notes-citation"
              data-reach={reach(position)}
              key={number}
              aria-label={`Open cited passage ${number}, ${citedDate(passage)}`}
              onClick={() => onOpen(passage.captureId, directLocation(passage))}
            >
              <span>{number}</span>
            </button>
          );
        });
        return (
          <p key={index}>
            {part.text.slice(0, part.text.length - tail.length)}
            <span className="notes-citation-anchor">
              {tail}
              {citations.slice(0, 2)}
            </span>
            {citations.slice(2)}
          </p>
        );
      })}
    </div>
  );
}

/** Shown when the server could not write an answer; the server also lists it under uncertainties. */
const UNAVAILABLE =
  "Written answers are unavailable right now. Showing matching passages instead.";
export const isPassageFallback = (result: RecallResponse) =>
  result.fallback === "unavailable";

/** Render cited recall and uncertainty without upgrading model interpretations to confirmed personal facts. */
export function RecallPanel({
  result,
  onOpen,
  showEvidence = true,
}: {
  result: RecallResponse;
  onOpen: OpenSource;
  showEvidence?: boolean;
}) {
  const notes = result.answerSource === "notes";
  if (notes) showEvidence = false;
  const fallback = isPassageFallback(result);
  const passages = result.directPassages?.length ?? 0;
  // With no memories cited, the older "no evidence" sentence would contradict
  // the passages listed beside it.
  const passagesOnly = fallback && result.evidence.length === 0;
  const uncertainties = result.uncertainties.filter(
    (item) => item !== UNAVAILABLE,
  );
  return (
    <section aria-label="Memory recall">
      {!notes && !fallback && (
        <p className="basic-label">SOURCE-GROUNDED RECALL</p>
      )}
      {fallback && (
        <p className="recall-unavailable">
          {!passagesOnly || passages
            ? UNAVAILABLE
            : "Written answers are unavailable right now, and no matching passages were found."}
        </p>
      )}
      {result.mode === "fixture" && (
        <p className="small-note">
          Deterministic fixture recall · live model not verified.
        </p>
      )}
      {result.mode === "disabled" && (
        <p className="small-note">
          Keyword evidence only · semantic model disabled.
        </p>
      )}
      {passagesOnly ? null : notes ? (
        <NotesAnswer result={result} onOpen={onOpen} />
      ) : (
        <div className="recall-answer" data-testid="recall-answer">
          {showEvidence
            ? result.answer
            : result.parts?.length
              ? result.parts.map((part, index) => (
                  <div key={index}>
                    {citedAnswer(
                      part.text,
                      result.evidence,
                      onOpen,
                      part.citations,
                    )}
                  </div>
                ))
              : citedAnswer(result.answer, result.evidence, onOpen)}
        </div>
      )}
      {!notes &&
        !fallback &&
        !showEvidence &&
        result.evidence.length === 0 &&
        !!result.directPassages?.length && (
          <p className="small-note">
            Matching original passages are available under Sources.
          </p>
        )}
      {uncertainties.length > 0 && (
        <div className="uncertainty-note">
          <h3>What remains uncertain</h3>
          <ul>
            {uncertainties.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {showEvidence && (
        <ol className="recall-evidence">
          {result.evidence.map((item, index) => (
            <li key={item.id}>
              <p className="basic-label">
                [{index + 1}] {item.kind} · {item.temporalState}
              </p>
              <blockquote>{item.quote}</blockquote>
              {item.github && (
                <GithubCitation
                  source={item.github}
                  status={item.claimStatus}
                />
              )}
              <p className="small-note">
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
                ·{" "}
                {item.sourceKind === "correction"
                  ? "User interpretation source"
                  : "Original capture source"}{" "}
                · {new Date(item.capturedAt).toLocaleDateString()}
              </p>
              <button
                className="text-button"
                aria-label={"Inspect source " + (index + 1)}
                onClick={() =>
                  onOpen(
                    item.captureId,
                    item.sourceKind === "correction"
                      ? evidenceLocation(item)
                      : undefined,
                  )
                }
              >
                {item.sourceKind === "correction"
                  ? "Inspect interpretation source →"
                  : "Inspect original source →"}
              </button>
            </li>
          ))}
        </ol>
      )}
      {showEvidence && result.relationships.length > 0 && (
        <details className="intelligence-disclosure">
          <summary>Suggested connections</summary>
          {result.relationships.map((link) => (
            <div className="connection" key={link.id}>
              <p>{link.rationale}</p>
              <p className="small-note">
                {link.type.replaceAll("_", " ")} ·{" "}
                {link.status === "accepted"
                  ? "confirmed by you"
                  : "suggested. This is an interpretation, not a confirmed fact."}
              </p>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
