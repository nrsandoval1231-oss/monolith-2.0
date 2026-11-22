/**
 * Neon dumps carry Neon-only storage options (`ALTER TABLE ONLY t ALTER COLUMN c SET (pg_attver=N);`) that ordinary
 * PostgreSQL rejects. They are metadata, not data or schema. This filter removes exactly those lines, counts them,
 * and passes everything else through untouched, so any OTHER incompatibility still fails the load loudly.
 * Found on the first real staging restore drill (tests/evidence/backup/restore-check-20261118.txt on the
 * staging stack); the drill that proved it is the reason this is not left to `pg_restore --exit-on-error`.
 */
import { Transform, type TransformCallback } from "node:stream";

export const NEON_ONLY_LINE =
  /^ALTER TABLE ONLY .+ ALTER COLUMN .+ SET \(pg_attver=\d+\);$/;

export class NeonOnlyFilter extends Transform {
  stripped = 0;
  private tail = "";
  override _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: TransformCallback,
  ) {
    const lines = (this.tail + chunk.toString("utf8")).split("\n");
    this.tail = lines.pop() ?? "";
    callback(null, this.keep(lines));
  }
  override _flush(callback: TransformCallback) {
    callback(null, this.tail ? this.keep([this.tail]) : undefined);
  }
  private keep(lines: string[]) {
    const kept = lines.filter((line) => {
      if (NEON_ONLY_LINE.test(line.trimEnd())) {
        this.stripped++;
        return false;
      }
      return true;
    });
    return kept.length ? kept.join("\n") + "\n" : "";
  }
}
