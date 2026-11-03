import { defineConfig } from "vite-plus";

import {
  dependencyBuildTasks,
  typecheckTask,
  uncachedTask,
} from "../../tools/vite-tasks";

export default defineConfig({
  run: {
    tasks: {
      "check-types": typecheckTask(
        "tsc --project tsconfig.json && blume check --strict --isolated"
      ),
      // Blume preview requires a generated node_modules symlink, which the
      // task cache does not restore. Regenerate the complete project each time.
      compile: uncachedTask("blume build", [
        "check-types",
        ...dependencyBuildTasks,
      ]),
      serve: uncachedTask("blume dev"),
      "serve-preview": uncachedTask("blume preview"),
    },
  },
});
