import { describe, expect, it, vi } from "vitest";
import {
  runLiveDisabledAcceptance,
  sanitizedReceipt,
  validateTarget,
  type AcceptanceReceipt,
} from "../infra/cloudflare/staging-acceptance.ts";

describe("live disabled-mode acceptance safety", () => {
  it("accepts only the exact approved HTTPS origin", () => {
    expect(validateTarget("https://monolith.sabrathena.com").origin).toBe(
      "https://monolith.sabrathena.com",
    );
    for (const target of [
      "http://monolith.sabrathena.com",
      "https://monolith.sabrathena.com.attacker.invalid",
      "https://staging.example",
      "https://monolith.sabrathena.com/path",
      "https://user@monolith.sabrathena.com",
    ])
      expect(() => validateTarget(target)).toThrow("target_not_approved");
  });

  it("stops before any mutation unless status explicitly confirms disabled mode", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        mode: "enabled",
        processingEnabled: true,
        semanticRecall: true,
      }),
    );
    const result = await runLiveDisabledAcceptance({
      target: "https://monolith.sabrathena.com",
      token: "owner-token-secret-value",
      fetchImpl,
      receiptPath: ".tmp/test-staging-acceptance-disabled.json",
    });
    expect(result.result).toBe("fail");
    expect(result.checks.processing_and_models_disabled).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0][0])).toContain(
      "/api/intelligence/status",
    );
    expect(result.cleanup).toEqual({ attempted: false, passed: true });
  });

  it("rejects redirects and records only safe status metadata", async () => {
    const result = await runLiveDisabledAcceptance({
      target: "https://monolith.sabrathena.com",
      token: "redirect-token-secret",
      fetchImpl: vi.fn<typeof fetch>(
        async () =>
          new Response(null, {
            status: 302,
            headers: { Location: "https://login.example/private?token=secret" },
          }),
      ),
      receiptPath: ".tmp/test-staging-acceptance-redirect.json",
    });
    expect(result.result).toBe("fail");
    expect(result.failure?.phase).toBe("intelligence_status");
    expect(result.statuses.intelligence_status).toBe(302);
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("refuses to serialize a receipt containing the supplied token", () => {
    const receipt: AcceptanceReceipt = {
      result: "fail",
      target: "https://monolith.sabrathena.com",
      checks: {},
      statuses: {},
      timingsMs: {},
      cleanup: { attempted: false, passed: true },
      failure: {
        phase: "owner-token-secret",
        status: null,
        cleanupFailures: [],
      },
    };
    expect(() => sanitizedReceipt(receipt, "owner-token-secret")).toThrow(
      "receipt_redaction_failed",
    );
  });

  it("recovers and deletes a committed capture after its create response is truncated", async () => {
    const captureId = "721e8c86-f4a1-4aad-b6ca-262aeea1a11a";
    let committedInput: Record<string, unknown> | undefined;
    let deleted = false;
    const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/intelligence/status")
        return Response.json({
          mode: "disabled",
          processingEnabled: false,
          semanticRecall: false,
        });
      if (url.pathname === "/api/captures" && init?.method === "POST") {
        const submitted = JSON.parse(String(init.body)) as Record<
          string,
          unknown
        >;
        if (!committedInput) {
          committedInput = submitted;
          // Simulate the server committing the write before the client receives
          // a truncated response body.
          return new Response('{"capture":', { status: 201 });
        }
        expect(submitted).toEqual(committedInput);
        return Response.json({ capture: { id: captureId } }, { status: 200 });
      }
      if (
        url.pathname === `/api/captures/${captureId}` &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return Response.json({ activeDataDeleted: true });
      }
      throw new Error("unexpected_injected_request");
    });

    const result = await runLiveDisabledAcceptance({
      target: "https://monolith.sabrathena.com",
      token: "commit-response-token-secret",
      fetchImpl,
      receiptPath: ".tmp/test-staging-acceptance-ambiguous-create.json",
    });

    expect(result.result).toBe("fail");
    expect(result.failure?.phase).toBe("capture_create");
    expect(result.cleanup).toEqual({ attempted: true, passed: true });
    expect(result.statuses.cleanup_recover_create).toBe(200);
    expect(deleted).toBe(true);
    expect(committedInput?.idempotencyKey).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain(
      "commit-response-token-secret",
    );
  });
});
