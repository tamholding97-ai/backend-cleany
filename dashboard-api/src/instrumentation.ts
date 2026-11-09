// Next.js calls register() once when the server starts.
export async function register() {
  // Only in the Node.js server. The import must sit inside this check (not after an early return)
  // so the bundler leaves the database code out of the edge build.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startJobs } = await import("./modules/jobs/jobs");
    startJobs();
  }
}
