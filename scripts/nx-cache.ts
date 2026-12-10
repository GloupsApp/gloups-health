// Runs a command with Nx's remote cache served from a local directory, so a CI
// job can reuse the task results an earlier run saved there with
// actions/cache. Nx keeps its own cache only for the machine that wrote it,
// and every CI job runs on a new machine.
//
// usage: bun scripts/nx-cache.ts <directory> <command>...
//
// The server speaks Nx's self-hosted cache protocol: GET and PUT of one
// tarball per task hash at /v1/cache/<hash>. A task's hash covers its inputs
// in nx.json, so a result is only reused for the same inputs.
import { appendFileSync, mkdirSync, renameSync } from "node:fs";

const [directory, ...command] = process.argv.slice(2);
if (!directory || command.length === 0) {
  throw new Error("usage: bun scripts/nx-cache.ts <directory> <command>...");
}
mkdirSync(directory, { recursive: true });

const counts = { hits: 0, misses: 0, stored: 0 };

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const hash = /^\/v1\/cache\/(\w+)$/.exec(
      new URL(request.url).pathname
    )?.[1];
    if (!hash) return new Response(null, { status: 404 });
    const file = Bun.file(`${directory}/${hash}`);

    if (request.method === "GET") {
      if (!(await file.exists())) {
        counts.misses++;
        return new Response(null, { status: 404 });
      }
      counts.hits++;
      return new Response(file);
    }

    if (request.method === "PUT") {
      // A result is never replaced, so a reader sees a whole one or none.
      if (await file.exists()) return new Response(null, { status: 409 });
      const partial = `${directory}/${hash}.partial`;
      await Bun.write(partial, await request.arrayBuffer());
      renameSync(partial, `${directory}/${hash}`);
      counts.stored++;
      return new Response(null, { status: 200 });
    }

    return new Response(null, { status: 405 });
  },
});

const child = Bun.spawn(command, {
  env: {
    ...process.env,
    NX_SELF_HOSTED_REMOTE_CACHE_SERVER: server.url.origin,
  },
  stdio: ["inherit", "inherit", "inherit"],
});
const code = await child.exited;
await server.stop();

console.log(
  `Nx cache in ${directory}: ${counts.hits} hits, ${counts.misses} misses, ${counts.stored} stored.`
);
// In GitHub Actions, later steps can read the counts, such as misses to learn
// whether Nx ran any task.
const output = process.env.GITHUB_OUTPUT;
if (output) {
  appendFileSync(
    output,
    `hits=${counts.hits}\nmisses=${counts.misses}\nstored=${counts.stored}\n`
  );
}
process.exit(code);
