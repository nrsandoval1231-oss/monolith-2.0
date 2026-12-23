# Sprint 003G independent holdout

The independent evaluator sealed attempt 01 before production changes. Its
manifest commits the corpus, questions, answer key, required evidence and
scoring rules. The evaluator maintains the files outside the implementation
checkout and runs sealed evaluation against frozen revisions.

| Attempt | SHA-256 of MANIFEST.sha256 | Notes | Questions |
| --- | --- | ---: | ---: |
| 01 | `7703add0d5582f184159ccc0640c1513f82e974c606b261febc05a4c000431ee` | 500 | 225 |
| 02 | `dbe292b3328a7c3932803458f8f214ce3adc5d6e74d76dde4f543fbfcd6b8e8a` | 500 | 225 |
| 03 | `21a9a4bb4059d054af47210d64a08a88a8a180f947c9bcaaac9e3c6d393038c3` | 500 | 225 |

Each attempt has five domains with 45 questions each, 190 standard questions,
25 unanswerable, five clarification and five partial questions. Separate independent evaluators authored and sealed attempts 02 and 03.
Question-level answers and required sources remain with the evaluator.
