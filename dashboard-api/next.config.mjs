/** @type {import('next').NextConfig} */
const nextConfig = {
  // API only: no UI, no image optimization, no "X-Powered-By" header
  poweredByHeader: false,
  // Lets a second instance (e.g. for tests) build into its own folder
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The shared server code is TypeScript source (packages/server)
  transpilePackages: ["@cleany/server", "@cleany/rules"],
  serverExternalPackages: ["pg", "bcryptjs", "nodemailer", "sharp"],
};

export default nextConfig;
