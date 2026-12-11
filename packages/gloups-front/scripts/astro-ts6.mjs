import { createRequire, registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

// With Bun's hoisted linker, @volar/kit sits in the root node_modules and
// resolves the root TypeScript 7 (tsgo), which lacks the JS compiler API.
// Redirect `typescript` lookups to this package's TypeScript 6 for `astro check`.
const requireHere = createRequire(import.meta.url);
const ts6Url = pathToFileURL(requireHere.resolve("typescript")).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "typescript") {
      return { shortCircuit: true, url: ts6Url };
    }
    return nextResolve(specifier, context);
  },
});
