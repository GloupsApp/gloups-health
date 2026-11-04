import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isProviderAccessAllowed,
  SignInMethods,
} from "@authentication/sign-in-methods";
import type { SignInMethodState } from "@authentication/sign-in-methods";

const renewedAt = new Date("2026-10-01T12:00:00.000Z");

const method = (
  overrides: Partial<SignInMethodState> = {}
): SignInMethodState => ({
  hasPassword: false,
  id: "method-1",
  providerId: "apple",
  renewedAt,
  ...overrides,
});

test("provider revocation rejects old proofs and disabled subjects until eligible recovery", () => {
  const issuedAtSeconds = renewedAt.getTime() / 1000;
  const revocation = { disabled: false, revokedAt: renewedAt };

  assert.equal(isProviderAccessAllowed(issuedAtSeconds), true);
  assert.equal(isProviderAccessAllowed(issuedAtSeconds - 1, revocation), false);
  assert.equal(isProviderAccessAllowed(issuedAtSeconds, revocation), false);
  assert.equal(isProviderAccessAllowed(issuedAtSeconds + 1, revocation), true);
  assert.equal(
    isProviderAccessAllowed(issuedAtSeconds + 1, {
      ...revocation,
      disabled: true,
    }),
    false
  );
});

test("only configured passwords and supported provider methods are available", () => {
  const methods = new SignInMethods([
    method({ hasPassword: true, id: "password", providerId: "credential" }),
    method({ id: "empty-password", providerId: "credential" }),
    method({ id: "apple" }),
    method({ id: "google", providerId: "google" }),
    method({ hasPassword: true, id: "unknown", providerId: "unknown" }),
  ]);

  assert.deepEqual(methods.list(), [
    { available: true, id: "password", providerId: "credential" },
    { available: false, id: "empty-password", providerId: "credential" },
    { available: true, id: "apple", providerId: "apple" },
    { available: true, id: "google", providerId: "google" },
    { available: false, id: "unknown", providerId: "unknown" },
  ]);
});

test("provider recovery must be newer than revocation at whole-second precision", () => {
  const revocation = { disabled: false, revokedAt: renewedAt };

  const methods = new SignInMethods([
    method({
      id: "older",
      renewedAt: new Date(renewedAt.getTime() - 1000),
      revocation,
    }),
    method({ id: "same-instant", revocation }),
    method({
      id: "same-second",
      renewedAt: new Date(renewedAt.getTime() + 999),
      revocation,
    }),
    method({
      id: "recovered",
      renewedAt: new Date(renewedAt.getTime() + 1000),
      revocation,
    }),
    method({
      id: "disabled",
      renewedAt: new Date(renewedAt.getTime() + 1000),
      revocation: { ...revocation, disabled: true },
    }),
  ]);

  assert.deepEqual(
    methods.list().map(({ available, id }) => ({ available, id })),
    [
      { available: false, id: "older" },
      { available: false, id: "same-instant" },
      { available: false, id: "same-second" },
      { available: true, id: "recovered" },
      { available: false, id: "disabled" },
    ]
  );
});

test("unlinking a missing or another person's method fails before last-method protection", () => {
  assert.equal(
    new SignInMethods([]).unlinkFailure("foreign"),
    "method-not-found"
  );
  assert.equal(
    new SignInMethods([method()]).unlinkFailure("foreign"),
    "method-not-found"
  );
});

test("unlinking cannot remove the last available method even when unavailable methods remain", () => {
  const methods = new SignInMethods([
    method({ hasPassword: true, id: "password", providerId: "credential" }),
    method({
      id: "revoked",
      revocation: { disabled: false, revokedAt: renewedAt },
    }),
    method({ id: "empty-password", providerId: "credential" }),
    method({ id: "unsupported", providerId: "unknown" }),
  ]);

  assert.equal(methods.unlinkFailure("password"), "last-available-method");
  assert.equal(methods.unlinkFailure("revoked"), null);
  assert.equal(methods.unlinkFailure("empty-password"), null);
  assert.equal(methods.unlinkFailure("unsupported"), null);
  assert.equal(
    new SignInMethods([method({ providerId: "credential" })]).unlinkFailure(
      "method-1"
    ),
    "last-available-method"
  );
});

test("either supported provider can be removed when another available method remains", () => {
  const methods = new SignInMethods([
    method({ id: "apple" }),
    method({ id: "google", providerId: "google" }),
  ]);

  assert.equal(methods.unlinkFailure("apple"), null);
  assert.equal(methods.unlinkFailure("google"), null);
});
