/**
 * Passage-grounded recall and zero-trust citation verification over current owner notes.
 *
 * Flow:
 * 1. Hop-1 hybrid retrieval (exact identifiers + numeric cores + BM25 + pgvector passage embeddings,
 *    including multi-clause decomposition for compound questions).
 * 2. Optional Hop-2 bridge retrieval when Hop-1 notes point to a renamed entity, swapped item,
 *    selected option, or missing second half of a multi-note question.
 * 3. Grounded LLM synthesis over eligible, non-rejected, chronologically dated current notes.
 * 4. Atomic REPEATABLE READ READ ONLY snapshot re-verification of every citation:
 *    - Owner-scoped, active (non-deleted), current note_version / correction_version
 *    - Exact Unicode codepoint [spanStart, spanEnd] and SHA-256 hash
 *    - Zero overlap with owner-rejected memory quotes
 *    - Zero-fabrication gate: abstain if any supporting citation fails verification.
 */
import type { Pool } from "pg";
import type {
  DirectRecallPassage,
  MemoryEvidence,
  OwnerModel,
  PassageNoteInput,
  RecallResponse,
} from "@monolith/contracts";
import { sourceHash } from "@monolith/memory";
import { covers, holds } from "./note-sql";
import {
  NOTE_LIMIT,
  NoteSearch,
  readableNote,
  isOutdated,
  searchStems,
  type NoteRow,
  type NoteRanking,
  type QuestionEmbedder,
} from "./note-search";

const HOP1_NOTE_LIMIT = 12;
const HOP2_EXTRA_LIMIT = 6;
const MAX_SYNTHESIS_NOTES = 18;
const MAX_NOTE_CHARS = 2400;
const SYNTHESIS_TIMEOUT_MS = 60000;
const EXPAND_TIMEOUT_MS = 30000;

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function dayOfWeekUtc(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Unknown" : WEEKDAYS[d.getUTCDay()]!;
}

/** Extract clean sub-clauses for multi-topic or comparative questions (general, domain-agnostic). */
export function decomposeSearchQueries(
  question: string,
  context?: string,
): string[] {
  const q = question.trim();
  const prior = context?.trim();
  const full = prior ? `${prior} ${q}` : q;
  const queries = [full];
  if (prior && q.length >= 6) queries.push(q);

  // Extract paired clauses from "between X and Y" (e.g., schedule conflicts, comparisons, deltas)
  const betweenMatch =
    /\bbetween\s+([^?,.;]{4,80}?)\s+and\s+([^?,.;]{4,80})/iu.exec(q);
  if (betweenMatch) {
    for (const raw of [betweenMatch[1], betweenMatch[2]]) {
      const cleaned = raw
        .replace(/^[\s,?!.]+|[\s,?!.]+$/gu, "")
        .replace(/^(?:the|my|our|a|an)\s+/iu, "")
        .trim();
      if (
        cleaned.length >= 6 &&
        !queries.some(
          (existing) => existing.toLowerCase() === cleaned.toLowerCase(),
        )
      ) {
        queries.push(cleaned);
      }
    }
  }

  // Split comparative / dual-topic / schedule-conflict questions
  const whole = q.replace(/^[\s,?!.]+|[\s,?!.]+$/gu, "").toLowerCase();
  const parts = q
    .split(
      /\s*(?:\?+|;|\b(?:vs\.?|versus|compared to|different from|fall on|conflict with|overlap with|clash with|collide with|interfere with|line up with|(?:on the )?same (?:day|date|time|week) as|before it|as well as|along with|and what|and when|and where|and who|and how)\b)\s*/iu,
    )
    .map((p) => p.replace(/^[\s,?!.]+|[\s,?!.]+$/gu, "").trim())
    .filter((p) => p.length >= 10 && p.toLowerCase() !== whole);

  for (const p of parts.slice(0, 3)) {
    if (
      !queries.some((existing) => existing.toLowerCase() === p.toLowerCase())
    ) {
      queries.push(p);
    }
  }
  return queries.slice(0, 5);
}

/** Keep the retrieved passage and question matches, with neighbours in their original order.
 * Never splice rejected sentences back in when rendering a corrected note. */
