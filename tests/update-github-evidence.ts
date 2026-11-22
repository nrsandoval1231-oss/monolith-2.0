// Explicitly refresh the retained synthetic GitHub evaluation evidence. Normal `npm test` never writes there.
import { spawnSync } from "node:child_process";
const result = spawnSync(
  "npx",
  ["vitest", "run", "tests/github-evaluation.test.ts", "-t", "five-project"],
  {
    stdio: "inherit",
    shell: true,
    env: {
      ...process.env,
      GITHUB_EVALUATION_EVIDENCE_PATH: "tests/evidence/github/evaluation.json",
    },
  },
);
process.exit(result.status ?? 1);
