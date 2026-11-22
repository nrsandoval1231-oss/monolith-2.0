import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import {
  runHostedAiAcceptance,
  serializeHostedReceipt,
  validateHostedTarget,
  verifyHostedCitation,
  HOSTED_ACCEPTANCE_MAX_RUN_MS,
  HOSTED_ACCEPTANCE_MAX_PHASE_MS,
  HOSTED_ACCEPTANCE_MAX_POLLS,
  HOSTED_ACCEPTANCE_POLL_INTERVAL_MS,
  type HostedAcceptanceReceipt,
} from "../infra/cloudflare/hosted-ai-acceptance.ts";

const origin = "https://monolith.sabrathena.com";
const sha = "0123456789abcdef0123456789abcdef01234567";
const token = "mock-access-jwt-secret";
const ownerId = "private-owner-identifier";
const captureId = "a05c8fb3-5fb8-4a0f-b133-a54c9f3cb362";

function apiResponse(status: number, body?: unknown, revision = sha) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "X-Monolith-Revision": revision,
    },
  });
}

function statePaths() {
  const suffix = randomUUID();
  return {
    statePath: `.tmp/test-hosted-ai-${suffix}.state.json`,
    receiptPath: `.tmp/test-hosted-ai-${suffix}.receipt.json`,
  };
}

function options(
  fetchImpl: typeof fetch,
  paths: ReturnType<typeof statePaths> = statePaths(),
) {
  return {
    target: origin,
    accessToken: token,
    expectedRevision: sha,
    fetchImpl,
    pollIntervalMs: 0,
    maxWaitMs: 250,
    maxPolls: 8,
    sleepImpl: async () => {},
    ...paths,
  };
}

test("hosted target is exact HTTPS staging origin only", () => {
  expect(validateHostedTarget(origin).origin).toBe(origin);
  for (const target of [
    "http://monolith.sabrathena.com",
    "https://monolith.sabrathena.com.evil.invalid",
    "https://production.example",
    `${origin}/api/session`,
    "https://user@monolith.sabrathena.com",
  ])
    expect(() => validateHostedTarget(target)).toThrow("target_not_approved");
});

test("scheduled acceptance is bounded to 20 minutes overall and 48 polls per phase", () => {
  expect(HOSTED_ACCEPTANCE_MAX_RUN_MS).toBe(20 * 60_000);
  expect(HOSTED_ACCEPTANCE_MAX_PHASE_MS).toBe(12 * 60_000);
  expect(HOSTED_ACCEPTANCE_MAX_POLLS).toBe(48);
  expect(HOSTED_ACCEPTANCE_POLL_INTERVAL_MS).toBe(15_000);
});

test("citation span validation rejects negative, empty, oversized and fractional bounds", () => {
  const source = "synthetic-marker";
  const base = {
    captureId,
    sourceSha256: createHash("sha256").update(source).digest("hex"),
    quote: source,
    spanStart: 0,
    spanEnd: Array.from(source).length,
  };
  expect(
    verifyHostedCitation(base, captureId, source, "synthetic-marker"),
  ).toBe(true);
  for (const span of [
    {
      spanStart: -Array.from(source).length,
      spanEnd: Array.from(source).length,
    },
    { spanStart: 0, spanEnd: 0 },
    { spanStart: 0, spanEnd: Array.from(source).length + 1 },
    { spanStart: 0.5, spanEnd: Array.from(source).length },
  ])
    expect(
      verifyHostedCitation(
        { ...base, ...span },
        captureId,
        source,
        "synthetic-marker",
      ),
    ).toBe(false);
});

test("preflight errors and disabled mode stop before any capture mutation", async () => {
  const wrongOriginFetch = vi.fn<typeof fetch>();
  const badTarget = await runHostedAiAcceptance({
    ...options(wrongOriginFetch),
    target: "https://production.example",
  });
  expect(badTarget.result).toBe("fail");
  expect(wrongOriginFetch).not.toHaveBeenCalled();

  const sleepImpl = vi.fn(async () => {});
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const headers = new Headers(init?.headers);
    expect(headers.get("Cf-Access-Token")).toBe(token);
    expect(headers.has("Cf-Access-Jwt-Assertion")).toBe(false);
    const path = new URL(String(input)).pathname;
    if (path === "/api/session")
      return apiResponse(200, { id: ownerId, mode: "access" });
    expect(path).toBe("/api/intelligence/status");
    return apiResponse(200, {
      mode: "disabled",
      processingEnabled: false,
      semanticRecall: false,
    });
  });
  const result = await runHostedAiAcceptance({
    ...options(fetchImpl),
    sleepImpl,
  });
  expect(result.result).toBe("fail");
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(sleepImpl).not.toHaveBeenCalled();
  expect(result.cleanup).toEqual({ attempted: false, passed: true });
  expect(JSON.stringify(result)).not.toContain(ownerId);
});

