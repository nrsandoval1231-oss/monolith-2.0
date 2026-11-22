import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  runAcceptance,
  AcceptanceFailure,
} from "../../tests/acceptance-run.ts";

const approvedOrigin = "https://monolith.sabrathena.com";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const privateRoot = resolve(root, ".tmp");
const requestTimeoutMs = 15_000;
export const HOSTED_ACCEPTANCE_MAX_RUN_MS = 20 * 60_000;
export const HOSTED_ACCEPTANCE_MAX_PHASE_MS = 12 * 60_000;
export const HOSTED_ACCEPTANCE_MAX_POLLS = 48;
export const HOSTED_ACCEPTANCE_POLL_INTERVAL_MS = 15_000;
const defaultStatePath = resolve(
  privateRoot,
  "hosted-ai-acceptance-state.json",
);
const defaultReceiptPath = resolve(privateRoot, "hosted-ai-acceptance.json");
const shaPattern = /^[a-f0-9]{40}$/i;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type CreateInput = {
  originalText: string;
  capturedAt: string;
  idempotencyKey: string;
};
type CorrectionInput = {
  text: string;
  expectedVersion: number;
  idempotencyKey: string;
};
type ReprocessInput = { idempotencyKey: string };
type HostedState = {
  schemaVersion: 1;
  runId: string;
  target: string;
  expectedRevision: string;
  createAttempted: boolean;
  create: CreateInput;
  captureId: string | null;
  correction: CorrectionInput;
  reprocess: ReprocessInput;
  deleted: boolean;
};

export type HostedAcceptanceReceipt = {
  result: "pass" | "fail";
  target: string;
  expectedRevision: string;
  checks: Record<string, boolean>;
  statuses: Record<string, number | null>;
  timingsMs: Record<string, number>;
  cleanup: { attempted: boolean; passed: boolean };
  failure?: { phase: string; status: number | null; cleanupFailures: string[] };
};

export type HostedAcceptanceOptions = {
  target: string;
  accessToken: string;
  expectedRevision: string;
  statePath?: string;
  receiptPath?: string;
  fetchImpl?: typeof fetch;
  pollIntervalMs?: number;
  maxWaitMs?: number;
  maxPolls?: number;
  sleepImpl?: (ms: number) => Promise<void>;
};

function withinPrivateRoot(path: string): string {
  const resolved = resolve(path);
  const rel = relative(privateRoot, resolved);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw new Error("private_path_required");
  return resolved;
}

export function validateHostedTarget(target: string): URL {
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

function assert(ok: unknown, name: string, receipt: HostedAcceptanceReceipt) {
  receipt.checks[name] = Boolean(ok);
  if (!ok) throw new Error(name);
}

function safeJson(value: string): any {
  return JSON.parse(value);
}

async function atomicWrite(path: string, text: string) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, text, { encoding: "utf8", mode: 0o600, flag: "wx" });
    await rename(temp, path);
  } catch (error) {
    await import("node:fs/promises").then(({ unlink }) =>
      unlink(temp).catch(() => {}),
    );
    throw error;
  }
}

function makeState(target: string, expectedRevision: string): HostedState {
  const runId = randomUUID();
  const marker = `synthetic-${runId.replaceAll("-", "")}`;
  return {
    schemaVersion: 1,
    runId,
    target,
    expectedRevision,
    createAttempted: false,
    create: {
      originalText: `Synthetic hosted acceptance ${runId}. I decided that my fictional acceptance marker is ${marker}.`,
      capturedAt: new Date().toISOString(),
      idempotencyKey: randomUUID(),
    },
    captureId: null,
    correction: {
      text: `Correction: I decided that my fictional acceptance marker is ${marker}-corrected.`,
      expectedVersion: 0,
      idempotencyKey: randomUUID(),
    },
    reprocess: { idempotencyKey: randomUUID() },
    deleted: false,
  };
}

