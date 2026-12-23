import { beforeAll } from "@effect/vitest";

// The Hermes build the app ships has no Array.prototype.toSorted; Node does.
// Removing it makes a test fail where the phone would. It goes once the test's
// imports have loaded, because Node's own `http` calls it as it loads.
beforeAll(() => {
  Reflect.deleteProperty(Array.prototype, "toSorted");
});
