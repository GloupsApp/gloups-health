// Clones the source of each framework agents rely on, at the version this
// workspace installs, into .local/references/<name>. Rerun it after an upgrade:
// a clone whose version no longer matches is replaced.
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";

import { $ } from "bun";
import { Schema } from "effect";

interface Reference {
  /** Folder under .local/references. */
  readonly name: string;
  /** The npm package whose installed version picks the tag. */
  readonly packageName: string;
  /** GitHub owner/repo. */
  readonly repository: string;
  readonly tag: (version: string) => string;
}

const references: readonly Reference[] = [
  {
    // Also holds the provider packages under packages/ai, and agent docs in ai-docs.
    name: "effect",
    packageName: "effect",
    repository: "Effect-TS/effect",
    tag: (version) => `effect@${version}`,
  },
  {
    // Also holds the domain framework, in packages/domain.
    name: "alchemy",
    packageName: "alchemy",
    repository: "alchemy-run/alchemy",
    tag: (version) => `v${version}`,
  },
  {
    // The clients of outside APIs, one package for each.
    name: "distilled",
    packageName: "@distilled.cloud/cloudflare",
    repository: "alchemy-run/distilled",
    tag: (version) => `v${version}`,
  },
  {
    name: "better-auth",
    packageName: "better-auth",
    repository: "better-auth/better-auth",
    tag: (version) => `v${version}`,
  },
  {
    name: "astro",
    packageName: "astro",
    repository: "withastro/astro",
    tag: (version) => `astro@${version}`,
  },
  {
    // What the app reads from and writes to Apple Health.
    name: "react-native-healthkit",
    packageName: "@kingstinct/react-native-healthkit",
    repository: "kingstinct/react-native-healthkit",
    tag: (version) => `@kingstinct/react-native-healthkit@${version}`,
  },
  {
    // The subscription client behind the paywall.
    name: "react-native-purchases",
    packageName: "react-native-purchases",
    repository: "RevenueCat/react-native-purchases",
    tag: (version) => version,
  },
];

const root = path.join(import.meta.dirname, "..");
const target = path.join(root, ".local", "references");

const decodeManifest = Schema.decodeUnknownSync(
  Schema.Struct({ version: Schema.String })
);

// Bun links each workspace's own dependencies into that workspace's
// node_modules, so every workspace is searched, the root first.
const workspaces = await readdir(path.join(root, "packages"));

const moduleFolders = [
  "node_modules",
  ...workspaces.map((workspace) =>
    path.join("packages", workspace, "node_modules")
  ),
];

const installedVersion = async (
  packageName: string
): Promise<string | null> => {
  const manifests = moduleFolders.map((folder) =>
    Bun.file(path.join(root, folder, packageName, "package.json"))
  );

  const present = await Promise.all(
    manifests.map(async (manifest) => await manifest.exists())
  );

  const manifest = manifests.find((_, index) => present[index] === true);

  if (manifest === undefined) {
    return null;
  }

  return decodeManifest(await manifest.json()).version;
};

const sync = async (reference: Reference): Promise<string> => {
  const version = await installedVersion(reference.packageName);

  if (version === null) {
    return `skip   ${reference.name}: ${reference.packageName} is not installed`;
  }

  const directory = path.join(target, reference.name);
  const marker = Bun.file(`${directory}.version`);

  if ((await marker.exists()) && (await marker.text()) === version) {
    return `ok     ${reference.name} ${version}`;
  }

  const tag = reference.tag(version);

  await rm(directory, { force: true, recursive: true });
  await $`git -c advice.detachedHead=false clone --quiet --depth 1 --branch ${tag} https://github.com/${reference.repository}.git ${directory}`;
  await Bun.write(marker, version);

  return `clone  ${reference.name} ${version} (${tag})`;
};

await mkdir(target, { recursive: true });

const lines = await Promise.all(references.map(sync));

process.stdout.write(`${lines.join("\n")}\n`);
