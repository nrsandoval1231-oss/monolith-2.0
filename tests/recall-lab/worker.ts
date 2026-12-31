import { parentPort } from "node:worker_threads";
import { history, captures, reference } from "../longmemeval/corpus";
import { replay } from "./replay";

parentPort!.on("message", ({ row, i, control, strategies }) => {
  const source = captures(history(row), i);
  const results = replay(
    row.question,
    source,
    control,
    strategies,
    () => reference(row),
    true,
  );
  parentPort!.postMessage(results);
});