function passageWindow(row: NoteRow, question: string): string {
  const { all, allowed, where, correctionId } = readableNote(row);
  const near = correctionId ? null : row.span;
  const wanted = searchStems(question);
  const lines = all.flatMap((sentence, i) => {
    if (!allowed[i] || holds(sentence, where, row.rejected)) return [];
    const outdated = isOutdated(row, where, sentence);
    const text = outdated
      ? `[Marked outdated by owner] ${sentence.text}`
      : sentence.text;
    const matched = near && sentence.start < near[1] && sentence.end > near[0];
    const terms = searchStems(sentence.text);
    const score =
      [...wanted].filter((term) => terms.has(term)).length + (matched ? 2 : 0);
    return [{ text, score }];
  });
  const selected = new Set<number>();
  let left = MAX_NOTE_CHARS;
  const take = (i: number) => {
    const line = lines[i];
    if (!line || selected.has(i) || line.text.length > left) return;
    selected.add(i);
    left -= line.text.length + 1;
  };
  for (const { i } of lines
    .map((line, i) => ({ i, score: line.score }))
    .sort((a, b) => b.score - a.score)) {
    take(i);
    take(i - 1);
    take(i + 1);
  }
  return lines
    .filter((_, i) => selected.has(i))
    .map((line) => line.text)
    .join("\n");
}

/** Apply the same review and clipping rules to the capture and its separately labelled correction. */
function passageInput(
  row: NoteRow,
  question: string,
  index: number,
): PassageNoteInput | null {
  const text = passageWindow(
    { ...row, correction_id: null, correction: null },
    question,
  );
  const correction = row.correction_id ? passageWindow(row, question) : null;
  if (!text && !correction) return null;
  const capturedAt = new Date(row.captured_at).toISOString();
  return {
    index,
    capturedAt,
    dayOfWeek: dayOfWeekUtc(capturedAt),
    noteVersion: row.note_version,
    text,
    correction,
  };
}

/**
 * Anchor a model-returned quote verbatim inside `source` and return exact Unicode codepoint offsets
 * [spanStart, spanEnd] plus the exact verbatim slice from `source`.
 */
