import type {
  RecallResponse,
  CollectionList,
  ContextualRecall,
  NoteOrganization,
  NoteRelationshipList,
  NoteRelationshipReview,
  NoteRelationshipReviewInput,
  OrganizationPatch,
  RejectedNoteRelationshipPage,
} from "@monolith/contracts";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

type OrganizationChanges = Omit<
  OrganizationPatch,
  "noteVersion" | "operationVersion"
>;

export function readOrganization(captureId: string) {
  return api<{ organization: NoteOrganization }>(
    `/api/captures/${encodeURIComponent(captureId)}/organization`,
  );
}

export function saveOrganization(
  captureId: string,
  current: NoteOrganization,
  changes: OrganizationChanges,
) {
  return api<{ organization: NoteOrganization }>(
    `/api/captures/${encodeURIComponent(captureId)}/organization`,
    {
      method: "PATCH",
      body: JSON.stringify({
        noteVersion: current.noteVersion,
        operationVersion: current.operationVersion,
        ...changes,
      }),
    },
  );
}

export function readRelationships(captureId: string) {
  return api<NoteRelationshipList>(
    `/api/captures/${encodeURIComponent(captureId)}/relationships`,
  );
}

export function readRejectedRelationships(captureId: string, cursor?: string) {
  const suffix = cursor ? `?${new URLSearchParams({ cursor })}` : "";
  return api<RejectedNoteRelationshipPage>(
    `/api/captures/${encodeURIComponent(captureId)}/relationships/rejected${suffix}`,
  );
}

