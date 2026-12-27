/**
 * Which notes are connected to the best ones by a shared name or identifier, rarer ones counting more.
 * Names are words the owner writes capitalised more often than not.
 */

const ordinary = new Set(
  "i i'm the a an and or but if in on at is it its of to for my we he she they this that not no so now then with from by as be was are has have had will can do did yes ok ask got new old mon tue wed thu fri sat sun monday tuesday wednesday thursday friday saturday sunday jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december re fw pm am dr mr mrs ms st".split(
    " ",
  ),
);
const WORD = /\p{L}[\p{L}'’]+/gu;
const IDENTIFIER =
  /(?<![\p{L}\p{N}_-])(?=[\p{L}\p{N}_-]*\p{N})(?=[\p{L}\p{N}_-]*\p{L})[\p{L}\p{N}_-]{4,}/gu;
const stem = (word: string) => word.toLowerCase().replace(/['’]s$/u, "");

/** Notes read between two turns of the event loop. */
const SLICE = 500;
const pause = () => new Promise<void>((done) => setImmediate(done));

/** Each note's names and identifiers, and the notes holding each. */
export async function entitiesOf(texts: Map<string, string>) {
  const capital = new Map<string, number>();
  const words = new Map<string, string[]>();
  let read = 0;
  for (const [id, text] of texts) {
    if (++read % SLICE === 0) await pause();
    const own = text.match(WORD) ?? [];
    words.set(id, own);
    for (const word of own) {
      const key = stem(word);
      capital.set(
        key,
        (capital.get(key) ?? 0) + (/^\p{Lu}/u.test(word) ? 1 : -1),
      );
    }
  }
  const entities = new Map<string, Set<string>>();
  const holders = new Map<string, string[]>();
  for (const [id, text] of texts) {
    if (++read % SLICE === 0) await pause();
    const found = new Set<string>();
    for (const word of words.get(id)!) {
      const key = stem(word);
      if (key.length > 2 && capital.get(key)! > 0 && !ordinary.has(key))
        found.add(key);
    }
    for (const [code] of text.matchAll(IDENTIFIER))
      found.add(code.toLowerCase());
    entities.set(id, found);
    for (const entity of found)
      (holders.get(entity) ?? holders.set(entity, []).get(entity)!).push(id);
  }
  return { entities, holders };
}

/** Candidates considered per seed for the similarity that breaks ties between shared names. */
const NEAREST = 200;
const PER_SEED = 12;

/** For each seed, the notes sharing its entities with how much they share, weighted by rarity. */
export function shared(
  { entities, holders }: Awaited<ReturnType<typeof entitiesOf>>,
  seeds: string[],
): Map<string, Map<string, number>> {
  return new Map(
    seeds.map((seed) => {
      const weights = new Map<string, number>();
      for (const entity of entities.get(seed) ?? []) {
        const notes = holders.get(entity)!;
        const rarity = Math.log(entities.size / notes.length);
        for (const id of notes)
          if (id !== seed) weights.set(id, (weights.get(id) ?? 0) + rarity);
      }
      return [
        seed,
        new Map([...weights].sort((a, b) => b[1] - a[1]).slice(0, NEAREST)),
      ];
    }),
  );
}

/**
 * Every connected note, best first. Each seed gives its twelve closest (shared rarity and meaning) a
 * share that falls with the seed's rank and their place.
 */
export function connected(
  seeds: string[],
  weights: Map<string, Map<string, number>>,
  similarity: (seed: string, note: string) => number,
): string[] {
  const scores = new Map<string, number>();
  seeds.forEach((seed, rank) => {
    const near = [...(weights.get(seed) ?? [])]
      .map(([id, w]) => [id, w / 6 + 2 * similarity(seed, id)] as const)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, PER_SEED);
    near.forEach(([id], i) =>
      scores.set(id, (scores.get(id) ?? 0) + 1 / (3 + rank) / (1 + 0.5 * i)),
    );
  });
  return [...scores.keys()].sort(
    (a, b) => scores.get(b)! - scores.get(a)! || a.localeCompare(b),
  );
}
