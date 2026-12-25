const { withAppDelegate, withMainApplication } = require("expo/config-plugins");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const LOCAL = ["127.0.0.1", "localhost"];

/** Sentry's European region, where the reports must stay. */
const EUROPE = /\.ingest\.de\.sentry\.io$/u;

const PREVIOUS =
  /\n\/\/ gloups-crash-reporting:start[\s\S]*?\/\/ gloups-crash-reporting:end\n/u;

const NATIVE = {
  kt: { anchor: /super\.onCreate\(\)\n/u, imports: "" },
  swift: {
    anchor:
      /func application\([^)]*didFinishLaunchingWithOptions[^)]*\) -> Bool \{\n/su,
    imports: "import RNSentry\nimport Sentry\n",
  },
};

// The address goes in source code as it is, so nothing else may be in it.
const validate = (dsn) => {
  const url = new URL(dsn);
  const local = LOCAL.includes(url.hostname);

  if (
    !/^\w+$/u.test(url.username) ||
    !/^\/\d+$/u.test(url.pathname) ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("The crash DSN must be a public key, a host and a project");
  }

  if (!local && (url.protocol !== "https:" || !EUROPE.test(url.hostname))) {
    throw new Error("The crash DSN must be of Sentry's European region");
  }

  return url.href;
};

/** `source`, which starts Sentry as the app starts, whatever it did before. */
const startSentry = (source, { build, dsn, language, release }) => {
  const { anchor, imports } = NATIVE[language];
  const clean = source.replace(PREVIOUS, "").replace(imports, "");

  if (!anchor.test(clean)) {
    throw new Error("Review where the native template starts the app");
  }

  const start = readFileSync(
    path.join(__dirname, "crash", `crash-reporting.${language}`),
    "utf-8"
  )
    .replace("__DSN__", JSON.stringify(dsn))
    .replace("__RELEASE__", JSON.stringify(release))
    .replace("__BUILD__", JSON.stringify(build));

  return `${imports}${clean.replace(anchor, (match) => `${match}\n${start}`)}`;
};

// Sentry's own plugin is not used. It writes its options to a file, wraps the
// builds to upload with its command line, and starts the SDK without a filter.
module.exports = function withCrashReporting(config) {
  // Without it, the app reports nothing: its JavaScript asks an SDK that never
  // started. Neither do development builds, which skip the start.
  const address = process.env.EXPO_PUBLIC_CRASH_DSN;

  if (!address) {
    return config;
  }

  const dsn = validate(address);
  const release = `gloups-mobile.${config.version}`;
  // The UUID of a build on EAS, which scripts/upload-symbols.ts knows too.
  const build = process.env.EAS_BUILD_ID || null;

  const write = (language) => (file) => {
    if (file.modResults.language !== language) {
      throw new Error(`Crash reporting needs a template in ${language}`);
    }

    file.modResults.contents = startSentry(file.modResults.contents, {
      build,
      dsn,
      language,
      release,
    });

    return file;
  };

  return withAppDelegate(
    withMainApplication(config, write("kt")),
    write("swift")
  );
};
