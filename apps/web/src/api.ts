export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = 15000,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError(
      path === "/api/export"
        ? "Could not prepare your export. No file was created; please retry."
        : init?.method === "DELETE"
          ? "Could not confirm deletion. Please retry."
          : !init?.method || init.method === "GET" || path === "/api/recall"
            ? "Could not reach the server. Please try again."
            : "Could not confirm the save. Your text is still here; please retry.",
      0,
    );
  }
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
