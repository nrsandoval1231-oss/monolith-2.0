import { GithubCitation } from "./GithubCitation";
import type { RecallResponse } from "@monolith/contracts";
/** Render cited recall and uncertainty without upgrading model interpretations to confirmed personal facts. */
export function RecallPanel({
  result,
  onOpen,
  showEvidence = true,
}: {
  result: RecallResponse;
  onOpen: (id: string) => void;
  showEvidence?: boolean;
}) {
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
      <div className="recall-answer" data-testid="recall-answer">
        {result.answer}
      </div>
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
