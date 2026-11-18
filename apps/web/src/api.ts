export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
const isTimeout = (e: unknown) =>
  e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
export async function api<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = 15000,
): Promise<T> {
  const idempotent = !init?.method || init.method === "GET";
  // Reads are safe to repeat: one retry hides a transient hiccup. Writes and recall are not retried.
  const attempts = idempotent ? 2 : 1;
  let response: Response | undefined;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      response = await fetch(path, {
        ...init,
        credentials: "same-origin",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/json", ...init?.headers },
      });
    } catch (e) {
      if (attempt < attempts) continue;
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
  if (response.status === 401 || response.redirected)
    throw new ApiError(
      "Your session has ended. Sign in again to continue.",
      401,
    );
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
      result.error?.message ??
        "Something went wrong. Your text is still here; please retry.",
      response.status,
    );
  return result as T;
}
