// Node's `http`, which this loads, calls `toSorted` as it loads: it goes first.
import "@effect/platform-node/NodeHttpServer";

// The Hermes build the app ships has no Array.prototype.toSorted; Node does.
// Removing it makes a test fail where the phone would, as a module loads too.
Reflect.deleteProperty(Array.prototype, "toSorted");
