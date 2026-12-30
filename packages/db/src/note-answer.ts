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
 *    - Zero-fabrication gate: if answerable=true has 0 verified citations, force honest abstention.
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
import { covers } from "./note-sql";
import {
  NOTE_LIMIT,
  NoteSearch,
  readableNote,
  type NoteRow,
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
  const betweenMatch = /\bbetween\s+([^?,.;]{4,80}?)\s+and\s+([^?,.;]{4,80})/iu.exec(q);
  if (betweenMatch) {
    for (const raw of [betweenMatch[1], betweenMatch[2]]) {
      const cleaned = raw
        .replace(/^[\s,?!.]+|[\s,?!.]+$/gu, "")
        .replace(/^(?:the|my|our|a|an)\s+/iu, "")
        .trim();
      if (
        cleaned.length >= 6 &&
        !queries.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())
      ) {
        queries.push(cleaned);
      }
    }
  }

  // Split comparative / dual-topic / schedule-conflict questions
  const parts = q
    .split(
      /\s*(?:\?+|;|\b(?:vs\.?|versus|compared to|different from|fall on|conflict with|overlap with|clash with|collide with|interfere with|line up with|(?:on the )?same (?:day|date|time|week) as|before it|as well as|along with|and what|and when|and where|and who|and how)\b)\s*/iu,
    )
    .map((p) => p.replace(/^[\s,?!.]+|[\s,?!.]+$/gu, "").trim())
    .filter((p) => p.length >= 10 && p.toLowerCase() !== q.toLowerCase());

  for (const p of parts.slice(0, 3)) {
    if (
      !queries.some((existing) => existing.toLowerCase() === p.toLowerCase())
    ) {
      queries.push(p);
    }
  }
  return queries.slice(0, 5);
}

/** Strip sentences covered by an owner-rejected memory so rejected text is never shown to synthesis. */
function allowedNoteText(row: NoteRow): {
  text: string;
  correction: string | null;
  hasAny: boolean;
} {
  const { correctionId, all, allowed } = readableNote(row);
  const kept = all.filter((_, i) => allowed[i]).map((s) => s.text.trimEnd());
  const joined = kept.join(" ").trim();
  if (correctionId) {
    return {
      text: row.text.slice(0, MAX_NOTE_CHARS),
      correction: joined.slice(0, MAX_NOTE_CHARS),
      hasAny: joined.length > 0,
    };
  }
  return {
    text: joined.slice(0, MAX_NOTE_CHARS),
    correction: null,
    hasAny: joined.length > 0,
  };
}

/**
 * Anchor a model-returned quote verbatim inside `source` and return exact Unicode codepoint offsets
 * [spanStart, spanEnd] plus the exact verbatim slice from `source`.
 */
