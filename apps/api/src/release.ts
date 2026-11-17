const revisionPattern = /^[a-f0-9]{40}$/i;

/** Add build provenance only to API responses that passed authentication. */
export function withReleaseRevision(
  response: Response,
  request: Request,
  revision: unknown,
): Response {
  const url = new URL(request.url);
  if (!/^\/api(?:\/|$)/.test(url.pathname) || response.status === 401)
    return response;

  const headers = new Headers(response.headers);
  headers.delete("X-Monolith-Revision");
  if (typeof revision === "string" && revisionPattern.test(revision))
    headers.set("X-Monolith-Revision", revision.toLowerCase());
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
