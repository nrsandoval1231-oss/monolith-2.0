import { expect, test, vi } from "vitest";
import {
  createModel,
  fixtureModel,
  riversideSources,
  validateOrganization,
} from "@monolith/memory";
import type { ProcessingSource } from "@monolith/contracts";

function note(originalText: string): ProcessingSource {
  return {
    captureId: crypto.randomUUID(),
    capturedAt: "2026-03-03T12:00:00Z",
    originalText,
    correction: null,
    organizeNote: true,
  };
}

test("organization admits only bounded, current text labels and deduplicates normalized spelling", () => {
  const source = {
    ...note(
      "Riverside update. Jo and José discussed utility service and temporary power in September.",
    ),
    correction: {
      id: crypto.randomUUID(),
      version: 1,
      text: "Replace it with Palm Grove and Heather.",
      createdAt: "2026-03-04T12:00:00Z",
    },
  };
  expect(
    validateOrganization(source, {
      title: "Palm Grove",
      tags: [
        "Temporary Power",
        "temporary   power",
        { bad: "shape" },
        "utility service",
        "Grove",
        "September",
        "Riverside",
      ],
      collections: [
        { kind: "person", label: "JOSE\u0301" },
        { kind: "person", label: "josé" },
        { kind: "person", label: "Jos" },
        { kind: "person", label: "J\u200fo" },
        { kind: "person", label: "Heather" },
        { kind: "person", label: "Jo" },
        { kind: "project", label: "Riverside" },
        { kind: "project", label: "riverside" },
        { kind: "topic", label: "utility service" },
        { kind: "topic", label: "temporary power" },
        { kind: "topic", label: "September" },
        { kind: "date", label: "September" },
      ],
    }),
  ).toEqual({
    title: "Riverside update",
    tags: ["Temporary Power", "utility service", "September"],
    collections: [
      { kind: "person", key: `${source.captureId}:josé`, label: "JOSÉ" },
      { kind: "person", key: `${source.captureId}:jo`, label: "Jo" },
      { kind: "project", key: "riverside", label: "Riverside" },
      { kind: "topic", key: "utility service", label: "utility service" },
      { kind: "topic", key: "temporary power", label: "temporary power" },
    ],
  });
  expect(
    validateOrganization(note("José"), { tags: ["Jo", "osé"] }).tags,
  ).toEqual([]);
});

test("missing metadata gives a concise Unicode-safe title with no invented collections", () => {
  expect(
    validateOrganization(note("\n\t\nStandup reminders.\nNext item"), null),
  ).toEqual({
    title: "Standup reminders",
    tags: [],
    collections: [],
  });
  expect(
    validateOrganization(note("🚲".repeat(100)), {
      title: "X",
      collections: "topic",
    }).title,
  ).toBe("🚲".repeat(39) + "…");
});

test("people group only with an unambiguous address attached to the captured mention", () => {
  const suggestion = { collections: [{ kind: "person", label: "Jo" }] };
  const first = note(
    "Jo <Riverside+power@contacts.TEST> discussed the utility.",
  );
  const second = note("June update from Jo (Riverside+power@contacts.test).");
  for (const source of [first, second]) {
    expect(validateOrganization(source, suggestion).collections).toEqual([
      {
        kind: "person",
        key: "email:Riverside+power@contacts.test",
        label: "Jo",
      },
    ]);
  }

  const duplicates = note("Jo <jo@contacts.test> and Jo (jo@contacts.test).");
  expect(validateOrganization(duplicates, suggestion).collections[0].key).toBe(
    "email:jo@contacts.test",
  );

  for (const text of [
    "Jo volunteered at the garden. Contact: RiversIDE+power@contacts.test.",
    "Jo joined. Mo <Riverside+power@contacts.test> took notes.",
    "Jo joined. MoJo <Riverside+power@contacts.test> took notes.",
    "Jo <jo@contacts.test> and Jo <different@contacts.test> attended.",
    "Jo\n(Riverside+power@contacts.test)",
    "Jo (Riverside+power@bad..test)",
  ]) {
    const source = note(text);
    expect(validateOrganization(source, suggestion).collections[0].key).toBe(
      `${source.captureId}:jo`,
    );
  }
});