function validState(value: unknown): value is HostedState {
  if (!value || typeof value !== "object") return false;
  const x = value as Partial<HostedState>;
  return (
    x.schemaVersion === 1 &&
    typeof x.runId === "string" &&
    uuidPattern.test(x.runId) &&
    typeof x.target === "string" &&
    typeof x.expectedRevision === "string" &&
    shaPattern.test(x.expectedRevision) &&
    typeof x.createAttempted === "boolean" &&
    Boolean(
      x.create &&
      typeof x.create.originalText === "string" &&
      typeof x.create.capturedAt === "string" &&
      uuidPattern.test(x.create.idempotencyKey),
    ) &&
    (x.captureId === null || typeof x.captureId === "string") &&
    Boolean(
      x.correction &&
      typeof x.correction.text === "string" &&
      x.correction.expectedVersion === 0 &&
      uuidPattern.test(x.correction.idempotencyKey),
    ) &&
    Boolean(x.reprocess && uuidPattern.test(x.reprocess.idempotencyKey)) &&
    typeof x.deleted === "boolean"
  );
}

async function loadOrCreateState(path: string, target: string, sha: string) {
  try {
    const parsed = safeJson(await readFile(path, "utf8"));
    if (
      !validState(parsed) ||
      parsed.target !== target ||
      parsed.expectedRevision !== sha
    )
      throw new Error("hosted_state_invalid");
    if (parsed.deleted) throw new Error("hosted_state_terminal");
    return parsed;
  } catch (error) {
    if ((error as { code?: string }).code !== "ENOENT") throw error;
    const created = makeState(target, sha);
    await atomicWrite(path, JSON.stringify(created) + "\n");
    return created;
  }
}

