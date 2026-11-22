/**
 * Content-free request log line for Workers observability: method, route shape with identifiers masked, status
 * and duration only. Never query strings, headers, bodies or identifiers (a UUID in a path is masked).
 */
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export function requestLog(
  request: Request,
  status: number,
  startedAt: number,
  failure?: unknown,
): string {
  const path = new URL(request.url).pathname.replace(uuid, ":id").slice(0, 120);
  return JSON.stringify({
    event: "api_request",
    method: request.method,
    path,
    status,
    ms: Date.now() - startedAt,
    ...(failure === undefined
      ? {}
      : { error: failure instanceof Error ? failure.name : "unknown" }),
  });
}
