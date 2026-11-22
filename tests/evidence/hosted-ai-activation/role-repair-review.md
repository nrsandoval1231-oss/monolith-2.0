# Independent hosted role-repair review

Reviewed 2026-11-17. Verdict: no material blocker in this bounded repair, conditional on final integrated tests/typecheck/build before deployment. Deployed staging remains the earlier candidate until separately updated.

Exact reviewed Git blobs:

- packages/db/src/recall.ts: e1cccd01868985fe67cf1e0de0affded94788b4b
- tests/recall-temporal.test.ts: ee6c2e36e69be6e868175e222da3bcc5aaeaa14f

The critic independently inspected the diff and surrounding selection/provenance code and ran `npx vitest run tests/recall-temporal.test.ts --reporter=dot`: 9 tests passed, 2026-11-17 17:38 local. The test uses the real RecallRepository with source-valid rows and mocked storage, without provider calls.

The reproduced defect is a false abstention for an explicit person-subject role quote when the same candidate set lacks a separately classified project memory. The new alternative requires the entire normalized local clause to match the stored subject, a supported role alias, and the requested entity. It preserves words rather than removing stopwords, so the tested negation and modal language do not disappear. The existing entity match, role word match and source validity checks remain. No owner filtering, source hashing/spans, provenance validator or citation construction changed.

Regression coverage includes the actual Larch Grove quotation, relationship/person/fact extraction kinds, case variation and a supported manage/lead alias; unknown subject, another project's role, explicit negation and modality abstain. The critic observed the new nine-test suite pass but did not rerun the pre-repair reproduction or the full database suite at this point.

The alternative remains deliberately narrow. It does not establish universal grammar, coreference, narrative-context contradiction handling, or general semantic equivalence. That limitation does not block correcting the observed explicit source clause. Final deployment must preserve the shared cumulative budget guard and same isolated staging scope, and the actual failed browser question must be retried against the repaired deployed SHA before claiming resolution in hosted acceptance.