function digest(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function verifyHostedCitation(
  evidence: any,
  captureId: string,
  source: string,
  marker: string,
) {
  if (
    !evidence ||
    evidence.captureId !== captureId ||
    evidence.sourceSha256 !== digest(source)
  )
    return false;
  if (typeof evidence.quote !== "string" || !evidence.quote.includes(marker))
    return false;
  const points = Array.from(source);
  if (
    !Number.isInteger(evidence.spanStart) ||
    !Number.isInteger(evidence.spanEnd) ||
    evidence.spanStart < 0 ||
    evidence.spanEnd <= evidence.spanStart ||
    evidence.spanEnd > points.length
  )
    return false;
  return (
    points.slice(evidence.spanStart, evidence.spanEnd).join("") ===
    evidence.quote
  );
}

export function serializeHostedReceipt(
  receipt: HostedAcceptanceReceipt,
  secrets: string[],
) {
  const serialized = JSON.stringify(receipt, null, 2) + "\n";
  if (secrets.some((secret) => secret && serialized.includes(secret)))
    throw new Error("receipt_redaction_failed");
  return serialized;
}

export async function runHostedAiAcceptance(
  options: HostedAcceptanceOptions,
): Promise<HostedAcceptanceReceipt> {
  let target: URL;
  let statePath: string;
  let receiptPath: string;
  try {
    target = validateHostedTarget(options.target);
    if (!options.accessToken.trim()) throw new Error("access_token_required");
    if (!shaPattern.test(options.expectedRevision))
      throw new Error("expected_revision_invalid");
    statePath = withinPrivateRoot(options.statePath ?? defaultStatePath);
    receiptPath = withinPrivateRoot(options.receiptPath ?? defaultReceiptPath);
  } catch {
    return {
      result: "fail",
      target: approvedOrigin,
      expectedRevision: shaPattern.test(options.expectedRevision)
        ? options.expectedRevision.toLowerCase()
        : "",
      checks: { preflight: false },
      statuses: {},
      timingsMs: {},
      cleanup: { attempted: false, passed: true },
      failure: { phase: "preflight", status: null, cleanupFailures: [] },
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep =
    options.sleepImpl ??
    ((ms: number) =>
      new Promise<void>((resolveSleep) => setTimeout(resolveSleep, ms)));
  const receipt: HostedAcceptanceReceipt = {
    result: "fail",
    target: target.origin,
    expectedRevision: options.expectedRevision.toLowerCase(),
    checks: {},
    statuses: {},
    timingsMs: {},
    cleanup: { attempted: false, passed: false },
  };

  let state: HostedState | undefined;
  let phase = "state_load";
  let status: number | null = null;
  let failedPhase = "";
  let failedStatus: number | null = null;
  let ownerMarker = "";
  const maxRunWaitMs = Math.max(
    1,
    Math.min(
      options.maxWaitMs ?? HOSTED_ACCEPTANCE_MAX_RUN_MS,
      HOSTED_ACCEPTANCE_MAX_RUN_MS,
    ),
  );
  const runDeadline = Date.now() + maxRunWaitMs;

  const persist = async () => {
    if (state) await atomicWrite(statePath, JSON.stringify(state) + "\n");
  };
  const request = async (
    name: string,
    path: string,
    init: RequestInit = {},
  ) => {
    phase = name;
    status = null;
    const headers = new Headers(init.headers);
    headers.set("Cf-Access-Token", options.accessToken);
    if (init.method && init.method !== "GET")
      headers.set("Origin", target.origin);
    const started = Date.now();
    let response: Response;
    try {
      response = await fetchImpl(new URL(path, target), {
        ...init,
        headers,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch {
      receipt.statuses[name] = null;
      receipt.timingsMs[name] = Date.now() - started;
      throw new Error("request_failed");
    }
    receipt.timingsMs[name] = Date.now() - started;
    status = response.status;
    receipt.statuses[name] = status;
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      assert(false, `${name}_no_redirect`, receipt);
    }
    const revisionMatches =
      response.headers.get("X-Monolith-Revision") ===
      options.expectedRevision.toLowerCase();
    assert(revisionMatches, `${name}_release_revision`, receipt);
    return response;
  };
  const json = async (name: string, path: string, init?: RequestInit) => {
    const response = await request(name, path, init);
    let body: any;
    try {
      body = await response.json();
    } catch {
      throw new Error("invalid_json_response");
    }
    return { response, body };
  };
  const postJson = (name: string, path: string, value: unknown) =>
    json(name, path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });

  const marker = (source: string) =>
    source.match(/synthetic-[0-9a-f]+(?:-corrected)?/i)?.[0] ?? "";
  const requireOwnedCapture = async () => {
    if (!state?.captureId) return false;
    const detail = await json(
      "cleanup_ownership_detail",
      `/api/captures/${state.captureId}`,
    );
    return (
      detail.response.status === 200 &&
      detail.body.capture?.id === state.captureId &&
      detail.body.capture?.originalText === state.create.originalText
    );
  };

  const pollForRevision = async (
    sourceRevision: number,
    expectedText: string,
    minimumGeneration = 1,
    expectedJobId?: string,
  ) => {
    const started = Date.now();
    const interval = Math.max(
      0,
      Math.min(
        options.pollIntervalMs ?? HOSTED_ACCEPTANCE_POLL_INTERVAL_MS,
        HOSTED_ACCEPTANCE_POLL_INTERVAL_MS,
      ),
    );
    const maxWait = Math.max(
      1,
      Math.min(HOSTED_ACCEPTANCE_MAX_PHASE_MS, runDeadline - Date.now()),
    );
    const maxPolls = Math.max(
      1,
      Math.min(
        options.maxPolls ?? HOSTED_ACCEPTANCE_MAX_POLLS,
        HOSTED_ACCEPTANCE_MAX_POLLS,
      ),
    );
    const observed = new Set<string>();
    for (
      let poll = 0;
      poll < maxPolls && Date.now() - started <= maxWait;
      poll++
    ) {
      const detail = await json(
        `processing_poll_${sourceRevision}_${poll + 1}`,
        `/api/captures/${state!.captureId}/intelligence`,
      );
      assert(
        detail.response.status === 200,
        `processing_detail_${sourceRevision}`,
        receipt,
      );
      if (detail.body.mode !== "remote")
        throw new Error("processing_mode_changed");
      const jobs = Array.isArray(detail.body.jobs) ? detail.body.jobs : [];
      const current = jobs
        .filter(
          (job: any) =>
            job.sourceRevision === sourceRevision &&
            job.generation >= minimumGeneration,
        )
        .sort((a: any, b: any) => b.generation - a.generation)[0];
      if (current && expectedJobId && current.id !== expectedJobId)
        throw new Error("reprocess_generation_mismatch");
      if (current?.status) observed.add(current.status);
      if (current?.status === "failed") throw new Error("processing_failed");
      const memories = Array.isArray(detail.body.current)
        ? detail.body.current
        : [];
      const cited = memories.find((item: any) =>
        verifyHostedCitation(
          item,
          state!.captureId!,
          expectedText,
          marker(expectedText),
        ),
      );
      if (current?.status === "completed" && cited) {
        receipt.checks[`processing_revision_${sourceRevision}_completed`] =
          true;
        receipt.checks[
          `processing_revision_${sourceRevision}_observed_pending_or_running`
        ] = observed.has("pending") || observed.has("running");
        return {
          evidence: cited,
          generation: current.generation,
          jobId: current.id,
        };
      }
      if (poll + 1 < maxPolls && Date.now() - started + interval <= maxWait)
        await sleep(interval);
    }
    receipt.checks[`processing_revision_${sourceRevision}_completed`] = false;
    receipt.checks[
      `processing_revision_${sourceRevision}_observed_pending_or_running`
    ] = observed.has("pending") || observed.has("running");
    throw new Error("scheduled_processing_timeout");
  };

  const run = async () => {
    phase = "state_load";
    state = await loadOrCreateState(
      statePath,
      target.origin,
      options.expectedRevision.toLowerCase(),
    );
    ownerMarker = state.runId;
    assert(true, "synthetic_inputs_persisted_before_requests", receipt);
    const session = await json("session", "/api/session");
    assert(
      session.response.status === 200 &&
        session.body.mode === "access" &&
        typeof session.body.id === "string" &&
        session.body.id.length > 0,
      "owner_session_authenticated",
      receipt,
    );
    const statusResponse = await json(
      "intelligence_status",
      "/api/intelligence/status",
    );
    assert(
      statusResponse.response.status === 200 &&
        statusResponse.body.mode === "remote" &&
        statusResponse.body.processingEnabled === true &&
        statusResponse.body.semanticRecall === true,
      "remote_ai_and_processing_enabled",
      receipt,
    );

    state.createAttempted = true;
    await persist();
    const created = await postJson(
      "capture_create_or_recover",
      "/api/captures",
      state.create,
    );
    assert(
      [200, 201].includes(created.response.status),
      "capture_saved_or_recovered",
      receipt,
    );
    assert(
      created.body.capture?.originalText === state.create.originalText,
      "capture_source_is_synthetic_input",
      receipt,
    );
    const captureId = created.body.capture?.id;
    assert(
      typeof captureId === "string" && uuidPattern.test(captureId),
      "capture_id_valid",
      receipt,
    );
    if (state.captureId && state.captureId !== captureId)
      throw new Error("capture_recovery_mismatch");
    state.captureId = captureId;
    await persist();
    const duplicate = await postJson(
      "capture_duplicate_retry",
      "/api/captures",
      state.create,
    );
    assert(
      duplicate.response.status === 200 &&
        duplicate.body.capture?.id === captureId,
      "idempotent_retry_same_capture",
      receipt,
    );
    const initialState = created.body.capture?.state;
    receipt.checks.capture_initial_state_queued = initialState === "queued";
    assert(
      ["queued", "processing", "ready"].includes(initialState),
      "capture_has_processing_state",
      receipt,
    );
    const originalMarker = marker(state.create.originalText);
    const firstEvidence = await pollForRevision(0, state.create.originalText);
    const firstRecall = await postJson("recall_original", "/api/recall", {
      question: "What is my fictional acceptance marker?",
    });
    const firstIndex = firstRecall.body.evidence?.findIndex((item: any) =>
      verifyHostedCitation(
        item,
        captureId,
        state!.create.originalText,
        originalMarker,
      ),
    );
    assert(
      firstRecall.response.status === 200 &&
        firstRecall.body.mode === "remote" &&
        firstRecall.body.missingEvidence === false &&
        firstIndex >= 0 &&
        firstRecall.body.answer.includes(
          firstRecall.body.evidence[firstIndex].quote,
        ) &&
        firstRecall.body.answer.includes(`[${firstIndex + 1}]`),
      "original_recall_has_exact_source_citation",
      receipt,
    );
    assert(
      firstEvidence.evidence.sourceSha256 === digest(state.create.originalText),
      "original_detail_source_hash_matches",
      receipt,
    );

    const correction = await postJson(
      "correction_save_or_recover",
      `/api/captures/${captureId}/corrections`,
      state.correction,
    );
    assert(
      correction.response.status === 201 &&
        correction.body.correction?.text === state.correction.text &&
        correction.body.correction?.version === 1,
      "correction_saved",
      receipt,
    );
    const history = await json(
      "correction_history",
      `/api/captures/${captureId}/corrections`,
    );
    assert(
      history.response.status === 200 &&
        history.body.corrections?.some(
          (item: any) =>
            item.version === 1 && item.text === state!.correction.text,
        ),
      "correction_history_saved",
      receipt,
    );
    const preserved = await json(
      "original_after_correction",
      `/api/captures/${captureId}`,
    );
    assert(
      preserved.response.status === 200 &&
        preserved.body.capture?.originalText === state.create.originalText,
      "original_preserved_after_correction",
      receipt,
    );

    const correctedTextMarker = marker(state.correction.text);
    const correctedResult = await pollForRevision(1, state.correction.text);
    const reprocess = await postJson(
      "reprocess_enqueue",
      `/api/captures/${captureId}/reprocess`,
      state.reprocess,
    );
    assert(
      reprocess.response.status === 202 &&
        reprocess.body.job?.sourceRevision === 1 &&
        Number.isInteger(reprocess.body.job?.generation) &&
        reprocess.body.job.generation > correctedResult.generation &&
        typeof reprocess.body.job?.id === "string",
      "reprocess_enqueued",
      receipt,
    );
    const reprocessed = await pollForRevision(
      1,
      state.correction.text,
      reprocess.body.job.generation,
      reprocess.body.job.id,
    );
    assert(
      reprocessed.evidence.sourceSha256 === digest(state.correction.text) &&
        reprocessed.evidence.quote.includes(correctedTextMarker) &&
        reprocessed.jobId === reprocess.body.job.id &&
        reprocessed.generation === reprocess.body.job.generation,
      "reprocess_keeps_corrected_provenance",
      receipt,
    );
    const correctedRecall = await postJson("recall_corrected", "/api/recall", {
      question: "What is my fictional acceptance marker?",
    });
    const correctedIndex = correctedRecall.body.evidence?.findIndex(
      (item: any) =>
        verifyHostedCitation(
          item,
          captureId,
          state!.correction.text,
          correctedTextMarker,
        ),
    );
    assert(
      correctedRecall.response.status === 200 &&
        correctedRecall.body.mode === "remote" &&
        correctedRecall.body.missingEvidence === false &&
        correctedIndex >= 0 &&
        correctedRecall.body.answer.includes(
          correctedRecall.body.evidence[correctedIndex].quote,
        ) &&
        correctedRecall.body.answer.includes(`[${correctedIndex + 1}]`),
      "corrected_recall_has_exact_source_citation",
      receipt,
    );

    const detail = await json(
      "capture_intelligence_refresh",
      `/api/captures/${captureId}/intelligence`,
    );
    assert(
      detail.response.status === 200 &&
        detail.body.current?.some((item: any) =>
          verifyHostedCitation(
            item,
            captureId,
            state!.correction.text,
            correctedTextMarker,
          ),
        ),
      "refresh_shows_current_correction",
      receipt,
    );
    const exported = await json("export_before_delete", "/api/export");
    const exportedCaptures = Array.isArray(exported.body.captures)
      ? exported.body.captures
      : [];
    const exportedCorrections = Array.isArray(exported.body.corrections)
      ? exported.body.corrections
      : [];
    assert(
      exported.response.status === 200 &&
        exported.body.complete === true &&
        exportedCaptures.some(
          (item: any) =>
            item.id === captureId &&
            item.original_text === state!.create.originalText,
        ) &&
        exportedCorrections.some(
          (item: any) =>
            item.capture_id === captureId &&
            item.text === state!.correction.text,
        ),
      "export_complete_with_synthetic_lifecycle",
      receipt,
    );

    const owned = await requireOwnedCapture();
    assert(owned, "cleanup_target_matches_own_synthetic_source", receipt);
    const deletion = await json(
      "capture_delete",
      `/api/captures/${captureId}`,
      { method: "DELETE" },
    );
    assert(
      deletion.response.status === 200 &&
        deletion.body.activeDataDeleted === true,
      "own_capture_deleted",
      receipt,
    );
    state.deleted = true;
    await persist();
    const stale = await request("deleted_key_retry", "/api/captures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.create),
    });
    await stale.body?.cancel();
    assert(stale.status === 410, "deleted_idempotency_key_gone", receipt);
    const deletedDetail = await request(
      "deleted_capture_detail",
      `/api/captures/${captureId}`,
    );
    await deletedDetail.body?.cancel();
    assert(
      deletedDetail.status === 404,
      "deleted_capture_detail_not_found",
      receipt,
    );
    const deletedSearch = await json(
      "deleted_capture_search",
      `/api/captures?q=${encodeURIComponent(originalMarker)}`,
    );
    assert(
      deletedSearch.response.status === 200 &&
        !deletedSearch.body.captures?.some(
          (item: any) => item.id === captureId,
        ),
      "deleted_capture_absent_from_search",
      receipt,
    );
    const finalExport = await json("export_after_delete", "/api/export");
    const finalCaptures = Array.isArray(finalExport.body.captures)
      ? finalExport.body.captures
      : [];
    const finalCorrections = Array.isArray(finalExport.body.corrections)
      ? finalExport.body.corrections
      : [];
    assert(
      finalExport.response.status === 200 &&
        finalExport.body.complete === true &&
        !finalCaptures.some((item: any) => item.id === captureId) &&
        !finalCorrections.some((item: any) => item.capture_id === captureId),
      "deleted_capture_absent_from_complete_export",
      receipt,
    );
  };

  const cleanup = async () => {
    if (!state?.createAttempted) {
      receipt.cleanup = { attempted: false, passed: true };
      return;
    }
    receipt.cleanup.attempted = true;
    try {
      if (!state.captureId) {
        const recovered = await postJson(
          "cleanup_recover_create",
          "/api/captures",
          state.create,
        );
        if (
          [200, 201].includes(recovered.response.status) &&
          recovered.body.capture?.originalText === state.create.originalText &&
          uuidPattern.test(recovered.body.capture?.id ?? "")
        ) {
          state.captureId = recovered.body.capture.id;
          await persist();
        }
      }
      if (!state.captureId) throw new Error("cleanup_target_unknown");
      if (state.deleted) {
        receipt.cleanup.passed = true;
        return;
      }
      if (!(await requireOwnedCapture()))
        throw new Error("cleanup_target_unverified");
      const deleted = await json(
        "cleanup_delete",
        `/api/captures/${state.captureId}`,
        { method: "DELETE" },
      );
      const passed =
        deleted.response.status === 200 &&
        deleted.body.activeDataDeleted === true;
      receipt.cleanup.passed = passed;
      assert(passed, "own_capture_cleanup", receipt);
      if (passed) {
        state.deleted = true;
        await persist();
      }
    } catch {
      receipt.cleanup.passed = false;
      receipt.checks.own_capture_cleanup = false;
      throw new Error("own_capture_cleanup_failed");
    }
  };

  try {
    state = await loadOrCreateState(
      statePath,
      target.origin,
      options.expectedRevision.toLowerCase(),
    );
    if (state.deleted) throw new Error("hosted_state_terminal");
    await runAcceptance(
      async () => {
        try {
          await run();
        } catch {
          failedPhase = phase;
          failedStatus = status;
          throw new Error("hosted_acceptance_failed");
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

  try {
    const output = serializeHostedReceipt(receipt, [
      options.accessToken,
      state?.create.idempotencyKey ?? "",
      state?.correction.idempotencyKey ?? "",
      state?.reprocess.idempotencyKey ?? "",
      ownerMarker,
      state?.create.originalText ?? "",
      state?.correction.text ?? "",
    ]);
    await atomicWrite(receiptPath, output);
  } catch {
    receipt.result = "fail";
    receipt.failure = {
      phase: "receipt_write",
      status: null,
      cleanupFailures: receipt.cleanup.passed ? [] : ["synthetic_capture"],
    };
  }
  return receipt;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
) {
  try {
    const result = await runHostedAiAcceptance({
      target: process.env.MONOLITH_STAGING_ORIGIN ?? "",
      accessToken: process.env.MONOLITH_ACCESS_TOKEN ?? "",
      expectedRevision: process.env.MONOLITH_EXPECTED_RELEASE_SHA ?? "",
      statePath: process.env.MONOLITH_HOSTED_ACCEPTANCE_STATE,
      receiptPath: process.env.MONOLITH_HOSTED_ACCEPTANCE_RECEIPT,
    });
    console.log(
      JSON.stringify({
        result: result.result,
        checks: result.checks,
        statuses: result.statuses,
        timingsMs: result.timingsMs,
        cleanup: result.cleanup,
      }),
    );
    if (result.result !== "pass") process.exitCode = 1;
  } catch {
    console.error(
      JSON.stringify({ result: "fail", phase: "hosted_acceptance" }),
    );
    process.exitCode = 1;
  }
}
