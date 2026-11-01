import { defineConfig } from "vite-plus";

import { buildTask, typecheckTask } from "../../tools/vite-tasks";

export default defineConfig({
  run: {
    tasks: {
      "check-types": typecheckTask(
        "tsc --project tsconfig.generated.json && tsc --project tsconfig.json --noEmit",
        ["generated/dist/**"]
      ),
      compile: buildTask(
        "tsc --project tsconfig.generated.json && tsc --project tsconfig.json && tsc-alias -p tsconfig.json --resolve-full-paths",
        ["dist/**", "generated/dist/**"]
      ),
    },
  },
});
