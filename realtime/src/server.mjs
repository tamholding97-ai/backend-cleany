import { existsSync } from "node:fs";
import { startLive } from "./live.mjs";

// Starts the live service (`npm run dev -w realtime`; on the server: PM2, deploy/hostinger/ecosystem.config.cjs). Its
// settings come from the environment, or realtime/.env.production (on the server) / .env.local (on a computer):
//   DATABASE_URL  the same database as the APIs
//   LIVE_SECRET   the same as the APIs' LIVE_SECRET (32 characters or more)
//   PORT          4330 on a computer, 4300 on the server (nginx sends each API's /socket.io/ to it)

for (const file of process.env.NODE_ENV === "production" ? [".env.production"] : [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const live = await startLive({
  port: Number(process.env.PORT ?? 4330),
  host: process.env.HOST ?? (process.env.NODE_ENV === "production" ? "127.0.0.1" : "0.0.0.0"),
  secret: process.env.LIVE_SECRET,
  databaseUrl: process.env.DATABASE_URL,
});

const stop = async () => {
  await live.close();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