export function anchorVerbatimQuote(
  source: string,
  rawQuote: string,
): { quote: string; spanStart: number; spanEnd: number } | null {
  const candidates = [
    rawQuote.trim(),
    rawQuote
      .trim()
      .replace(/^[“”"']+|[“”"']+$/gu, "")
      .trim(),
  ].filter((c, i, arr) => c.length >= 3 && arr.indexOf(c) === i);
  if (!candidates.length) return null;

  const points = Array.from(source);

  // 1. Direct exact substring match (tries raw trimmed first, then outer-quote-trimmed)
  for (const trimmed of candidates) {
    const exactIdx = source.indexOf(trimmed);
    if (exactIdx >= 0) {
      const spanStart = Array.from(source.slice(0, exactIdx)).length;
      const spanEnd = spanStart + Array.from(trimmed).length;
      return {
        quote: points.slice(spanStart, spanEnd).join(""),
        spanStart,
        spanEnd,
      };
    }
  }

  // 2. Normalized punctuation/whitespace/case-preserving map back to exact original codepoints
  const normChars: string[] = [];
  const normToOrig: number[] = [];
  let prevSpace = false;
  for (let i = 0; i < points.length; i++) {
    let ch = points[i]!.normalize("NFKC");
    if (/\s/u.test(ch)) {
      if (prevSpace) continue;
      ch = " ";
      prevSpace = true;
    } else {
      prevSpace = false;
      if (/[“”„‟]/u.test(ch)) ch = '"';
      else if (/[‘’‚‛]/u.test(ch)) ch = "'";
      else if (/[–—−‐‑]/u.test(ch)) ch = "-";
    }
    for (const c of Array.from(ch.toLowerCase())) {
      normChars.push(c);
      normToOrig.push(i);
    }
  }
  const normSource = normChars.join("");

  for (const trimmed of candidates) {
    const normQuery = trimmed
      .normalize("NFKC")
      .replace(/[“”„‟]/gu, '"')
      .replace(/[‘’‚‛]/gu, "'")
      .replace(/[–—−‐‑]/gu, "-")
      .replace(/\s+/gu, " ")
      .toLowerCase()
      .trim();

    if (normQuery.length < 3) continue;
    const normIdx = normSource.indexOf(normQuery);
    if (normIdx >= 0) {
      const start = Array.from(normSource.slice(0, normIdx)).length;
      const normEndIdx = start + Array.from(normQuery).length - 1;
      const spanStart = normToOrig[start]!;
      const spanEnd = Math.min(points.length, normToOrig[normEndIdx]! + 1);
      if (spanEnd > spanStart) {
        return {
          quote: points.slice(spanStart, spanEnd).join(""),
          spanStart,
          spanEnd,
        };
      }
    }
  }

  // A matching clause cannot verify the rest of an ellipsis-separated quote.
  return null;
}

/** Reuse the bounded bridge search without changing the caller's writer or citation verifier. */
export async function expandNoteCandidates(
  pool: Pool,
  noteSearch: NoteSearch,
  model: OwnerModel,
  owner: string,
  question: string,
  priorQuestion: string,
  ranking: NoteRanking,
  candidateIds: Set<string>,
  embed?: QuestionEmbedder,
  signal?: AbortSignal,
) {
  const hop2Ids: string[] = [];
  const searchTerms = [ranking.text];
  if (model.expandSearch) {
    const readCandidates = () =>
      noteSearch.readRows(pool, owner, [...candidateIds], ranking.vector);
    const bridgeCue =
      /\b(?:renamed|no longer the name|from now on|used to be|formerly|previously called|switched over|replaced|swapped|signed off|approved|picked|selected|went with|going w\/|rescheduled|moved to|pushed to|shifted to|postponed|reassigned|handed off|covering for|took over)\b/iu;
    for (
      let hop = 0;
      hop < 2 && candidateIds.size < MAX_SYNTHESIS_NOTES;
      hop++
    ) {
      signal?.throwIfAborted();
      const rows = await readCandidates();
      const currentInputs = rows.flatMap(
        (row, idx) => passageInput(row, searchTerms.join(" "), idx + 1) ?? [],
      );
      if (!currentInputs.length) break;
      // Only run a second bridge round if the newly found permitted text reveals a chain.
      if (
        hop &&
        !currentInputs.some(
          (input) =>
            hop2Ids.includes(rows[input.index - 1]!.id) &&
            (bridgeCue.test(input.text) ||
              bridgeCue.test(input.correction ?? "")),
        )
      )
        break;
      try {
        const expanded = await model.expandSearch(
          owner,
          {
            question,
            context: priorQuestion || undefined,
            hop1Notes: currentInputs,
          },
          {
            signal: signal
              ? AbortSignal.any([
                  signal,
                  AbortSignal.timeout(EXPAND_TIMEOUT_MS),
                ])
              : AbortSignal.timeout(EXPAND_TIMEOUT_MS),
          },
        );
        if (!expanded.result.needsMore || !expanded.result.queries.length)
          break;
        // A query can repeat private text from an input that changed while the planner ran.
        const used = currentInputs.map(({ index }) => rows[index - 1]!);
        const current = await noteSearch.readRows(
          pool,
          owner,
          used.map(({ id }) => id),
        );
        const reviewState = (row: NoteRow) =>
          JSON.stringify([
            row.id,
            row.note_version,
            row.correction_id,
            row.rejected,
            row.superseded,
          ]);
        if (
          used.length !== current.length ||
          used.some(
            (row, index) => reviewState(row) !== reviewState(current[index]!),
          )
        )
          break;
        signal?.throwIfAborted();
        searchTerms.push(...expanded.result.queries);
        const bridge = await noteSearch.rankingBatch(
          owner,
          expanded.result.queries,
          embed,
        );
        const freshIds = bridge.ids
          .filter((id) => !candidateIds.has(id))
          .slice(
            0,
            Math.min(HOP2_EXTRA_LIMIT, MAX_SYNTHESIS_NOTES - candidateIds.size),
          );
        if (!freshIds.length) break;
        hop2Ids.push(...freshIds);
        for (const id of freshIds) candidateIds.add(id);
      } catch {
        // Bridge expansion is best-effort; already-retrieved notes still answer.
        break;
      }
    }
  }

  return { hop2Ids, searchTerms };
}

/**
 * Execute passage-grounded recall with 2-hop expansion and atomic zero-trust citation verification.
 */
export async function answerFromNotes(
  pool: Pool,
  noteSearch: NoteSearch,
  model: OwnerModel,
  owner: string,
  question: string,
  priorQuestion: string,
  embed: QuestionEmbedder | undefined,
): Promise<RecallResponse | null> {
  if (!model.answerPassages) return null;

  // Step 1: Hop-1 multi-query hybrid ranking (exact IDs + numeric cores + BM25 + pgvector dense)
  const initialQueries = decomposeSearchQueries(question, priorQuestion);
  const primaryRanking = await noteSearch.ranking(owner, question, {
    context: priorQuestion || undefined,
    embed: embed
      ? async () =>
          (
            await embed([
              priorQuestion ? `${priorQuestion} ${question}` : question,
            ])
          ).vectors[0]
      : undefined,
  });

  const extraQueries = initialQueries.slice(1);
  const extraRanking = extraQueries.length
    ? await noteSearch.rankingBatch(owner, extraQueries, embed)
    : { ids: [], meaningUnavailable: false };

  // Interleave primary top-9 with sub-clause top-4 so multi-topic questions keep BOTH sides!
  const hop1Set = new Set<string>();
  const primaryTop = primaryRanking.ids.slice(0, 9);
  const extraTop = extraRanking.ids.slice(0, 4);
  for (const id of primaryTop) hop1Set.add(id);
  for (const id of extraTop) hop1Set.add(id);
  for (const id of primaryRanking.ids.slice(9)) {
    if (hop1Set.size >= HOP1_NOTE_LIMIT) break;
    hop1Set.add(id);
  }
  const hop1Ids = [...hop1Set].slice(0, HOP1_NOTE_LIMIT);

  const uncertainties: string[] = [];
  if (primaryRanking.meaningUnavailable || extraRanking.meaningUnavailable) {
    uncertainties.push(
      "Semantic matching was unavailable; results use keyword and identifier matching only.",
    );
  }

  if (!hop1Ids.length) {
    return {
      mode: model.mode,
      answer: "I could not find any matching notes for that question.",
      parts: [
        {
          text: "I could not find any matching notes for that question.",
          citations: [],
          supported: false,
          kind: "unknown",
        },
      ],
      evidence: [],
      directPassages: [],
      relationships: [],
      uncertainties,
      missingEvidence: true,
    };
  }

  // A note can be deleted, edited or reviewed while an expansion call is
  // outstanding. Retain only IDs and re-read eligibility before each model call.
  const candidateIds = new Set(hop1Ids);
  const readCandidates = () =>
    noteSearch.readRows(pool, owner, [...candidateIds], primaryRanking.vector);

  const { hop2Ids, searchTerms } = await expandNoteCandidates(
    pool,
    noteSearch,
    model,
    owner,
    question,
    priorQuestion,
    primaryRanking,
    candidateIds,
    embed,
  );

  // Sort candidate notes chronologically (oldest -> newest) for accurate temporal & supersession reasoning
  const orderedRows = (await readCandidates()).sort(
    (a, b) =>
      new Date(a.captured_at).getTime() - new Date(b.captured_at).getTime() ||
      a.id.localeCompare(b.id),
  );

  const noteByIndex = new Map<number, NoteRow>();
  const synthInputs: PassageNoteInput[] = [];
  for (const row of orderedRows) {
    const input = passageInput(
      row,
      searchTerms.join(" "),
      synthInputs.length + 1,
    );
    if (!input) continue;
    noteByIndex.set(input.index, row);
    synthInputs.push(input);
  }

  if (!synthInputs.length) {
    return {
      mode: model.mode,
      answer: "I could not find eligible supporting notes for that question.",
      parts: [
        {
          text: "I could not find eligible supporting notes for that question.",
          citations: [],
          supported: false,
          kind: "unknown",
        },
      ],
      evidence: [],
      directPassages: [],
      relationships: [],
      uncertainties,
      missingEvidence: true,
    };
  }

  // Step 3: Grounded LLM synthesis (outside DB transactions!)
  let synth;
  try {
    synth = (
      await model.answerPassages(
        owner,
        {
          question,
          context: priorQuestion || undefined,
          notes: synthInputs,
        },
        { signal: AbortSignal.timeout(SYNTHESIS_TIMEOUT_MS) },
      )
    ).result;
  } catch {
    console.error(JSON.stringify({ event: "memory_note_answer_failed" }));
    // Provider failure falls back cleanly to returning matched passages without fabricating an answer
    const fallbackPassages = await noteSearch.passages(
      pool,
      owner,
      {
        ...primaryRanking,
        ids: [
          ...new Set([...primaryRanking.ids, ...extraRanking.ids, ...hop2Ids]),
        ],
      },
      NOTE_LIMIT,
    );
    return {
      mode: model.mode,
      answer:
        "Answer synthesis was temporarily unavailable; matching note passages are listed under Sources.",
      parts: [
        {
          text: "Answer synthesis was temporarily unavailable; matching note passages are listed under Sources.",
          citations: [],
          supported: false,
          kind: "unknown",
        },
      ],
      evidence: [],
      directPassages: fallbackPassages,
      relationships: [],
      uncertainties: [
        ...uncertainties,
        "Model answer synthesis was temporarily unavailable.",
      ],
      missingEvidence: true,
    };
  }

  // Step 4: Atomic REPEATABLE READ READ ONLY zero-trust citation & freshness verification
  const citedCaptureIds = [
    ...new Set(
      synth.citations
        .map((c) => noteByIndex.get(c.noteIndex)?.id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const mergedRankIds = [
    ...new Set([
      ...citedCaptureIds,
      ...primaryRanking.ids,
      ...hop2Ids,
      ...extraRanking.ids,
    ]),
  ];

  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");

    // Even an uncited input can influence the answer, abstention or uncertainty text.
    const supplied = [...noteByIndex.values()];
    const verifiedRows = await noteSearch.readRows(
      client,
      owner,
      supplied.map((row) => row.id),
    );
    const verifiedById = new Map(verifiedRows.map((r) => [r.id, r]));
    const unchanged = supplied.every((row) => {
      const fresh = verifiedById.get(row.id);
      return (
        fresh &&
        fresh.note_version === row.note_version &&
        fresh.correction_id === row.correction_id &&
        JSON.stringify(fresh.rejected) === JSON.stringify(row.rejected) &&
        JSON.stringify(fresh.superseded) === JSON.stringify(row.superseded)
      );
    });
    let verifiedCount = 0;
    const verifiedEvidence: MemoryEvidence[] = [];
    const seenSpan = new Set<string>();
    const citedDirectById = new Map<string, DirectRecallPassage>();

    if (unchanged && synth.answerable) {
      for (const cit of synth.citations) {
        const origRow = noteByIndex.get(cit.noteIndex);
        if (!origRow) break;
        const fresh = verifiedById.get(origRow.id)!;
        // Anchor against the actual model input AND that same source's full
        // current text. A quote omitted from a long note cannot be its evidence.
        const input = synthInputs[cit.noteIndex - 1]!;
        const corrected =
          input.correction && anchorVerbatimQuote(input.correction, cit.quote);
        const sourceKind: "capture" | "correction" = corrected
          ? "correction"
          : "capture";
        if (!corrected && !anchorVerbatimQuote(input.text, cit.quote)) break;
        const sourceBody = corrected ? fresh.correction! : fresh.text;
        const anchored = anchorVerbatimQuote(sourceBody, cit.quote);
        if (!anchored) break;

        // Verify no owner-rejected memory covers this quoted span
        const where = {
          source: sourceKind,
          noteVersion: fresh.note_version,
          correctionId:
            sourceKind === "correction" ? fresh.correction_id : null,
        };
        const span = {
          text: anchored.quote,
          start: anchored.spanStart,
          end: anchored.spanEnd,
        };
        if (
          covers(span, where, fresh.rejected) ||
          holds(span, where, fresh.rejected)
        )
          break;
        const outdated = isOutdated(fresh, where, span);
        // Count valid duplicate citations, but display their evidence only once.
        verifiedCount++;
        const spanKey = `${fresh.id}:${sourceKind}:${anchored.spanStart}:${anchored.spanEnd}`;
        if (seenSpan.has(spanKey)) continue;
        seenSpan.add(spanKey);

        const sha = await sourceHash(sourceBody);
        const capturedAt = new Date(fresh.captured_at).toISOString();
        const ev: MemoryEvidence = {
          id: `note-ev:${fresh.id}:${fresh.note_version}:${where.correctionId ?? "capture"}:${anchored.spanStart}:${anchored.spanEnd}`,
          captureId: fresh.id,
          sourceKind,
          noteVersion: fresh.note_version,
          correctionId:
            sourceKind === "correction" ? fresh.correction_id : null,
          quote: anchored.quote,
          spanStart: anchored.spanStart,
          spanEnd: anchored.spanEnd,
          sourceSha256: sha,
          text: anchored.quote,
          kind: "fact",
          confidence: 0.95,
          // A verbatim match establishes text, not who originally said it.
          attribution: "uncertain",
          hasRationale: false,
          reviewVersion: 0,
          reviewOrigin: null,
          reviewState: "unreviewed",
          temporalState: outdated ? "superseded" : "current",
          model: model.model,
          processingVersion: model.version,
          extractedAt: new Date().toISOString(),
          capturedAt,
          entities: [],
          subject: "",
          predicate: "",
          value: "",
          score: 1,
          relevance: { semantic: 1, keyword: 1, entity: 0, recency: 0 },
        };
        verifiedEvidence.push(ev);

        if (!citedDirectById.has(fresh.id)) {
          citedDirectById.set(fresh.id, {
            captureId: fresh.id,
            noteVersion: fresh.note_version,
            capturedAt,
            quote: anchored.quote,
            spanStart: anchored.spanStart,
            spanEnd: anchored.spanEnd,
            ...(sourceKind === "correction" && fresh.correction_id
              ? { correctionId: fresh.correction_id }
              : {}),
            ...(outdated ? { markedOutdated: true } : {}),
            ...(fresh.source === "github" ? { github: true } : {}),
          });
        }
      }
    }

    // Build top directPassages from this exact same REPEATABLE READ snapshot
    const rankedDirect = await noteSearch.passages(
      client,
      owner,
      {
        ...primaryRanking,
        ids: mergedRankIds,
      },
      NOTE_LIMIT,
    );

    // Ensure cited notes come first with their exact verified spans, then remaining ranked notes
    const directPassages: DirectRecallPassage[] = [];
    const seenDirect = new Set<string>();
    for (const id of citedCaptureIds) {
      const p = citedDirectById.get(id);
      if (p && !seenDirect.has(id)) {
        seenDirect.add(id);
        directPassages.push(p);
      }
    }
    for (const p of rankedDirect) {
      if (!seenDirect.has(p.captureId) && directPassages.length < NOTE_LIMIT) {
        seenDirect.add(p.captureId);
        directPassages.push(p);
      }
    }

    await client.query("COMMIT");

    // A surviving citation cannot establish claims based on a different, failed citation.
    // Even on an explicit abstention the provider may include unsupported claims in its prose.
    if (
      !synth.answerable ||
      !unchanged ||
      !verifiedEvidence.length ||
      verifiedCount !== synth.citations.length
    ) {
      const abstentionText =
        "The available notes do not contain verifiable evidence to answer that question.";
      return {
        mode: model.mode,
        answer: abstentionText,
        parts: [
          {
            text: abstentionText,
            citations: [],
            supported: false,
            kind: "unknown",
          },
        ],
        evidence: [],
        directPassages,
        relationships: [],
        uncertainties,
        missingEvidence: true,
      };
    }

    // Grounded answer with direct synthesis + exact verbatim supporting quotes and clickable citations
    const quoteParts = verifiedEvidence.map((ev, index) => ({
      text: `${ev.temporalState === "superseded" ? "Source marked outdated by owner" : "Source"} (${ev.capturedAt.slice(0, 10)}): “${ev.quote}” [${index + 1}]`,
      citations: [index + 1],
      supported: true,
      kind: "evidence" as const,
    }));

    const summaryPart = {
      text: verifiedEvidence.every((ev) => ev.temporalState === "superseded")
        ? `You marked this information outdated. ${synth.answer}`
        : synth.answer,
      citations: verifiedEvidence.map((_, i) => i + 1),
      supported: true,
      kind: "evidence" as const,
    };

    const parts = [summaryPart, ...quoteParts];
    const fullAnswer = parts.map((p) => p.text).join("\n");

    return {
      mode: model.mode,
      answer: fullAnswer,
      parts,
      evidence: verifiedEvidence,
      directPassages,
      relationships: [],
      uncertainties: [...uncertainties, ...(synth.uncertainties ?? [])],
      missingEvidence: false,
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
