import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";

const temporary: string[] = [];
afterEach(() => {
  for (const path of temporary.splice(0))
    rmSync(path, { recursive: true, force: true });
});

function fixture(extraFiles: string[] = []) {
  const cwd = mkdtempSync(join(tmpdir(), "monolith-verify-fast-"));
  temporary.push(cwd);
  function write(path: string, content = "\n") {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  function git(...args: string[]) {
    return execFileSync(
      "git",
      [
        "-c",
        "user.name=Verify Fixture",
        "-c",
        "user.email=verify@example.invalid",
        "-c",
        `core.hooksPath=${join(cwd, "empty-hooks")}`,
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd, encoding: "utf8" },
    ).trim();
  }
  git("init", "--quiet");
  write("package.json", '{"type":"module"}\n');
  mkdirSync(join(cwd, "scripts"));
  copyFileSync(
    fileURLToPath(new URL("../scripts/verify-fast", import.meta.url)),
    join(cwd, "scripts/verify-fast"),
  );
  for (const file of [
    "apps/web/src/ExplorePage.tsx",
    "apps/web/src/Notebook.tsx",
    "packages/db/src/processing.ts",
    "tests/graph-layout.test.ts",
    "tests/notebook.test.ts",
    "tests/processing.test.ts",
    "tests/web-api.test.ts",
    "tests/browser/notebook-cross-tab.spec.ts",
    ...extraFiles,
  ])
    write(file);
  git("add", ".");
  git("commit", "--quiet", "-m", "Baseline");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  function run(args: string[], overrides = {}) {
    const { status, stdout, stderr, error } = spawnSync(
      process.execPath,
      ["scripts/verify-fast", ...args],
      { cwd, encoding: "utf8", env: { ...process.env, ...overrides } },
    );
    if (error) throw error;
    return { status, stdout, stderr };
  }
  return { write, git, run };
}

test("plans for branch commits and each working-tree change source", () => {
  const { write, git, run } = fixture();
  write("packages/db/src/processing.ts", "// committed\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "Processing edit");
  write("apps/web/src/Notebook.tsx", "// staged\n");
  git("add", ".");
  git("rm", "--quiet", "apps/web/src/ExplorePage.tsx");
  git("reset", "--quiet", "--", "apps/web/src/ExplorePage.tsx");
  write("tests/browser/csp.spec.ts");

  const result = run(["--plan"]);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("4 changed paths");
  expect(result.stdout).toContain("Unit: graph-layout, web-api");
  expect(result.stdout).toContain(
    "Database (skipped, add --db): notebook, processing",
  );
  expect(result.stdout).toContain("playwright.config.ts: notebook-cross-tab");
  expect(result.stdout).toContain("playwright.csp.config.ts: csp");

  const working = run(["--base", "HEAD", "--plan"]);
  expect(working.status, working.stderr).toBe(0);
  expect(working.stdout).toContain("3 changed paths");
  expect(working.stdout).not.toContain("Database");
});

test("checks a documentation-only range without pretending it ran tests", () => {
  const { write, run } = fixture();
  expect(run(["--plan"]).stdout).toContain("No changes selected.");
  write("docs/notes.md", "# Notes\n");
  const result = run([]);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("No automated tests mapped");
  expect(result.stdout).not.toContain("TypeScript:");
});

test("maps organization changes to isolated model, database and browser checks", () => {
  const { write, run } = fixture([
    "tests/organization-model.test.ts",
    "tests/organization.test.ts",
    "tests/browser/organization.spec.ts",
    "tests/browser/intelligence.spec.ts",
  ]);
  write("packages/memory/src/organization.ts");

  const result = run(["--plan"]);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("Unit: organization-model");
  expect(result.stdout).toContain(
    "Database (skipped, add --db): notebook, organization, processing",
  );
  expect(result.stdout).toContain("playwright.config.ts: organization");
  expect(result.stdout).toContain(
    "playwright.intelligence.config.ts: intelligence",
  );
});

test("refuses database options before executing selected opt-in checks", () => {
  const { write, run } = fixture();
  write("packages/db/src/processing.ts", "// integration selection\n");
  write("apps/web/src/Notebook.tsx", "// browser selection\n");

  const database = run(["--db"], {
    TEST_DATABASE_URL:
      "postgres://fixture:secret@localhost/name_test?host=outside.invalid",
  });
  expect(database.status).toBe(1);
  expect(database.stderr).toContain("TEST_DATABASE_URL");
  expect(database.stderr).not.toContain("secret");

  const browser = run(["--browser"], {
    DATABASE_URL: "postgres://fixture@127.0.0.1/personal",
  });
  expect(browser.status).toBe(1);
  expect(browser.stderr).toContain("DATABASE_URL");
});
