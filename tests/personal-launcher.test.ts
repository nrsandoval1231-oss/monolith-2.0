import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";

// The launcher runs under Windows PowerShell 5.1, so pwsh is not a substitute.
test.skipIf(process.platform !== "win32").each([
  ["personal-admission.ps1", "Personal admission artifact regressions passed."],
  ["personal-docker-start.ps1", "Personal Docker start regressions passed."],
])(
  "%s",
  (script, passed) => {
    const output = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-File", `tests/${script}`],
      { encoding: "utf8" },
    );
    expect(output).toContain(passed);
  },
  60_000,
);
