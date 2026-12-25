const { withAppBuildGradle } = require("expo/config-plugins");
const { existsSync, readFileSync, realpathSync } = require("node:fs");
const path = require("node:path");

const MARK = "// The workspace packages the app bundles.";

/** The directories of the workspace packages `directory` links, deeply. */
const workspacePackages = (directory, modules, found = new Set()) => {
  const { dependencies = {} } = JSON.parse(
    readFileSync(path.join(directory, "package.json"), "utf-8")
  );

  for (const [name, version] of Object.entries(dependencies)) {
    const link = path.join(modules, name);

    if (version.startsWith("workspace:") && existsSync(link)) {
      const real = realpathSync(link);

      if (!found.has(real)) {
        found.add(real);
        workspacePackages(real, modules, found);
      }
    }
  }

  return found;
};

// Gradle bundles the JavaScript again only when an input of the task changes,
// and React Native counts only the app's own files as inputs. Without the
// packages it imports, a local release keeps shipping their old code.
module.exports = function withWorkspaceSources(config) {
  return withAppBuildGradle(config, (gradle) => {
    if (gradle.modResults.contents.includes(MARK)) {
      return gradle;
    }

    const root = gradle.modRequest.projectRoot;
    const modules = path.resolve(root, "../../node_modules");

    const directories = [...workspacePackages(root, modules)]
      .map((directory) => JSON.stringify(path.relative(root, directory)))
      .join(", ");

    gradle.modResults.contents += `
${MARK}
tasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {
    [${directories}].each { directory ->
        inputs.files(fileTree(new File(rootDir.parentFile, directory)) {
            include "src/**", "dist/**"
        })
    }
}
`;

    return gradle;
  });
};