export function anchorVerbatimQuote(
  source: string,
  rawQuote: string,
  allowSplit = true,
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
      const normEndIdx = normIdx + Array.from(normQuery).length - 1;
      const spanStart = normToOrig[normIdx]!;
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

  // 3. Single-level fallback for ellipsis-trimmed or multi-line quotes
  if (allowSplit) {
    const base = candidates[candidates.length - 1]!;
    const clauses = base
      .split(/\s*\.\.\.\s*|\s*…\s*|\n+/u)
      .map((c) => c.trim())
      .filter((c) => c.length >= 12 && c.length < base.length)
      .sort((a, b) => b.length - a.length);
    for (const clause of clauses) {
      const sub = anchorVerbatimQuote(source, clause, false);
      if (sub) return sub;
    }
  }

  return null;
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

  const hop1Rows = await noteSearch.readRows(
    pool,
    owner,
    hop1Ids,
    primaryRanking.vector,
  );
  const candidateMap = new Map<string, NoteRow>();
  for (const row of hop1Rows) candidateMap.set(row.id, row);

  // Step 2: Iterative Hop-2 (and bounded Hop-3 when Hop-2 uncovers a rename/swap/link) bridge retrieval
  const hop2Ids: string[] = [];
  const toPassageInputs = (rows: NoteRow[]): PassageNoteInput[] =>
    rows.flatMap((row, idx) => {
      const clean = allowedNoteText(row);
      if (!clean.hasAny) return [];
      const iso = new Date(row.captured_at).toISOString();
      return [
        {
          index: idx + 1,
          capturedAt: iso,
          dayOfWeek: dayOfWeekUtc(iso),
          noteVersion: row.note_version,
          text: clean.text,
          correction: clean.correction,
        },
      ];
    });

  if (model.expandSearch && hop1Rows.length > 0) {
    const bridgeCue =
      /\b(?:renamed|no longer the name|from now on|used to be|formerly|previously called|switched over|replaced|swapped|signed off|approved|picked|selected|went with|going w\/|rescheduled|moved to|pushed to|shifted to|postponed|reassigned|handed off|covering for|took over)\b/iu;
    let currentInputs = toPassageInputs(hop1Rows.slice(0, 12));
    for (let hop = 0; hop < 2 && currentInputs.length > 0; hop++) {
      try {
        const expanded = await model.expandSearch(
          owner,
          {
            question,
            context: priorQuestion || undefined,
            hop1Notes: currentInputs,
          },
          { signal: AbortSignal.timeout(EXPAND_TIMEOUT_MS) },
        );
        if (!expanded.result.needsMore || !expanded.result.queries.length)
          break;
        const bridge = await noteSearch.rankingBatch(
          owner,
          expanded.result.queries,
          embed,
        );
        const freshIds = bridge.ids
          .filter((id) => !candidateMap.has(id))
          .slice(0, HOP2_EXTRA_LIMIT);
        if (!freshIds.length) break;
        hop2Ids.push(...freshIds);
        const freshRows = await noteSearch.readRows(
          pool,
          owner,
          freshIds,
          primaryRanking.vector,
        );
        for (const row of freshRows) candidateMap.set(row.id, row);
        // Only run a second bridge round if the newly found notes reveal a rename/swap/selection chain
        const hasChainCue = freshRows.some((r) => bridgeCue.test(r.text));
        if (!hasChainCue) break;
        currentInputs = toPassageInputs(
          [...candidateMap.values()].slice(0, MAX_SYNTHESIS_NOTES),
        );
      } catch {
        // Bridge expansion is best-effort; already-retrieved notes still answer.
        break;
      }
    }
  }

  // Sort candidate notes chronologically (oldest -> newest) for accurate temporal & supersession reasoning
  const orderedRows = [...candidateMap.values()]
    .slice(0, MAX_SYNTHESIS_NOTES)
    .sort(
      (a, b) =>
        new Date(a.captured_at).getTime() - new Date(b.captured_at).getTime() ||
        a.id.localeCompare(b.id),
    );

  const noteByIndex = new Map<number, NoteRow>();
  const synthInputs: PassageNoteInput[] = [];
  for (const row of orderedRows) {
    const clean = allowedNoteText(row);
    if (!clean.hasAny) continue;
    const index = synthInputs.length + 1;
    const iso = new Date(row.captured_at).toISOString();
    noteByIndex.set(index, row);
    synthInputs.push({
      index,
      capturedAt: iso,
      dayOfWeek: dayOfWeekUtc(iso),
      noteVersion: row.note_version,
      text: clean.text,
      correction: clean.correction,
    });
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
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "memory_note_answer_failed",
        code: err instanceof Error ? err.message.slice(0, 64) : "unknown",
      }),
    );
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

    const verifiedRows = citedCaptureIds.length
      ? await noteSearch.readRows(
          client,
          owner,
          citedCaptureIds,
          primaryRanking.vector,
        )
      : [];
    const verifiedById = new Map(verifiedRows.map((r) => [r.id, r]));

    const verifiedEvidence: MemoryEvidence[] = [];
    const seenSpan = new Set<string>();
    const citedDirectById = new Map<string, DirectRecallPassage>();

    if (synth.answerable) {
      for (const cit of synth.citations) {
        const origRow = noteByIndex.get(cit.noteIndex);
        if (!origRow) continue;
        const fresh = verifiedById.get(origRow.id);
        // Must still exist, belong to owner, and match the exact revision read during synthesis
        if (
          !fresh ||
          fresh.note_version !== origRow.note_version ||
          (fresh.correction_id ?? null) !== (origRow.correction_id ?? null)
        ) {
          continue;
        }

        const preferCorrection = Boolean(
          fresh.correction_id && fresh.correction,
        );
        let sourceKind: "capture" | "correction" = preferCorrection
          ? "correction"
          : "capture";
        let sourceBody = preferCorrection ? fresh.correction! : fresh.text;
        let anchored = anchorVerbatimQuote(sourceBody, cit.quote);

        // If correction exists but quote came from the capture body, check capture body too
        if (!anchored && preferCorrection) {
          sourceKind = "capture";
          sourceBody = fresh.text;
          anchored = anchorVerbatimQuote(sourceBody, cit.quote);
        }
        if (!anchored) continue;

        // Verify no owner-rejected memory covers this quoted span
        const where = {
          source: sourceKind,
          noteVersion: fresh.note_version,
          correctionId:
            sourceKind === "correction" ? fresh.correction_id : null,
        };
        if (
          covers(
            {
              text: anchored.quote,
              start: anchored.spanStart,
              end: anchored.spanEnd,
            },
            where,
            fresh.rejected,
          )
        ) {
          continue;
        }

        const spanKey = `${fresh.id}:${sourceKind}:${anchored.spanStart}:${anchored.spanEnd}`;
        if (seenSpan.has(spanKey)) continue;
        seenSpan.add(spanKey);

        const sha = await sourceHash(sourceBody);
        const capturedAt = new Date(fresh.captured_at).toISOString();
        const ev: MemoryEvidence = {
          id: `note-ev:${fresh.id}:${fresh.note_version}:${anchored.spanStart}:${anchored.spanEnd}`,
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
          attribution: "owner",
          hasRationale: false,
          reviewVersion: 0,
          reviewOrigin: null,
          reviewState: "unreviewed",
          temporalState: "current",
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

    const allUncertainties = [...uncertainties, ...(synth.uncertainties ?? [])];

    // ZERO-FABRICATION GATE:
    // If the model abstained OR failed to produce at least one verbatim verified citation, abstain!
    if (!synth.answerable || verifiedEvidence.length === 0) {
      const abstentionText =
        !synth.answerable && (synth.abstentionReason || synth.answer)
          ? synth.answer || synth.abstentionReason!
          : "The available notes do not contain verifiable evidence to answer that question.";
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
        uncertainties: allUncertainties,
        missingEvidence: true,
      };
    }

    // Grounded answer with direct synthesis + exact verbatim supporting quotes and clickable citations
    const quoteParts = verifiedEvidence.map((ev, index) => ({
      text: `Source (${ev.capturedAt.slice(0, 10)}): “${ev.quote}” [${index + 1}]`,
      citations: [index + 1],
      supported: true,
      kind: "evidence" as const,
    }));

    const summaryPart = {
      text: synth.answer,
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
      uncertainties: allUncertainties,
      missingEvidence: false,
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
