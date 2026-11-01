import { defineConfig } from "vite-plus";

import { typecheckTask } from "../../tools/vite-tasks";

export default defineConfig({
  run: {
    tasks: {
      "check-types": typecheckTask("tsc --project tsconfig.json"),
    },
  },
});
