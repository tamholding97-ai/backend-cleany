// PM2 processes for a Hostinger VPS: `pm2 start deploy/hostinger/ecosystem.config.cjs` from the repo root.
// One instance each (fork mode): the rate limiters live in memory, and the Dashboard API runs the
// background jobs itself. Each app reads its own .env.production (never committed). Apps the project
// doesn't have are skipped.
const { existsSync } = require("node:fs");

const root = __dirname.replace(/[\/]deploy[\/]hostinger$/, "");
const app = (name, dir, port) => ({
  name,
  cwd: `${root}/${dir}`,
  script: `${root}/node_modules/next/dist/bin/next`, // workspaces: installed once at the root
  args: `start -p ${port} -H 127.0.0.1`, // only nginx talks to the apps
  instances: 1,
  exec_mode: "fork",
  env: { NODE_ENV: "production" },
  max_memory_restart: "700M",
  time: true,
});

module.exports = {
  apps: [
    app("cleany-website", "website", 3001),
    app("cleany-dashboard", "dashboard", 3000),
    app("cleany-dashboard-api", "dashboard-api", 4000),
    app("cleany-mobile-api", "mobile-api", 4100),
  ].filter((a) => existsSync(`${a.cwd}/package.json`)),
};
