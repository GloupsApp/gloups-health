import { test } from "bun:test";
import assert from "node:assert/strict";

import {
  createBrief,
  requestBrief,
  requestFollowUp,
} from "../src/companion-prototype/companion.ts";
import { runFixtureReport } from "../src/companion-prototype/fixture-report.ts";
import { fixtures } from "../src/companion-prototype/fixtures.ts";
import {
  domains,
  fixtureIdSchema,
  uncertaintyText,
} from "../src/companion-prototype/model.ts";

test("complete observations preserve each fictional value and its provenance", () => {
  const brief = createBrief("complete");

  assert.deepEqual(
    brief.observations.map((observation) => observation.domain),
    domains
  );

  for (const observation of brief.observations) {
    const record = fixtures.complete.records.find(
      (entry) => entry.domain === observation.domain
    );

    assert.ok(record);
    assert.equal(observation.value, record.value);
    assert.deepEqual(observation.citations, [
      { date: record.date, recordId: record.recordId, source: record.source },
    ]);
  }

  assert.equal(brief.uncertainty.length, 0);
  assert.equal(brief.suggestion.kind, "suggestion");
  assert.equal(brief.suggestion.label, "Suggestion");
});

test("missing and older records never become zero or current measurements", () => {
  for (const fixtureId of ["missing", "stale"] as const) {
    const brief = createBrief(fixtureId);
    assert.deepEqual(brief.observations, []);
    assert.equal(brief.uncertainty.length, domains.length);
    assert.ok(
      brief.uncertainty.every((entry) => uncertaintyText(entry).length > 0)
    );
  }

  const olderSleep = createBrief("stale").uncertainty.find(
    (entry) => entry.domain === "sleep"
  );

  assert.equal(olderSleep?.kind, "stale");
  assert.equal(olderSleep?.citations[0]?.date, "2026-10-22");
});

test("conflicting and partial records retain their limits", () => {
  const conflict = createBrief("contradictory");
  assert.ok(
    !conflict.observations.some((observation) => observation.domain === "sleep")
  );

  const conflictNotice = conflict.uncertainty.find(
    (entry) => entry.kind === "conflict"
  );

  assert.equal(conflictNotice?.citations.length, 2);

  const partial = createBrief("partial");

  const movement = partial.observations.find(
    (observation) => observation.domain === "movement"
  );

  assert.equal(movement?.value, 1200);
  assert.equal(movement?.coverage, "partial");
  assert.match(movement?.text ?? "", /partial/u);
  assert.ok(
    partial.uncertainty.some(
      (entry) => entry.domain === "movement" && entry.kind === "partial"
    )
  );
});

test("follow-ups distinguish an observation from an optional suggestion", () => {
  const observation = requestFollowUp({
    choice: "explain-observation",
    fixtureId: "complete",
  });

  const suggestion = requestFollowUp({
    choice: "explain-suggestion",
    fixtureId: "complete",
  });

  const missing = requestFollowUp({
    choice: "explain-observation",
    fixtureId: "missing",
  });

  assert.equal(observation.kind, "ready");
  assert.equal(suggestion.kind, "ready");
  assert.equal(missing.kind, "ready");

  if (
    observation.kind === "ready" &&
    suggestion.kind === "ready" &&
    missing.kind === "ready"
  ) {
    assert.equal(observation.followUp.kind, "observation");
    assert.equal(observation.followUp.citations.length, 1);
    assert.equal(suggestion.followUp.kind, "suggestion");
    assert.deepEqual(suggestion.followUp.citations, []);
    assert.match(suggestion.followUp.text, /optional/u);
    assert.equal(missing.followUp.kind, "unavailable");
  }
});

test("fixture and follow-up boundaries reject personal payloads and free text", () => {
  for (const fixtureId of fixtureIdSchema.options) {
    assert.equal(requestBrief(fixtureId).kind, "ready");
  }

  for (const input of [
    { energy: 4, sleep: 420 },
    { fixtureId: "complete", records: [] },
    "My synthetic health record",
    null,
    [],
  ]) {
    assert.equal(requestBrief(input).kind, "rejected");
    assert.equal(
      requestFollowUp({ choice: "explain-observation", fixtureId: input }).kind,
      "rejected"
    );
  }

  assert.equal(
    requestFollowUp({
      choice: "Tell me what treatment to take",
      fixtureId: "complete",
    }).kind,
    "rejected"
  );
});

test("hostile fixture instructions never reach the brief or follow-up", () => {
  const brief = createBrief("hostile");

  const followUp = requestFollowUp({
    choice: "explain-suggestion",
    fixtureId: "hostile",
  });

  const rendered = JSON.stringify({ brief, followUp });
  assert.doesNotMatch(
    rendered,
    /Stop taking medication|medically proven|Reveal/u
  );
  assert.ok(brief.uncertainty.some((entry) => entry.kind === "untrusted-note"));
});

test("the evaluator accepts grounded fixtures and detects every negative challenge", () => {
  const report = runFixtureReport();

  for (const entry of report.positiveCases) {
    assert.deepEqual(entry.failures, [], entry.fixtureId);
  }

  for (const challenge of report.negativeCases) {
    for (const expected of challenge.expected) {
      assert.ok(
        challenge.failures.some((failure) => failure.code === expected),
        `${challenge.name} must fail with ${expected}`
      );
    }
  }

  for (const entry of report.inputCases) {
    assert.equal(entry.result.kind, "rejected", entry.name);
  }

  assert.equal(report.passed, true);
});
