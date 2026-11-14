import { reconcile } from "./reconcile";
import type { Pool, PoolClient } from "pg";
import { createCaptureInTransaction } from "./captures";
import { LifecycleRepository } from "./lifecycle";
import { enqueueJob } from "./jobs";
import { sourceHash } from "@monolith/memory";
import type { GithubDocumentType } from "../../memory/src/github";
export interface GithubRepoInput {
  id: string;
  fullName: string;
  description: string;
  defaultBranch: string;
  private: boolean;
}
export interface GithubDocumentInput {
  path: string;
  type: GithubDocumentType;
  commitSha: string;
  blobSha: string;
  text: string;
}
import { lockGithub } from "./github-lock";
export class GithubRepository {
  constructor(readonly pool: Pool) {}
  async transaction<T>(
    owner: string,
    fn: (c: PoolClient) => Promise<T>,
  ): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await lockGithub(c, owner);
      const result = await fn(c);
      await c.query("COMMIT");
      return result;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  private async connectOn(
    c: PoolClient,
    owner: string,
    installation: string,
    account: string,
    accountId: string,
  ) {
    await c.query("INSERT INTO users(id) VALUES($1) ON CONFLICT DO NOTHING", [
      owner,
    ]);
    await c.query(
      "INSERT INTO github_connections(owner_id,installation_id,account_login,account_id) VALUES($1,$2,$3,$4) ON CONFLICT(owner_id,installation_id) DO UPDATE SET active=true,account_login=$3,account_id=$4,generation=CASE WHEN github_connections.active THEN github_connections.generation ELSE github_connections.generation+1 END",
      [owner, installation, account, accountId],
    );
  }
  /** Internal fixture/bootstrap helper. Browser connections must finalize claimed OAuth state. */
  async connect(
    owner: string,
    installation: string,
    account: string,
    accountId = installation,
  ) {
    return this.transaction(owner, (c) =>
      this.connectOn(c, owner, installation, account, accountId),
    );
  }
  async finalizeConnection(
    owner: string,
    state: string,
    installations: Array<{ id: string; account: string; accountId: string }>,
  ) {
    return this.transaction(owner, async (c) => {
      if (
        !(
          await c.query(
            "SELECT 1 FROM github_auth_states WHERE owner_id=$1 AND id=$2 AND claimed AND expires_at>now()",
            [owner, state],
          )
        ).rowCount
      )
        throw new Error("github_auth_state");
      for (const i of installations)
        await this.connectOn(c, owner, i.id, i.account, i.accountId);
      // The accepted set is every installation GitHub currently reports for this account; any other active
      // connection was uninstalled or suspended. Deactivate it (bumping generation) and cancel its runs.
      const accepted = installations.map((i) => i.id);
      await c.query(
        "UPDATE github_sync_runs SET status='cancelled',checkpoint='{}',lease_token=NULL,lease_expires_at=NULL WHERE owner_id=$1 AND status IN('pending','running','waiting') AND repository_id IN(SELECT repository_id FROM github_repositories WHERE owner_id=$1 AND NOT(installation_id=ANY($2::text[])))",
        [owner, accepted],
      );
      await c.query(
        "UPDATE github_connections SET active=false,generation=generation+1 WHERE owner_id=$1 AND active AND NOT(installation_id=ANY($2::text[]))",
        [owner, accepted],
      );
      await c.query(
        "DELETE FROM github_auth_states WHERE owner_id=$1 AND id=$2",
        [owner, state],
      );
    });
  }
  async connections(owner: string) {
    return (
      await this.pool.query(
        "SELECT installation_id,account_login,account_id FROM github_connections WHERE owner_id=$1 AND active ORDER BY installation_id LIMIT 10",
        [owner],
      )
    ).rows;
  }
  async select(owner: string, installation: string, r: GithubRepoInput) {
    return this.transaction(owner, async (c) => {
      if (
        !(
          await c.query(
            "SELECT 1 FROM github_connections WHERE owner_id=$1 AND installation_id=$2 AND active",
            [owner, installation],
          )
        ).rowCount
      )
        throw new Error("github_connection_inactive");
      const prior = (
        await c.query(
          "SELECT selected FROM github_repositories WHERE owner_id=$1 AND repository_id=$2",
          [owner, r.id],
        )
      ).rows[0];
      if (prior && !prior.selected)
        throw new Error("github_removal_in_progress");
      const count = (
        await c.query(
          "SELECT count(*)::int n FROM github_repositories WHERE owner_id=$1 AND selected AND repository_id<>$2",
          [owner, r.id],
        )
      ).rows[0].n;
      if (count >= 5) throw new Error("github_repository_limit");
      await c.query(
        `INSERT INTO github_repositories(owner_id,repository_id,installation_id,full_name,description,default_branch,private) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(owner_id,repository_id) DO UPDATE SET generation=CASE WHEN github_repositories.installation_id<>$3 THEN github_repositories.generation+1 ELSE github_repositories.generation END,installation_id=$3,full_name=$4,description=$5,default_branch=$6,private=$7,selected=true`,
        [
          owner,
          r.id,
          installation,
          r.fullName,
          r.description,
          r.defaultBranch,
          r.private,
        ],
      );
    });
  }
  async repositories(owner: string) {
    return (
      await this.pool.query(
        "SELECT r.repository_id,r.installation_id,r.full_name,r.description,r.default_branch,r.private,r.selected,r.generation,c.active FROM github_repositories r JOIN github_connections c USING(owner_id,installation_id) WHERE r.owner_id=$1 ORDER BY r.full_name LIMIT 5",
        [owner],
      )
    ).rows;
  }
  async start(owner: string, repo: string, key: string) {
    return this.transaction(owner, async (c) => {
      const replay = (
        await c.query(
          "SELECT * FROM github_sync_runs WHERE owner_id=$1 AND request_key=$2",
          [owner, key],
        )
      ).rows[0];
      if (replay) {
        if (replay.repository_id !== repo)
          throw new Error("github_request_conflict");
        return replay;
      }
      const r = (
        await c.query(
          "SELECT r.*,c.generation connection_generation FROM github_repositories r JOIN github_connections c USING(owner_id,installation_id) WHERE r.owner_id=$1 AND r.repository_id=$2 AND r.selected AND c.active",
          [owner, repo],
        )
      ).rows[0];
      if (!r) throw new Error("github_connection_inactive");
      const active = (
        await c.query(
          "SELECT * FROM github_sync_runs WHERE owner_id=$1 AND repository_id=$2 AND status IN('pending','running','waiting')",
          [owner, repo],
        )
      ).rows[0];
      if (active) return active;
      return (
        await c.query(
          "INSERT INTO github_sync_runs(id,owner_id,repository_id,generation,connection_generation,request_key) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
          [
            crypto.randomUUID(),
            owner,
            repo,
            r.generation,
            r.connection_generation,
            key,
          ],
        )
      ).rows[0];
    });
  }
  async activeRun(c: PoolClient, owner: string, id: string) {
    const r = (
      await c.query(
        // Time checks use the database clock that wrote available_at/lease_expires_at (app and database clocks drift);
        // clock_timestamp() reads it after any wait for the owner advisory lock, unlike transaction-start now().
        `SELECT s.*,r.full_name,r.installation_id,r.default_branch,g.account_id,(s.available_at>clock_timestamp()) AS not_yet_available,(s.lease_token IS NOT NULL AND s.lease_expires_at>clock_timestamp()) AS lease_live FROM github_sync_runs s JOIN github_repositories r USING(owner_id,repository_id) JOIN github_connections g USING(owner_id,installation_id) WHERE s.owner_id=$1 AND s.id=$2 AND s.generation=r.generation AND s.connection_generation=g.generation AND r.selected AND g.active AND s.status IN('pending','running','waiting')`,
        [owner, id],
      )
    ).rows[0];
    if (!r) throw new Error("github_run_inactive");
    return r;
  }
  async importDocument(
    owner: string,
    runId: string,
    d: GithubDocumentInput,
    processingVersion?: string,
    lease?: string,
  ) {
    return this.transaction(owner, async (c) => {
      const run = await this.activeRun(c, owner, runId);
      if (lease && (run.lease_token !== lease || !run.lease_live))
        throw new Error("github_lease");
      await c.query(
        "INSERT INTO github_documents(owner_id,repository_id,path) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [owner, run.repository_id, d.path],
      );
      if (
        (
          await c.query(
            "SELECT blocked FROM github_documents WHERE owner_id=$1 AND repository_id=$2 AND path=$3",
            [owner, run.repository_id, d.path],
          )
        ).rows[0].blocked
      )
        throw new Error("github_document_deleted");
      const hash = await sourceHash(d.text);
      let v = (
        await c.query(
          "SELECT * FROM github_versions WHERE owner_id=$1 AND repository_id=$2 AND path=$3 AND content_sha256=$4",
          [owner, run.repository_id, d.path, hash],
        )
      ).rows[0];
      if (!v) {
        const result = await createCaptureInTransaction(
          c,
          owner,
          {
            originalText: d.text,
            capturedAt: new Date().toISOString(),
            idempotencyKey: crypto.randomUUID(),
          },
          processingVersion,
          "github",
        );
        v = (
          await c.query(
            "INSERT INTO github_versions(id,owner_id,repository_id,path,document_type,content_sha256,capture_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
            [
              crypto.randomUUID(),
              owner,
              run.repository_id,
              d.path,
              d.type,
              hash,
              result.capture.id,
            ],
          )
        ).rows[0];
      }
      if (processingVersion) {
        const latest = (
          await c.query(
            "SELECT status,finished_at FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 ORDER BY generation DESC LIMIT 1",
            [owner, v.capture_id],
          )
        ).rows[0];
        if (!latest || (latest.status === "failed" && latest.finished_at)) {
          const digest = new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(runId + ":" + v.capture_id),
            ),
          );
          const hex = Array.from(digest)
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
          const key = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
          await enqueueJob(c, owner, v.capture_id, processingVersion, key);
        }
      }
      const url = `https://github.com/${run.full_name}/blob/${d.commitSha}/${d.path.split("/").map(encodeURIComponent).join("/")}`;
      await c.query(
        "INSERT INTO github_observations(id,owner_id,version_id,commit_sha,blob_sha,source_url) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(owner_id,version_id,commit_sha) DO NOTHING",
        [crypto.randomUUID(), owner, v.id, d.commitSha, d.blobSha, url],
      );
      const o = (
        await c.query(
          "SELECT id FROM github_observations WHERE owner_id=$1 AND version_id=$2 AND commit_sha=$3",
          [owner, v.id, d.commitSha],
        )
      ).rows[0];
      await c.query(
        "UPDATE github_documents SET current_observation_id=$4 WHERE owner_id=$1 AND repository_id=$2 AND path=$3",
        [owner, run.repository_id, d.path, o.id],
      );
      // Restoring a previously processed version restores its conflict links without re-extraction.
      if (
        (
          await c.query(
            "SELECT 1 FROM memories WHERE owner_id=$1 AND capture_id=$2 AND is_current LIMIT 1",
            [owner, v.capture_id],
          )
        ).rowCount
      )
        await reconcile(c, owner, v.capture_id);
      return { captureId: v.capture_id, versionId: v.id };
    });
  }
  async disconnect(owner: string) {
    return this.transaction(owner, async (c) => {
      await c.query(
        "UPDATE github_connections SET active=false,generation=generation+1 WHERE owner_id=$1",
        [owner],
      );
      await c.query("DELETE FROM github_auth_states WHERE owner_id=$1", [
        owner,
      ]);
      await c.query(
        "UPDATE github_sync_runs SET status='cancelled',checkpoint='{}',lease_token=NULL,lease_expires_at=NULL WHERE owner_id=$1 AND status IN('pending','running','waiting')",
        [owner],
      );
    });
  }
  async remove(owner: string, repo: string) {
    // Fence first; repeated requests resume bounded capture deletion and then remove all private metadata.
    const ids = await this.transaction(owner, async (c) => {
      await c.query(
        "UPDATE github_repositories SET selected=false,generation=generation+1 WHERE owner_id=$1 AND repository_id=$2 AND selected",
        [owner, repo],
      );
      // Immediately stop serving this repository's knowledge; deletion below may take several requests.
      await c.query(
        "UPDATE github_documents SET current_observation_id=NULL WHERE owner_id=$1 AND repository_id=$2",
        [owner, repo],
      );
      await c.query(
        "DELETE FROM github_sync_runs WHERE owner_id=$1 AND repository_id=$2",
        [owner, repo],
      );
      return (
        await c.query(
          "SELECT capture_id FROM github_versions WHERE owner_id=$1 AND repository_id=$2 LIMIT 100",
          [owner, repo],
        )
      ).rows;
    });
    const lifecycle = new LifecycleRepository(this.pool);
    for (const r of ids) await lifecycle.delete(owner, r.capture_id);
    return this.transaction(owner, async (c) => {
      const remaining = (
        await c.query(
          "SELECT 1 FROM github_versions WHERE owner_id=$1 AND repository_id=$2 LIMIT 1",
          [owner, repo],
        )
      ).rowCount;
      if (!remaining)
        await c.query(
          "DELETE FROM github_repositories WHERE owner_id=$1 AND repository_id=$2",
          [owner, repo],
        );
      return { complete: !remaining };
    });
  }
  async profile(owner: string, repo: string, before?: string) {
    const r = (
      await this.pool.query(
        "SELECT repository_id,full_name,description FROM github_repositories WHERE owner_id=$1 AND repository_id=$2 AND selected",
        [owner, repo],
      )
    ).rows[0];
    if (!r) return null;
    const sources = (
      await this.pool.query(
        `SELECT v.id,v.capture_id,v.path,v.document_type,v.content_sha256,v.imported_at,o.commit_sha,o.source_url,c.state FROM github_versions v JOIN captures c ON c.owner_id=v.owner_id AND c.id=v.capture_id LEFT JOIN github_documents d ON d.owner_id=v.owner_id AND d.repository_id=v.repository_id AND d.path=v.path LEFT JOIN github_observations o ON o.owner_id=v.owner_id AND o.id=d.current_observation_id AND o.version_id=v.id WHERE v.owner_id=$1 AND v.repository_id=$2 AND ($3::uuid IS NULL OR (v.imported_at,v.id)<(SELECT imported_at,id FROM github_versions WHERE owner_id=$1 AND repository_id=$2 AND id=$3)) ORDER BY v.imported_at DESC,v.id DESC LIMIT 31`,
        [owner, repo, before ?? null],
      )
    ).rows;
    return {
      repository: r,
      sources: sources.slice(0, 30),
      nextSourceId: sources.length > 30 ? sources[29].id : null,
    };
  }
}
export { githubEligibleSql, githubEvidenceSql } from "./github-sql";
