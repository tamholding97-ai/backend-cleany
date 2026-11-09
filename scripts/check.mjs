// npm run check: the quick checks before a commit, for the apps this project has.
//   website        lint
//   dashboard      lint
//   dashboard-api  type check
//   mobile-api     type check
// `npm run check -- --build` also builds each app (what the server does on deploy).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const build = process.argv.includes("--build");
const steps = [
  ["website", "lint"],
  ["dashboard", "lint"],
  ["dashboard-api", "typecheck"],
  ["mobile-api", "typecheck"],
  ...(build ? [["website", "build"], ["dashboard", "build"], ["dashboard-api", "build"], ["mobile-api", "build"]] : []),
].filter(([app]) => existsSync(new URL(`../${app}/package.json`, import.meta.url)));

const failed = [];
for (const [app, script] of steps) {
  console.log(`\n> ${app}: ${script}`);
  const started = Date.now();
  const res = spawnSync("npm", ["run", script, "-w", app], { stdio: "inherit", shell: process.platform === "win32" });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  if (res.status === 0) console.log(`  ok (${secs} s)`);
  else failed.push(`${app} ${script}`);
}

if (failed.length) {
  console.error(`\nFailed: ${failed.join(", ")}`);
  process.exit(1);
}
console.log("\nAll checks passed.");
