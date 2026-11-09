/** Test-harness coordination only; retains failures without exposing their contents. */
export class AcceptanceFailure extends AggregateError {
  constructor(
    readonly runFailed: boolean,
    runError: unknown,
    readonly cleanupFailures: string[],
    cleanupErrors: unknown[],
  ) {
    super(
      [...(runFailed ? [runError] : []), ...cleanupErrors],
      "Acceptance run or cleanup failed",
    );
  }
}

/** Attempt every cleanup, preserve the primary failure, and publish only after success. */
export async function runAcceptance(
  run: () => Promise<void>,
  cleanups: Array<{ name: string; run: () => Promise<void> }>,
  publish: () => Promise<void>,
) {
  let runFailed = false;
  let runError: unknown;
  try {
    await run();
  } catch (error) {
    runFailed = true;
    runError = error;
  }
  const cleanupFailures: string[] = [];
  const cleanupErrors: unknown[] = [];
  for (const cleanup of cleanups) {
    try {
      await cleanup.run();
    } catch (error) {
      cleanupFailures.push(cleanup.name);
      cleanupErrors.push(error);
    }
  }
  if (runFailed || cleanupFailures.length)
    throw new AcceptanceFailure(
      runFailed,
      runError,
      cleanupFailures,
      cleanupErrors,
    );
  await publish();
}
