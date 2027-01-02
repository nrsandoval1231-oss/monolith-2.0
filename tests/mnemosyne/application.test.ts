import { describe, expect, it } from "vitest";
import { intentSource } from "./application-weight";
import { databaseUrl } from "./application";

describe("isolated application baseline", () => {
  it("changes exactly the rank prior", () => {
    const source = "score + 12 / Math.sqrt(1 + rank)";
    expect(intentSource(source, "12")).toBe(source);
    expect(intentSource(source, "3")).toBe("score + 3 / Math.sqrt(1 + rank)");
    expect(() => intentSource(source + source, "3")).toThrow();
    expect(() => intentSource("other", "3")).toThrow();
  });
  it("requires the dedicated loopback database", () => {
    expect(
      databaseUrl("postgresql://lab@127.0.0.1:55583/mnemosyne_app_test"),
    ).toContain("/mnemosyne_app_test");
    for (const url of [
      undefined,
      "postgresql://lab@localhost:55583/mnemosyne_app_test",
      "postgresql://lab@127.0.0.1:55583/postgres",
      "postgresql://lab@127.0.0.1:55583/mnemosyne_app_test?x=1",
    ])
      expect(() => databaseUrl(url)).toThrow();
  });
});
