/** Which jobs run, and which of their results count. Pure, so it can be tested. */
export type Job = {
  key: string;
  arm: string;
  count: number;
  profile: string;
  pass: string;
  quality: string;
  repeat: number;
};
type Row = { key: string; status: string };

/** A job with one of these is finished. "error" and "contaminated" are not. */
export const FINAL = new Set(["ok", "unverified"]);

export function planJobs(plan: {
  arms: string[];
  scales: number[];
  profiles: string[];
  passes: string[];
  qualities: string[];
  repeats: number;
  /** True once Arm B is measured at this scale, making it a third real arm. */
  houdiniReal: (count: number) => boolean;
}) {
  const jobs: Job[] = [];
  for (let repeat = 0; repeat < plan.repeats; repeat++)
    for (const count of plan.scales)
      for (const profile of plan.profiles)
        for (const pass of plan.passes)
          for (const quality of plan.qualities) {
            // Reversing suits two arms; with three it would pin the middle one.
            const turn = repeat % plan.arms.length;
            const arms =
              plan.arms.includes("houdini") && plan.houdiniReal(count)
                ? [...plan.arms.slice(turn), ...plan.arms.slice(0, turn)]
                : repeat % 2
                  ? [...plan.arms].reverse()
                  : plan.arms;
            for (const arm of arms)
              jobs.push({
                key: [arm, count, profile, pass, quality, repeat].join("|"),
                arm,
                count,
                profile,
                pass,
                quality,
                repeat,
              });
          }
  return jobs;
}

export const failedAttempts = (rows: Row[], key: string) =>
  rows.filter((r) => r.key === key && !FINAL.has(r.status)).length;

/** In planned order: unfinished jobs that have not used up their attempts. */
export const pendingJobs = (planned: Job[], rows: Row[], cap: number) =>
  planned.filter(
    (job) =>
      !rows.some((r) => r.key === job.key && FINAL.has(r.status)) &&
      failedAttempts(rows, job.key) < cap,
  );

/** An unreadable utilisation is unknown, which is not the same as idle. */
export const isIdle = (utilisation: number | null, threshold: number) =>
  utilisation !== null && utilisation <= threshold;

export async function waitForIdle(
  read: () => number | null,
  threshold: number,
  waitS: number,
  sleep: (ms: number) => Promise<unknown>,
  now = Date.now,
) {
  const started = now();
  let utilisation = read();
  while (!isIdle(utilisation, threshold) && now() - started < waitS * 1000) {
    await sleep(3000);
    utilisation = read();
  }
  return {
    utilisation,
    waitedS: (now() - started) / 1000,
    idle: isIdle(utilisation, threshold),
  };
}

/** Decided on GPU utilisation alone, never on what was measured. */
export function settle<T extends { status: string; reason?: string }>(
  result: T,
  utilisationAfter: number | null,
  threshold: number,
): T {
  if (result.status !== "ok" || isIdle(utilisationAfter, threshold))
    return result;
  return {
    ...result,
    status: "contaminated",
    reason:
      utilisationAfter === null
        ? "GPU utilisation unknown after the run"
        : `GPU at ${utilisationAfter}% after the run`,
  };
}
