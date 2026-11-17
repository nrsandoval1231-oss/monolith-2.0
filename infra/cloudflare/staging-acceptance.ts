import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  runAcceptance,
  AcceptanceFailure,
} from "../../tests/acceptance-run.ts";

const approvedOrigin = "https://monolith.sabrathena.com";
const timeoutMs = 15_000;
const defaultReceiptPath = ".tmp/live-staging-disabled-acceptance.json";

export type AcceptanceReceipt = {
  result: "pass" | "fail";
  target: string;
  checks: Record<string, boolean>;
  statuses: Record<string, number | null>;
  timingsMs: Record<string, number>;
  cleanup: { attempted: boolean; passed: boolean };
  failure?: { phase: string; status: number | null; cleanupFailures: string[] };
};

export type RunnerOptions = {
  target: string;
  token: string;
  fetchImpl?: typeof fetch;
  receiptPath?: string;
};

export function validateTarget(target: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    throw new Error("target_not_approved");
  }
  if (
    parsed.origin !== approvedOrigin ||
    parsed.href !== `${approvedOrigin}/` ||
    parsed.username ||
    parsed.password
  )
    throw new Error("target_not_approved");
  return parsed;
}

function ensure(ok: unknown, name: string, receipt: AcceptanceReceipt) {
  receipt.checks[name] = Boolean(ok);
  if (!ok) throw new Error(name);
}

function hasKey(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((item) => hasKey(item, key));
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([k, v]) => k === key || hasKey(v, key));
}

function contains(value: unknown, target: string): boolean {
  if (value === target) return true;
  if (Array.isArray(value)) return value.some((item) => contains(item, target));
  if (!value || typeof value !== "object") return false;
  return Object.values(value).some((item) => contains(item, target));
}

function safeJson(response: Response) {
  return response.json() as Promise<Record<string, any>>;
}

export function sanitizedReceipt(receipt: AcceptanceReceipt, token: string) {
  const serialized = JSON.stringify(receipt, null, 2) + "\n";
  if (token && serialized.includes(token))
    throw new Error("receipt_redaction_failed");
  return serialized;
}