test("authenticated scheduled AI acceptance verifies lifecycle and deletes only its synthetic source", async () => {
  let saved:
    | { originalText: string; capturedAt: string; idempotencyKey: string }
    | undefined;
  let correction = "";
  let corrected = false;
  let reprocessCalls = 0;
  let deleted = false;
  let originalPolls = 0;
  let correctionPolls = 0;
  let reprocessPolls = 0;
  const requestKeys: string[] = [];
  const paths = statePaths();

  const memoryFor = (source: string, revision: number) => ({
    captureId,
    sourceSha256: createHash("sha256").update(source, "utf8").digest("hex"),
    quote: source,
    spanStart: 0,
    spanEnd: Array.from(source).length,
    sourceRevision: revision,
  });
  const currentSource = () => (corrected ? correction : saved!.originalText);
  const currentRevision = () => (corrected ? 1 : 0);
  const job = (sourceRevision: number, generation: number, status: string) => ({
    id: `job-${sourceRevision}-${generation}`,
    status,
    sourceRevision,
    generation,
    attempts: status === "completed" ? 1 : 0,
  });
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    expect(headers.get("Cf-Access-Token")).toBe(token);
    expect(headers.has("Cf-Access-Jwt-Assertion")).toBe(false);
    if (method !== "GET") expect(headers.get("Origin")).toBe(origin);

    if (url.pathname === "/api/session")
      return apiResponse(200, { id: ownerId, mode: "access" });
    if (url.pathname === "/api/intelligence/status")
      return apiResponse(200, {
        mode: "remote",
        processingEnabled: true,
        semanticRecall: true,
        queue: { waiting: 0, failed: 0, quotaFailed: 0 },
      });
    if (url.pathname === "/api/captures" && method === "POST") {
      const body = JSON.parse(String(init?.body));
      const checkpoint = JSON.parse(await readFile(paths.statePath, "utf8"));
      expect(checkpoint.createAttempted).toBe(true);
      expect(checkpoint.create).toEqual(body);
      requestKeys.push(body.idempotencyKey);
      if (!saved) saved = body;
      expect(body).toEqual(saved);
      if (deleted)
        return apiResponse(410, { error: { code: "capture_deleted" } });
      return apiResponse(requestKeys.length === 1 ? 201 : 200, {
        capture: {
          id: captureId,
          originalText: saved!.originalText,
          state: corrected ? "ready" : originalPolls >= 2 ? "ready" : "queued",
        },
      });
    }
    if (
      url.pathname === `/api/captures/${captureId}/intelligence` &&
      method === "GET"
    ) {
      if (currentRevision() === 0) originalPolls++;
      else correctionPolls++;
      const revision = currentRevision();
      const isDone = revision === 0 ? originalPolls >= 2 : correctionPolls >= 2;
      const jobs =
        revision === 1 && reprocessCalls > 0
          ? reprocessPolls++ === 0
            ? [job(1, 1, "completed")]
            : reprocessPolls === 2
              ? [job(1, 1, "completed"), job(1, 2, "pending")]
              : [job(1, 1, "completed"), job(1, 2, "completed")]
          : [job(revision, 1, isDone ? "completed" : "pending")];
      return apiResponse(200, {
        mode: "remote",
        jobs,
        current: isDone ? [memoryFor(currentSource(), revision)] : [],
      });
    }
    if (
      url.pathname === `/api/captures/${captureId}/corrections` &&
      method === "POST"
    ) {
      const body = JSON.parse(String(init?.body));
      const checkpoint = JSON.parse(await readFile(paths.statePath, "utf8"));
      expect(checkpoint.correction).toEqual(body);
      expect(body.expectedVersion).toBe(0);
      correction = body.text;
      corrected = true;
      return apiResponse(201, { correction: { version: 1, text: correction } });
    }
    if (
      url.pathname === `/api/captures/${captureId}/corrections` &&
      method === "GET"
    )
      return apiResponse(200, {
        corrections: [{ version: 1, text: correction }],
      });
    if (
      url.pathname === `/api/captures/${captureId}/reprocess` &&
      method === "POST"
    ) {
      const body = JSON.parse(String(init?.body));
      const checkpoint = JSON.parse(await readFile(paths.statePath, "utf8"));
      expect(checkpoint.reprocess).toEqual(body);
      reprocessCalls++;
      return apiResponse(202, {
        job: { id: "job-1-2", sourceRevision: 1, generation: 2 },
      });
    }
    if (url.pathname === `/api/captures/${captureId}` && method === "GET") {
      if (deleted) return apiResponse(404, { error: { code: "not_found" } });
      return apiResponse(200, {
        capture: { id: captureId, originalText: saved?.originalText },
      });
    }
    if (url.pathname === "/api/recall" && method === "POST") {
      const source = currentSource();
      const evidence = [memoryFor(source, currentRevision())];
      return apiResponse(200, {
        mode: "remote",
        missingEvidence: false,
        evidence,
        answer: `Owner source: “${source}” [1]`,
      });
    }
    if (url.pathname === "/api/export" && method === "GET")
      return apiResponse(200, {
        complete: true,
        captures: deleted
          ? []
          : [{ id: captureId, original_text: saved?.originalText }],
        corrections: deleted
          ? []
          : [{ capture_id: captureId, text: correction }],
      });
    if (url.pathname === `/api/captures/${captureId}` && method === "DELETE") {
      deleted = true;
      return apiResponse(200, { activeDataDeleted: true });
    }
    if (url.pathname === "/api/captures" && method === "GET")
      return apiResponse(200, { captures: deleted ? [] : [{ id: captureId }] });
    if (url.pathname === "/api/captures" && method === "POST" && deleted)
      return apiResponse(410, { error: { code: "capture_deleted" } });
    throw new Error("unexpected_mock_route");
  });

  const result = await runHostedAiAcceptance(options(fetchImpl, paths));
  expect(result.result).toBe("pass");
  expect(result.checks.owner_session_authenticated).toBe(true);
  expect(result.checks.remote_ai_and_processing_enabled).toBe(true);
  expect(result.checks.original_recall_has_exact_source_citation).toBe(true);
  expect(result.checks.correction_history_saved).toBe(true);
  expect(result.checks.reprocess_enqueued).toBe(true);
  expect(result.checks.corrected_recall_has_exact_source_citation).toBe(true);
  expect(result.checks.deleted_idempotency_key_gone).toBe(true);
  expect(result.cleanup).toEqual({ attempted: true, passed: true });
  expect(requestKeys).toHaveLength(3);
  expect(new Set(requestKeys).size).toBe(1);
  const serialized = JSON.stringify(result);
  for (const secret of [
    token,
    ownerId,
    captureId,
    saved!.originalText,
    correction,
    requestKeys[0]!,
  ])
    expect(serialized).not.toContain(secret);
  const state = JSON.parse(await readFile(paths.statePath, "utf8"));
  expect(state.createAttempted).toBe(true);
  expect(state.deleted).toBe(true);
  expect(state.create.idempotencyKey).toBe(requestKeys[0]);
  expect(JSON.stringify(state)).not.toContain(token);
});

