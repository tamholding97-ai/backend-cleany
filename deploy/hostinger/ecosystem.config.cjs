// PM2 processes for a Hostinger VPS: `pm2 start deploy/hostinger/ecosystem.config.cjs` from the repo root.
// One instance each (fork mode): the rate limiters live in memory, and the Dashboard API runs the
// background jobs itself. The ports are only inside the server (nginx: nginx.conf); on your computer
// the apps use 3031 / 3030 / 3032 / 4030 / 4130 / 4230 instead. Each app reads its own .env.production (never committed). Apps the project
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
    app("cleany-website", "website", 3001), // cleany.qa
    app("cleany-dashboard", "dashboard", 3000), // cleany.qa/admin
    app("cleany-partner-dashboard", "partner-dashboard", 3002), // cleany.qa/partner
    app("cleany-dashboard-api", "dashboard-api", 4000), // api.cleany.qa
    app("cleany-mobile-api", "mobile-api", 4100), // app-api.cleany.qa (the App API)
    app("cleany-partner-api", "partner-api", 4200), // partner-api.cleany.qa (the Companies API)
  ].filter((a) => existsSync(`${a.cwd}/package.json`)),
};