export async function runLiveDisabledAcceptance(
  options: RunnerOptions,
): Promise<AcceptanceReceipt> {
  const target = validateTarget(options.target);
  if (!options.token.trim()) throw new Error("owner_access_token_required");
  const fetchImpl = options.fetchImpl ?? fetch;
  const receipt: AcceptanceReceipt = {
    result: "fail",
    target: target.origin,
    checks: {},
    statuses: {},
    timingsMs: {},
    cleanup: { attempted: false, passed: false },
  };
  let captureId: string | undefined;
  let createAttempted = false;
  let createInput:
    | { originalText: string; capturedAt: string; idempotencyKey: string }
    | undefined;
  let submissionKey = "";
  let text = "";
  let interpretation = "";
  let phase = "intelligence_status";
  let status: number | null = null;
  let failedPhase = "";
  let failedStatus: number | null = null;

  const request = async (
    name: string,
    path: string,
    init: RequestInit = {},
  ) => {
    phase = name;
    status = null;
    const headers = new Headers(init.headers);
    headers.set("Cf-Access-Token", options.token);
    if (init.method && init.method !== "GET")
      headers.set("Origin", target.origin);
    const started = Date.now();
    let response: Response;
    try {
      response = await fetchImpl(new URL(path, target), {
        ...init,
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      receipt.statuses[name] = null;
      receipt.timingsMs[name] = Date.now() - started;
      throw new Error("request_failed");
    }
    receipt.timingsMs[name] = Date.now() - started;
    status = response.status;
    receipt.statuses[name] = status;
    ensure(
      response.status < 300 || response.status >= 400,
      `${name}_no_redirect`,
      receipt,
    );
    return response;
  };

  const jsonRequest = async (
    name: string,
    path: string,
    init?: RequestInit,
  ) => {
    const response = await request(name, path, init);
    return { response, body: await safeJson(response) };
  };

  const run = async () => {
    // This status gate is intentionally the first network request and precedes every mutation.
    const gate = await jsonRequest(
      "intelligence_status",
      "/api/intelligence/status",
    );
    ensure(gate.response.status === 200, "intelligence_status_access", receipt);
    ensure(
      gate.body.mode === "disabled" &&
        gate.body.processingEnabled === false &&
        gate.body.semanticRecall === false,
      "processing_and_models_disabled",
      receipt,
    );

    const nonce = crypto.randomUUID();
    text = `Synthetic live acceptance ${nonce}`;
    interpretation = `Synthetic interpretation ${crypto.randomUUID()}`;
    submissionKey = crypto.randomUUID();
    const input = {
      originalText: text,
      capturedAt: new Date().toISOString(),
      idempotencyKey: submissionKey,
    };
    // Retain the exact submission in memory before sending it so cleanup can
    // safely recover a commit whose response was lost or truncated.
    createInput = input;
    createAttempted = true;
    const create = await jsonRequest("capture_create", "/api/captures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    ensure(create.response.status === 201, "capture_created", receipt);
    captureId = create.body.capture?.id;
    ensure(typeof captureId === "string", "capture_id_returned", receipt);
    ensure(
      create.body.capture?.originalText === text,
      "capture_original_saved",
      receipt,
    );

    const retry = await jsonRequest("idempotent_retry", "/api/captures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    ensure(
      retry.response.status === 200 && retry.body.capture?.id === captureId,
      "idempotent_retry_same_capture",
      receipt,
    );

    const detail = await jsonRequest(
      "capture_detail",
      `/api/captures/${captureId}`,
    );
    ensure(
      detail.response.status === 200 &&
        detail.body.capture?.originalText === text,
      "capture_detail_saved",
      receipt,
    );
    const search = await jsonRequest(
      "capture_search",
      `/api/captures?q=${encodeURIComponent(text)}`,
    );
    ensure(
      search.response.status === 200 &&
        search.body.captures?.some((item: any) => item.id === captureId),
      "search_finds_synthetic",
      receipt,
    );

    const correctionKey = crypto.randomUUID();
    const corrected = await jsonRequest(
      "correction_create",
      `/api/captures/${captureId}/corrections`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: interpretation,
          expectedVersion: 0,
          idempotencyKey: correctionKey,
        }),
      },
    );
    ensure(
      corrected.response.status === 201 &&
        corrected.body.correction?.text === interpretation,
      "correction_saved",
      receipt,
    );
    const history = await jsonRequest(
      "correction_history",
      `/api/captures/${captureId}/corrections`,
    );
    ensure(
      history.response.status === 200 &&
        history.body.corrections?.some(
          (item: any) => item.text === interpretation,
        ),
      "correction_history_saved",
      receipt,
    );
    const correctedDetail = await jsonRequest(
      "corrected_detail",
      `/api/captures/${captureId}`,
    );
    ensure(
      correctedDetail.response.status === 200 &&
        correctedDetail.body.capture?.originalText === text,
      "original_preserved_after_correction",
      receipt,
    );

    const exported = await jsonRequest("export_before_delete", "/api/export");
    ensure(
      exported.response.status === 200 && exported.body.complete === true,
      "export_complete",
      receipt,
    );
    ensure(
      !hasKey(exported.body, "owner_id") && contains(exported.body, text),
      "export_contains_synthetic_without_owner_id",
      receipt,
    );

    const deletion = await jsonRequest(
      "capture_delete",
      `/api/captures/${captureId}`,
      { method: "DELETE" },
    );
    ensure(
      deletion.response.status === 200 &&
        deletion.body.activeDataDeleted === true,
      "active_data_deleted",
      receipt,
    );
    const deletedDetail = await request(
      "deleted_detail",
      `/api/captures/${captureId}`,
    );
    await deletedDetail.body?.cancel();
    ensure(deletedDetail.status === 404, "deleted_detail_not_found", receipt);
    const deletedSearch = await jsonRequest(
      "deleted_search",
      `/api/captures?q=${encodeURIComponent(text)}`,
    );
    ensure(
      deletedSearch.response.status === 200 &&
        !deletedSearch.body.captures?.some(
          (item: any) => item.id === captureId,
        ),
      "deleted_capture_absent_from_search",
      receipt,
    );
    const graph = await jsonRequest(
      "deleted_graph",
      "/api/graph?cluster=captures",
    );
    ensure(
      graph.response.status === 200 &&
        !contains(graph.body, captureId as string) &&
        !contains(graph.body, text),
      "deleted_capture_absent_from_graph",
      receipt,
    );
    const after = await jsonRequest("export_after_delete", "/api/export");
    ensure(
      after.response.status === 200 &&
        after.body.complete === true &&
        !contains(after.body, text) &&
        !contains(after.body, interpretation),
      "deleted_content_absent_from_complete_export",
      receipt,
    );
    const tombstone = await jsonRequest(
      "submission_tombstone",
      `/api/submissions/${submissionKey}`,
    );
    ensure(
      tombstone.response.status === 200 && tombstone.body.deleted === true,
      "submission_tombstone_present",
      receipt,
    );
    const stale = await request("deleted_key_retry", "/api/captures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    await stale.body?.cancel();
    ensure(stale.status === 410, "deleted_key_retry_gone", receipt);
  };

  const cleanup = async () => {
    if (!createAttempted) {
      receipt.cleanup = { attempted: false, passed: true };
      return;
    }
    receipt.cleanup.attempted = true;
    if (!captureId && createInput) {
      try {
        const recovered = await jsonRequest(
          "cleanup_recover_create",
          "/api/captures",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(createInput),
          },
        );
        const recoveredId = recovered.body.capture?.id;
        if (
          (recovered.response.status === 200 ||
            recovered.response.status === 201) &&
          typeof recoveredId === "string"
        )
          captureId = recoveredId;
      } catch {
        // Keep the outcome unknown and redacted; never publish request details.
      }
    }
    if (!captureId) {
      receipt.cleanup.passed = false;
      receipt.checks.synthetic_cleanup = false;
      throw new Error("synthetic_cleanup_unresolved");
    }
    const response = await request(
      "cleanup_delete",
      `/api/captures/${captureId}`,
      { method: "DELETE" },
    );
    let passed = response.status === 404;
    if (response.status === 200) {
      try {
        passed = (await safeJson(response)).activeDataDeleted === true;
      } catch {
        passed = false;
      }
    } else await response.body?.cancel();
    receipt.cleanup.passed = passed;
    ensure(passed, "synthetic_cleanup", receipt);
  };

  try {
    await runAcceptance(
      async () => {
        try {
          await run();
        } catch {
          failedPhase = phase;
          failedStatus = status;
          throw new Error("acceptance_failed");
        }
      },
      [{ name: "synthetic_capture", run: cleanup }],
      async () => {},
    );
    receipt.result = "pass";
  } catch (error) {
    const cleanupFailures =
      error instanceof AcceptanceFailure ? error.cleanupFailures : [];
    receipt.failure = {
      phase: failedPhase || phase,
      status: failedPhase ? failedStatus : status,
      cleanupFailures,
    };
    receipt.result = "fail";
  }

  const output = sanitizedReceipt(receipt, options.token);
  const path = resolve(options.receiptPath ?? defaultReceiptPath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, output, "utf8");
  return receipt;
}

// CLI credentials are supplied by the operator in the process environment; never read a token file.
if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
) {
  const target = process.env.MONOLITH_STAGING_ORIGIN ?? "";
  const token = process.env.MONOLITH_ACCESS_TOKEN ?? "";
  try {
    const result = await runLiveDisabledAcceptance({
      target,
      token,
      receiptPath: process.env.MONOLITH_ACCEPTANCE_RECEIPT,
    });
    console.log(
      JSON.stringify({
        result: result.result,
        checks: result.checks,
        statuses: result.statuses,
        cleanup: result.cleanup,
      }),
    );
    if (result.result !== "pass") process.exitCode = 1;
  } catch {
    // Do not expose exception text, request bodies, or credentials on CLI failure.
    console.error(
      JSON.stringify({
        result: "fail",
        reason: "configuration_or_receipt_failure",
      }),
    );
    process.exitCode = 1;
  }
}
