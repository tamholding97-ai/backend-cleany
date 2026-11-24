// PM2 processes for the staging copy (the test server) on the same VPS as the live one: `pm2 startOrReload
// deploy/hostinger/ecosystem.staging.config.cjs` from the staging checkout's root (~/cleany-staging;
// deploy-staging.sh does it). Everything apart from the live copy: its own folder, database (cleany_staging), names
// (cleany-staging-*) and ports (the live ones + 10000), behind the staging-* addresses (nginx.staging.conf). Each
// app reads its own .env.production in this checkout (README.md: Staging). Apps the project doesn't have are skipped.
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
  // Less than the live apps: the test server mustn't take the live one's memory
  max_memory_restart: "500M",
  time: true,
});

// The live service (Socket.IO): its own, on the staging database
const live = {
  name: "cleany-staging-realtime",
  cwd: `${root}/realtime`,
  script: `${root}/realtime/src/server.mjs`,
  instances: 1,
  exec_mode: "fork",
  env: { NODE_ENV: "production", PORT: "14300" },
  max_memory_restart: "200M",
  time: true,
};

module.exports = {
  apps: [
    app("cleany-staging-website", "website", 13001), // staging.cleany.qa
    app("cleany-staging-dashboard", "dashboard", 13000), // staging-admin.cleany.qa
    app("cleany-staging-dashboard-api", "dashboard-api", 14000), // staging-api.cleany.qa
    app("cleany-staging-mobile-api", "mobile-api", 14100), // staging-app-api.cleany.qa (the App API)
    app("cleany-staging-partner-api", "partner-api", 14200), // staging-partner-api.cleany.qa (the Companies API)
  ]
    .filter((a) => existsSync(`${a.cwd}/package.json`))
    .concat(existsSync(`${live.cwd}/.env.production`) ? [live] : []),
};
