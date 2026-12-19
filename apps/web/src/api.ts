import type {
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
export async function api<T>(
  path: string,
  init?: RequestInit & { retryRead?: boolean },
  timeoutMs = 15000,
): Promise<T> {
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
          : path === "/api/export"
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
