import { GithubCitation } from "./GithubCitation";
import type { RecallResponse } from "@monolith/contracts";
import { passageLocation } from "./connection-evidence";

type OpenSource = (
  id: string,
  passage?: { version: number; start: number; end: number },
) => void;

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
        onClick={() =>
          onOpen(
            source.captureId,
            source.sourceKind === "capture"
              ? {
                  version: source.noteVersion ?? 0,
                  start: source.spanStart,
                  end: source.spanEnd,
                }
              : undefined,
          )
        }
      >
        {marker[0]}
      </button>,
    );
    start = marker.index + marker[0].length;
  }
  return [...parts, answer.slice(start)];
}

const warningText = {
  uncited: "No note is cited for this.",
  corrected: "Your correction says otherwise.",
  rejected: "This restates something you rejected.",
  outdated: "You marked this outdated.",
} as const;

/** Where the values that no cited note holds are written in a sentence. */
function unverifiedRanges(text: string, values: readonly string[]) {
  const word = /[\p{L}\p{N}]/u;
  const ranges: Array<[number, number]> = [];
  for (const value of values) {
    if (!value) continue;
    // Matched on the text as written: lower-casing can change its length, and so every later offset.
    const wanted = new RegExp(
      value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"),
      "giu",
    );
    for (const { 0: found, index: at } of text.matchAll(wanted))
      if (
        !word.test(text[at - 1] ?? "") &&
        !word.test(text[at + found.length] ?? "")
      )
        ranges.push([at, at + found.length]);
  }
  return ranges
    .sort((a, b) => a[0] - b[0])
    .reduce<Array<[number, number]>>((out, [from, to]) => {
      const last = out.at(-1);
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else out.push([from, to]);
      return out;
    }, []);
}

/** The sentence between two positions, its unverified values marked. */
function marked(
  text: string,
  ranges: Array<[number, number]>,
  from: number,
  to: number,
) {
  const out = [];
  let at = from;
  for (const [start, end] of ranges) {
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    if (a >= b) continue;
    out.push(text.slice(at, a));
    out.push(
      <mark
        className="notes-unverified"
        key={a}
        title="Not found in the cited note"
      >
        {text.slice(a, b)}
      </mark>,
    );
    at = b;
  }
  out.push(text.slice(at, to));
  return out;
}

/** An answer written from the owner's notes: one paragraph per sentence, with its citations and warnings. */
function NotesAnswer({
  result,
  onOpen,
}: {
  result: RecallResponse;
  onOpen: OpenSource;
}) {
  const passages = result.directPassages ?? [];
  return (
    <div className="recall-answer notes-answer" data-testid="recall-answer">
      {(result.parts ?? []).map((part, index) => {
        const cited = (part.passages ?? []).filter(
          (number) => passages[number - 1],
        );
        const ranges = unverifiedRanges(part.text, part.unverified ?? []);
        // The first citation stays on the line of the word it supports.
        const cut = cited.length
          ? part.text.length - (/\S{1,24}$/u.exec(part.text)?.[0] ?? "").length
          : part.text.length;
        const citations = cited.map((number) => {
          const passage = passages[number - 1]!;
          return (
            <button
              type="button"
              className="recall-citation"
              key={number}
              aria-label={`Open cited passage ${number}`}
              onClick={() =>
                onOpen(
                  passage.captureId,
                  passage.correctionId ? undefined : passageLocation(passage),
                )
              }
            >
              {number}
            </button>
          );
        });
        return (
          <div key={index}>
            <p>
              {marked(part.text, ranges, 0, cut)}
              <span className="notes-citation-anchor">
                {marked(part.text, ranges, cut, part.text.length)}{" "}
                {citations.slice(0, 1)}
              </span>{" "}
              {citations.slice(1)}
            </p>
            {!!part.unverified?.length && (
              <p className="notes-warning">
                <span aria-hidden="true">⚠ </span>
                Not found in the cited note: {part.unverified.join(", ")}
              </p>
            )}
            {part.warnings?.map((warning) => (
              <p className="notes-warning" key={warning}>
                <span aria-hidden="true">⚠ </span>
                {warningText[warning]}
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
}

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
  return (
    <section aria-label="Memory recall">
      <p className="basic-label">SOURCE-GROUNDED RECALL</p>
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
      {notes ? (
        <NotesAnswer result={result} onOpen={onOpen} />
      ) : (
        <div
          className={
            "recall-answer" +
            (result.missingEvidence && result.evidence.length === 0
              ? " recall-abstained"
              : "")
          }
          data-testid="recall-answer"
        >
          {showEvidence
            ? result.answer
            : result.parts?.length
              ? result.parts.map((part, index) => (
                  <div
                    key={index}
                    className={
                      part.kind === "unknown"
                        ? "recall-part-unknown"
                        : index === 0 &&
                            result.parts!.length > 1 &&
                            !/\[(\d+)\]$/.test(part.text)
                          ? "recall-part-lead"
                          : "recall-part-evidence"
                    }
                  >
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
        !showEvidence &&
        result.evidence.length === 0 &&
        !!result.directPassages?.length && (
          <p className="small-note">
            Matching original passages are available under Sources.
          </p>
        )}
      {result.uncertainties.length > 0 && (
        <div className="uncertainty-note">
          <h3>What remains uncertain</h3>
          <ul>
            {result.uncertainties.map((item, index) => (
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
                onClick={() => onOpen(item.captureId)}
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
