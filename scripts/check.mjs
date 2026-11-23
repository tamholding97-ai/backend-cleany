// npm run check: the quick checks before a commit, for the apps this project has.
//   packages/rules     type check and tests (Cleany's shared rules: the price calculator, who shows where)
//   website            lint
//   dashboard          lint (the dashboard, admin.cleany.qa: Cleany's team and the partner companies)
//   dashboard-api      type check
//   mobile-api         type check (the App API)
//   partner-api        type check (the Companies API)
//   realtime           syntax check (the live service, Socket.IO; its tests need the database: npm run test:live)
// `npm run check -- --build` also builds each app (what the server does on deploy).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const build = process.argv.includes("--build");
const APPS = ["website", "dashboard", "dashboard-api", "mobile-api", "partner-api"];
const steps = [
  ["packages/rules", "typecheck"],
  ["packages/rules", "test"],
  ["website", "lint"],
  ["dashboard", "lint"],
  ["dashboard-api", "typecheck"],
  ["mobile-api", "typecheck"],
  ["partner-api", "typecheck"],
  ["realtime", "check"],
  ...(build ? APPS.map((app) => [app, "build"]) : []),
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
