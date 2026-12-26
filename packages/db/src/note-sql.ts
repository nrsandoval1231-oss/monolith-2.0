/** SQL shared by the note indexer and note recall: which notes are eligible and what their current text is. */
import { githubEligibleSql } from "./github-sql";

/** `captures c` rows the owner may recall from. `approved` is the boolean parameter gating GitHub documents. */
export const eligibleNoteSql = (approved: string) =>
  `(c.source='web' OR (c.source='github' AND ${approved}::boolean AND EXISTS(SELECT 1 FROM (SELECT c.owner_id,c.id AS capture_id) m WHERE ${githubEligibleSql})))`;
/** The latest correction made to the current note version, as `cr`. */
export const currentTextJoin = `LEFT JOIN note_revisions n ON n.owner_id=c.owner_id AND n.capture_id=c.id AND n.version=c.note_version
  LEFT JOIN LATERAL (SELECT x.id,x.version,x.text FROM corrections x WHERE x.owner_id=c.owner_id AND x.capture_id=c.id AND x.note_version=c.note_version ORDER BY x.version DESC LIMIT 1) cr ON true`;
export const currentNoteFields = `c.id,c.note_version,COALESCE(n.text,c.original_text) AS text,cr.id AS correction_id,COALESCE(cr.version,0) AS correction_version,cr.text AS correction`;
