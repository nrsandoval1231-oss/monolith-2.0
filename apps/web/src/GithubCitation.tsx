import type { GithubEvidence, ClaimStatus } from "@monolith/contracts";
export function GithubCitation({
  source,
  status,
}: {
  source: GithubEvidence;
  status?: ClaimStatus;
}) {
  return (
    <p className="small-note github-citation">
      <a href={source.url} target="_blank" rel="noopener noreferrer">
        {source.repository} · {source.path} · {source.commitSha.slice(0, 12)}
      </a>
      <br />
      {status?.replaceAll("_", " ") ?? "Repository document"} · implementation
      not independently verified
    </p>
  );
}
