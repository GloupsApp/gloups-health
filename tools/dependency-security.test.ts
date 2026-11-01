import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

interface MergeFixture {
  added?: boolean;
  enabled?: boolean;
  nested?: MergeFixture;
  plugins?: string[];
  replaced?: MergeFixture;
  retained?: boolean;
  securityOverride?: boolean;
}

interface MergeOptions {
  arrayMerge?: (target: string[], source: string[]) => string[];
  customMerge?: (
    key: string
  ) =>
    | ((target: MergeFixture, source: MergeFixture) => MergeFixture)
    | undefined;
}

interface DeepMerge {
  (
    target: MergeFixture,
    source: MergeFixture,
    options?: MergeOptions
  ): MergeFixture;
  all: (values: MergeFixture[]) => MergeFixture;
}

const rootRequire = createRequire(new URL("../package.json", import.meta.url));

const mobileRequire = createRequire(
  new URL("../apps/mobile/package.json", import.meta.url)
);

const consumers = [
  ["Ultracite", rootRequire.resolve("ultracite/oxfmt")],
  ["Storybook", mobileRequire.resolve("@storybook/react-native")],
] as const;

for (const [consumer, entry] of consumers) {
  // Resolve through the actual consumer so a second, vulnerable transitive
  // installation cannot hide behind a safe root-level dependency.
  // SAFETY: The reviewed replacement implements the documented callable and
  // .all APIs. This test-only signature restricts them to our fixed fixtures;
  // the assertions below verify every returned configuration.
  const merge = createRequire(entry)("deepmerge") as DeepMerge;

  test(`${consumer} merge rejects prototype poisoning from its target`, () => {
    // SAFETY: This authored JSON fixture deliberately retains an own __proto__
    // key. Parsing through a sanitizer would remove the attack before testing.
    const target = JSON.parse(
      '{"__proto__":{"securityOverride":true},"retained":true}'
    ) as MergeFixture;

    const result = merge(target, { added: true });

    assert.equal(Object.getPrototypeOf(result), Object.prototype);
    assert.equal(result.securityOverride, undefined);
    assert.deepEqual(result, { added: true, retained: true });
  });

  test(`${consumer} merge rejects prototype poisoning into a null-prototype target`, () => {
    // SAFETY: This authored fixture must preserve its malicious own __proto__.
    const source = JSON.parse(
      '{"__proto__":{"securityOverride":true},"retained":true}'
    ) as MergeFixture;

    const target: MergeFixture = Object.create(null);
    const result = merge(target, source);

    assert.equal(Object.getPrototypeOf(result), Object.prototype);
    assert.equal(result.securityOverride, undefined);
    assert.deepEqual(result, { retained: true });
  });

  test(`${consumer} merge rejects nested prototype poisoning`, () => {
    // SAFETY: This authored nested fixture intentionally includes __proto__.
    const target = JSON.parse(
      '{"nested":{"__proto__":{"securityOverride":true},"retained":true}}'
    ) as MergeFixture;

    const result = merge(target, { nested: { added: true } });

    const { nested } = result;
    assert.ok(nested);
    assert.equal(Object.getPrototypeOf(nested), Object.prototype);
    assert.equal(nested.securityOverride, undefined);
    assert.equal(Object.hasOwn(Object.prototype, "securityOverride"), false);
    assert.deepEqual(result, { nested: { added: true, retained: true } });
  });

  test(`${consumer} merge preserves configuration merge options and array behavior`, () => {
    const target = { nested: { retained: true }, plugins: ["base"] };
    const source = { nested: { added: true }, plugins: ["addon"] };
    const result = merge(target, source);

    assert.deepEqual(result, {
      nested: { added: true, retained: true },
      plugins: ["base", "addon"],
    });
    assert.notEqual(result["nested"], target.nested);
    assert.notEqual(result["plugins"], target.plugins);
    assert.deepEqual(target, {
      nested: { retained: true },
      plugins: ["base"],
    });
    assert.deepEqual(source, { nested: { added: true }, plugins: ["addon"] });
    assert.deepEqual(
      merge(target, source, {
        arrayMerge: (_target, replacement) => replacement,
      }),
      { nested: { added: true, retained: true }, plugins: ["addon"] }
    );
    assert.deepEqual(
      merge(target, source, {
        customMerge: (key) =>
          key === "nested"
            ? (_target, replacement) => ({ replaced: replacement })
            : undefined,
      }),
      {
        nested: { replaced: { added: true } },
        plugins: ["base", "addon"],
      }
    );
    assert.deepEqual(merge.all([target, source, { enabled: true }]), {
      enabled: true,
      nested: { added: true, retained: true },
      plugins: ["base", "addon"],
    });
  });
}
