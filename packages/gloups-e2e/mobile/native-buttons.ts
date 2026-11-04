import assert from "node:assert/strict";

import { expect } from "e2e";
import type { Screen } from "e2e";
import { z } from "zod";

export const androidButtonOrdinal = (tree: string, name: string | RegExp) => {
  const lines = tree.split("\n");

  const groups = lines.flatMap((line, index) => {
    const match = /^(?<indent> *)#\S+ group (?<label>"(?:[^"\\]|\\.)*")$/u.exec(
      line
    );

    const encoded = match?.groups?.["label"];

    if (!encoded) {
      return [];
    }

    const value = z.string().parse(JSON.parse(encoded));

    if (
      !(name instanceof RegExp
        ? new RegExp(name.source, name.flags).test(value)
        : value === name)
    ) {
      return [];
    }

    return [{ indent: match?.groups?.["indent"] ?? "", index, label: value }];
  });

  const [group] = groups;
  assert.ok(
    groups.length === 1 && group,
    "The current native button label must be unique"
  );
  const { indent, index: groupIndex, label } = group;

  const text = /^(?<indent> *)#\S+ text (?<label>.+)$/u.exec(
    lines[groupIndex + 1] ?? ""
  )?.groups;

  assert.equal(
    text?.["indent"],
    indent,
    "The visible label must share the native control's parent"
  );
  assert.equal(
    text?.["label"],
    JSON.stringify(label),
    "The current visible label must belong to the native button"
  );
  assert.equal(
    /^(?<indent> *)#\S+ button$/u.exec(lines[groupIndex + 2] ?? "")?.groups?.[
      "indent"
    ],
    indent,
    "The native label must be followed by its role-only control"
  );

  return lines
    .slice(0, groupIndex + 2)
    .filter((line) => /^\s*#\S+ button(?:\s|$)/u.test(line)).length;
};

export const nativeButtons = (screen: Screen, platform: string) => {
  const button = (name: string | RegExp) => {
    const control = screen.getByRole("button", name);

    return platform === "android"
      ? control.or(screen.getByRole("group", name))
      : control;
  };

  const tap = async (name: string | RegExp) => {
    await expect(button(name)).toBeVisible();
    const named = screen.getByRole("button", name);

    if (platform !== "android" || (await named.isVisible())) {
      await named.tap();

      return;
    }

    const tree = await screen.tree();
    const ordinal = androidButtonOrdinal(tree, name);

    await screen.getByRole("button").nth(ordinal).tap();
  };

  return { button, tap };
};
