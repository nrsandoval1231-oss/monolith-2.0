import { describe, expect, it } from "vitest";
import {
  connectionSummary,
  passageLocation,
} from "../apps/web/src/connection-evidence";

describe("connection evidence presentation", () => {
  it("keeps the author's statements separate from owner confirmation", () => {
    expect(
      connectionSummary({
        type: "independent_verification",
        status: "suggested",
        provenance: "explicit",
      }),
    ).toBe("independent verification · Suggested · Stated in the notes");
    expect(
      connectionSummary({
        type: "complementary_responsibilities",
        status: "accepted",
        provenance: "inferred",
      }),
    ).toBe(
      "complementary responsibilities · Confirmed by you · Inferred from the passages",
    );
  });

  it("retains exact original revision offsets and avoids inventing legacy ones", () => {
    expect(
      passageLocation({ noteVersion: 0, spanStart: 0, spanEnd: 14 }),
    ).toEqual({ version: 0, start: 0, end: 14 });
    expect(passageLocation({ noteVersion: 3, spanStart: 8 })).toBeUndefined();
  });
});