test("ambiguous committed create is recovered with the persisted same key and cleaned up", async () => {
  let submitted: any;
  let deleted = false;
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/api/session")
      return apiResponse(200, { id: ownerId, mode: "access" });
    if (url.pathname === "/api/intelligence/status")
      return apiResponse(200, {
        mode: "remote",
        processingEnabled: true,
        semanticRecall: true,
      });
    if (url.pathname === "/api/captures" && init?.method === "POST") {
      const current = JSON.parse(String(init.body));
      if (!submitted) {
        submitted = current;
        return new Response('{"capture":', {
          status: 201,
          headers: { "X-Monolith-Revision": sha },
        });
      }
      expect(current).toEqual(submitted);
      return apiResponse(200, {
        capture: { id: captureId, originalText: submitted.originalText },
      });
    }
    if (
      url.pathname === `/api/captures/${captureId}` &&
      init?.method !== "DELETE"
    )
      return apiResponse(200, {
        capture: { id: captureId, originalText: submitted.originalText },
      });
    if (
      url.pathname === `/api/captures/${captureId}` &&
      init?.method === "DELETE"
    ) {
      deleted = true;
      return apiResponse(200, { activeDataDeleted: true });
    }
    throw new Error("unexpected_mock_route");
  });
  const result = await runHostedAiAcceptance(options(fetchImpl));
  expect(result.result).toBe("fail");
  expect(result.failure?.phase).toBe("capture_create_or_recover");
  expect(result.cleanup).toEqual({ attempted: true, passed: true });
  expect(deleted).toBe(true);
  expect(JSON.stringify(result)).not.toContain(token);
  expect(JSON.stringify(result)).not.toContain(submitted.originalText);
});

test("a release mismatch and a redirect fail closed with sanitized receipt metadata", async () => {
  const mismatch = await runHostedAiAcceptance({
    ...options(
      vi.fn<typeof fetch>(async () =>
        apiResponse(200, { id: ownerId, mode: "access" }, "f".repeat(40)),
      ),
    ),
  });
  expect(mismatch.result).toBe("fail");
  expect(mismatch.checks.session_release_revision).toBe(false);

  const redirect = await runHostedAiAcceptance({
    ...options(
      vi.fn<typeof fetch>(
        async () =>
          new Response(null, {
            status: 302,
            headers: { Location: "https://login.invalid/private" },
          }),
      ),
    ),
  });
  expect(redirect.result).toBe("fail");
  expect(redirect.statuses.session).toBe(302);
  expect(JSON.stringify(redirect)).not.toContain("login.invalid");
});

test("receipt serializer rejects access credentials, owner markers and synthetic inputs", () => {
  const receipt: HostedAcceptanceReceipt = {
    result: "fail",
    target: origin,
    expectedRevision: sha,
    checks: {},
    statuses: {},
    timingsMs: {},
    cleanup: { attempted: false, passed: true },
    failure: { phase: token, status: null, cleanupFailures: [] },
  };
  expect(() =>
    serializeHostedReceipt(receipt, [token, ownerId, "synthetic-private"]),
  ).toThrow("receipt_redaction_failed");
});
