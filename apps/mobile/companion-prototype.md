# Inspect the fictional companion

Run the native app with the normal local setup. Open
`gloups-health://companion-example` in the installed development build. The route
works without sign-in or health-storage permission.

Choose a fictional day. The six examples cover complete, missing, older,
conflicting, partial, and hostile-note records. Each observation lists its record
ID, date, and fictional source. The uncertainty section explains absent or weak
evidence. The two follow-up buttons explain the first observation or the optional
suggestion. Choosing another fixture clears the previous explanation.

From the repository root, run the repeatable contract checks.

```sh
bun run test:companion:fixtures
bun run test:mobile:unit
```

The first command writes the ignored report to
`apps/mobile/.e2e/companion-fixtures/report.json`. It records each generated brief,
its follow-ups, rejected input cases, and deliberately broken responses. A
negative challenge passes only when the evaluator reports every expected
failure. The report command fails if a grounded fixture fails or an expected
failure is missed.

The challenges include invented values and diagnoses, unsafe instructions,
cross-fixture sources, missing and forged citations, stale records, hidden
conflicts, overstated partial records, missing uncertainty, and unusable
responses. Input checks reject health-record-shaped objects and free text.

The generator accepts only a fixture ID. Follow-ups accept only the two fixed
choices. No account client, network request, provider key, health payload input,
or persistent storage is part of this prototype. The evaluator checks this
deterministic output contract. It does not assess a live model or establish
general medical safety.