export function reviewRelationship(
  captureId: string,
  relationshipId: string,
  input: NoteRelationshipReviewInput,
) {
  return api<{ review: NoteRelationshipReview }>(
    `/api/captures/${encodeURIComponent(captureId)}/relationships/${encodeURIComponent(relationshipId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
}

export function readContextualRecall(
  captureId: string,
  version: number,
  offset: number,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({
    version: String(version),
    offset: String(offset),
  });
  return api<ContextualRecall>(
    `/api/captures/${encodeURIComponent(captureId)}/contextual-recall?${query}`,
    { signal, retryRead: false },
  );
}

/** A null name returns the collection to its automatic name. */
export function renameCollection(collectionId: string, name: string | null) {
  return api<{ renamed: boolean }>(
    `/api/collections/${encodeURIComponent(collectionId)}`,
    { method: "PATCH", body: JSON.stringify({ name }) },
  );
}

export function readCollections(cursor?: string) {
  const params = new URLSearchParams(cursor ? { cursor } : {});
  return api<CollectionList>("/api/collections?" + params);
}
const SESSION_ENDED = "Your session has ended. Sign in again to continue.";
/** Tell the app shell (which shows a sign-in link and keeps drafts) that the Access session is gone. */
let sessionEndedAnnounced = false;
function announceSessionEnded() {
  sessionEndedAnnounced = true;
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event("monolith:session-ended"));
}
/**
 * An expired Access session answers with a cross-origin redirect, which the page's connect-src policy blocks,
 * so the original request looks like a network failure. A same-origin probe that is not followed distinguishes it.
 */
async function sessionHasEnded(signal?: AbortSignal | null): Promise<boolean> {
  try {
    const timeout = AbortSignal.timeout(5000);
    const probe = await fetch("/api/session", {
      redirect: "manual",
      credentials: "same-origin",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    return (
      probe.type === "opaqueredirect" ||
      probe.status === 401 ||
      probe.status === 403
    );
  } catch {
    return false;
  }
}
const isTimeout = (e: unknown) =>
  e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
async function requestApi(
  path: string,
  init?: RequestInit & { retryRead?: boolean },
  timeoutMs = 15000,
): Promise<Response> {
  const { retryRead = true, ...request } = init ?? {};
  const idempotent = !request.method || request.method === "GET";
  // Reads can retry once. Contextual polling owns its request budget.
  const attempts = idempotent && retryRead ? 2 : 1;
  let response: Response | undefined;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    request.signal?.throwIfAborted();
    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      response = await fetch(path, {
        ...request,
        credentials: "same-origin",
        signal: request.signal
          ? AbortSignal.any([request.signal, timeout])
          : timeout,
        headers: { "Content-Type": "application/json", ...request.headers },
      });
    } catch (e) {
      request.signal?.throwIfAborted();
      if (attempt < attempts) continue;
      const expired = await sessionHasEnded(request.signal);
      request.signal?.throwIfAborted();
      if (expired) {
        announceSessionEnded();
        throw new ApiError(SESSION_ENDED, 401);
      }
      throw new ApiError(
        isTimeout(e) && idempotent
          ? "This is taking too long. Please try again."
          : path === "/api/export" || path === "/api/export/markdown"
            ? "Could not prepare your export. No file was created; please retry."
            : init?.method === "DELETE"
              ? "Could not confirm deletion. Please retry."
              : idempotent || path === "/api/recall"
                ? "Could not reach the server. Please try again."
                : "Could not confirm the save. Your text is still here; please retry.",
        0,
      );
    }
    if (
      idempotent &&
      attempt < attempts &&
      [502, 503, 504].includes(response.status)
    )
      continue;
    break;
  }
  if (!response) throw new ApiError("Could not reach the server.", 0);
  if (response.status === 401 || response.redirected) {
    announceSessionEnded();
    throw new ApiError(SESSION_ENDED, 401);
  }
  if (sessionEndedAnnounced && typeof window !== "undefined") {
    sessionEndedAnnounced = false;
    window.dispatchEvent(new Event("monolith:session-restored"));
  }
  return response;
}

async function jsonResponse<T>(response: Response): Promise<T> {
  let result;
  try {
    result = await response.json();
  } catch {
    throw new ApiError(
      "Monolith could not respond. Your text is still here; please retry.",
      response.status,
    );
  }
  if (!response.ok)
    throw new ApiError(
      result?.error?.message ??
        "Something went wrong. Your text is still here; please retry.",
      response.status,
      typeof result?.error?.code === "string" ? result.error.code : undefined,
    );
  return result as T;
}

export async function api<T>(
  path: string,
  init?: RequestInit & { retryRead?: boolean },
  timeoutMs = 15000,
): Promise<T> {
  return jsonResponse<T>(await requestApi(path, init, timeoutMs));
}

export async function readMarkdownArchive(): Promise<Blob> {
  const response = await requestApi("/api/export/markdown", undefined, 30000);
  if (!response.ok) await jsonResponse(response);

  const size = Number(response.headers.get("Content-Length"));
  const archive = await response.blob();
  // The server writes an uncommented ZIP. Check that the end record points to
  // the complete directory before the caller creates a local download.
  const endRecordBytes = 22;
  const directoryEnd = new DataView(
    await archive.slice(-endRecordBytes).arrayBuffer(),
  );
  if (
    archive.type !== "application/zip" ||
    size !== archive.size ||
    size <= endRecordBytes ||
    directoryEnd.getUint32(0, true) !== 0x06054b50 ||
    directoryEnd.getUint16(10, true) === 0 ||
    directoryEnd.getUint16(20, true) !== 0 ||
    directoryEnd.getUint32(12, true) + directoryEnd.getUint32(16, true) !==
      size - endRecordBytes
  )
    throw new Error(
      "Export was incomplete. No file was created. Please retry.",
    );
  return archive;
}

/**
 * Ask a question, telling the server which time zone "today" is in. A server
 * that does not know the field rejects the whole request before answering, so
 * that one refusal is repeated without it.
 */
export async function askRecall(
  input: { question: string; context?: string; repositoryIds?: string[] },
  signal?: AbortSignal,
): Promise<RecallResponse> {
  const send = (body: object) =>
    api<RecallResponse>(
      "/api/recall",
      { method: "POST", body: JSON.stringify(body), signal },
      90000,
    );
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!timeZone) return send(input);
  try {
    return await send({ ...input, timeZone });
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "invalid_input")
      throw error;
    return send(input);
  }
}
