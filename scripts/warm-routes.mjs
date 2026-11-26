// CI only: asks a development server (`next dev`) for each of its API routes once, one at a time, before the tests.
// A development server builds a route the first time it's asked for; several builds at once, while the tests run,
// sometimes read a build file still being written ("Failed to generate static paths … Unexpected end of JSON input")
// and drop the request under way ("fetch failed"). Built here first, the tests find every route ready.
//
//   node scripts/warm-routes.mjs <app folder> <base URL>     e.g. node scripts/warm-routes.mjs partner-api http://localhost:4200
//
// The answers don't matter (most are 401 without a sign-in): only that each route is built. Never fails the job.
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const [app, base] = process.argv.slice(2);
if (!app || !base) {
  console.error("usage: node scripts/warm-routes.mjs <app folder> <base URL>");
  process.exit(0);
}
const root = join(app, "src", "app");
const DUMMY = "00000000-0000-4000-8000-000000000000";

function routes(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...routes(full));
    else if (/^route\.(ts|js|mjs)$/.test(name)) out.push(dir);
  }
  return out;
}

const paths = routes(root)
  .map((d) => "/" + relative(root, d).split(sep).join("/"))
  .map((p) => p.replace(/\/\([^)]+\)/g, "").replace(/\[\.\.\.[^\]]+\]/g, "x").replace(/\[[^\]]+\]/g, DUMMY))
  .sort();

const started = Date.now();
let done = 0;
for (const path of paths) {
  try {
    await fetch(base + path, { signal: AbortSignal.timeout(90_000) });
    done++;
  } catch (e) {
    console.log(`  ${path}: ${e.message}`);
  }
}
console.log(`[warm] ${app}: ${done}/${paths.length} routes built in ${Math.round((Date.now() - started) / 1000)} s`);
