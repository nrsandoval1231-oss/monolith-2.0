# Worker

Reserved canonical boundary for asynchronous interpretation, linking and indexing.
No runtime or queue consumer in this slice. Text captures remain `stored`; no job
is scheduled and no interpretation is claimed. A future adapter implements
`packages/memory/src/index.ts`, validates provenance and retries idempotently.