test("synthetic project notes share a project and topics while same-name mentions remain separate", async () => {
  const model = fixtureModel();
  const organized = await Promise.all(
    [
      riversideSources.call,
      riversideSources.revisedUpdate,
      riversideSources.garden,
    ].map(async (text) => {
      const source = note(text);
      const result = await model.extract("fixture-owner", source);
      return validateOrganization(source, result.organization);
    }),
  );
  expect(organized.map(({ title }) => title)).toEqual([
    "Riverside call",
    "Riverside update",
    "Neighborhood garden",
  ]);
  expect(
    organized.map(({ collections }) =>
      collections
        .filter(({ kind }) => kind === "project")
        .map(({ key }) => key),
    ),
  ).toEqual([["riverside"], ["riverside"], []]);
  const people = organized.flatMap(({ collections }) =>
    collections.filter(({ kind }) => kind === "person"),
  );
  expect(people.map(({ label }) => label)).toEqual(["Jo", "Jo", "Jo"]);
  expect(new Set(people.map(({ key }) => key)).size).toBe(3);
  expect(organized[0].tags).toEqual(["Utility service", "Temporary power"]);
  expect(organized[2].tags).toEqual(["volunteers"]);
});

test("remote organization rides the existing bounded extraction request only for opted-in notes", async () => {
  const organization = {
    title: "Riverside call",
    tags: ["Temporary power"],
    collections: [{ kind: "project", label: "Riverside" }],
  };
  const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ candidates: [], organization }),
          },
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 25 },
    }),
  );
  try {
    const model = createModel({
      MEMORY_MODE: "remote",
      MODEL_API_KEY: "test-not-a-secret",
      MODEL_BASE_URL: "https://model.invalid/v1",
      EXTRACTION_MODEL: "fixture",
      EMBEDDING_MODEL: "fixture",
      EMBEDDING_DIMENSIONS: "32",
      MODEL_TIMEOUT_MS: "1000",
      MODEL_DAILY_TOKENS: "20000",
      MODEL_DAILY_COST_MICROUSD: "100000",
      MODEL_INPUT_MICROUSD_PER_MILLION: "1000000",
      MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "1250000",
      MODEL_OUTPUT_MICROUSD_PER_MILLION: "1000000",
      MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1000000",
    })!;
    const source = note(riversideSources.call);
    const result = await model.extract("fixture-owner", source);
    expect(result.organization).toEqual(organization);
    expect(mock).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String(mock.mock.calls[0][1]?.body));
    expect(request.messages[0].content).toContain('"organization"');

    const optedOut = await model.extract("fixture-owner", {
      ...source,
      organizeNote: false,
    });
    expect(optedOut).not.toHaveProperty("organization");
    expect(mock).toHaveBeenCalledTimes(2);
    const unmodifiedRequest = JSON.parse(String(mock.mock.calls[1][1]?.body));
    expect(unmodifiedRequest.messages[0].content).not.toContain(
      '"organization"',
    );

    const github = await model.extract("fixture-owner", {
      ...source,
      github: {
        repositoryId: "fixture",
        repository: "fixture",
        path: "README.md",
        documentType: "readme",
        url: "https://example.invalid/fixture/README.md",
        versionId: "fixture",
        commitSha: "fixture",
        importedAt: source.capturedAt,
        contentHash: "fixture",
      },
    });
    expect(github).not.toHaveProperty("organization");
    const githubRequest = JSON.parse(String(mock.mock.calls[2][1]?.body));
    expect(githubRequest.messages[0].content).not.toContain('"organization"');
  } finally {
    mock.mockRestore();
  }
});
