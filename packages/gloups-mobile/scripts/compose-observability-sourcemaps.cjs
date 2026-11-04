const path = require("node:path");

process.env.GLOUPS_OBSERVABILITY_ARTIFACT_DIR ??= path.resolve(
  __dirname,
  "../observability-artifacts/ios"
);

require("@gloups/shared/observability/mobile/compose-sourcemaps");
