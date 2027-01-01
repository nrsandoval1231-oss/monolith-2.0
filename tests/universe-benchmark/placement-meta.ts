/** Only a file Houdini really produced may be measured as Arm B. */
export function placementProblem(
  meta: Record<string, unknown>,
  expected: { count: number; links: number },
): string | null {
  const licence = meta.licence as Record<string, unknown> | undefined;
  if (meta.synthetic_test_fixture) return "file is a synthetic test fixture";
  if (meta.arm !== "houdini" || !meta.houdini_version)
    return "file meta does not stamp Houdini as its producer";
  if (typeof licence?.commercial_eligible !== "boolean")
    return "file carries no licence stamp";
  if (meta.count !== expected.count || meta.links !== expected.links)
    return "file was built for a different count of notes or links";
  return null;
}
