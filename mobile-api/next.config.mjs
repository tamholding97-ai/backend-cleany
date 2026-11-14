/** @type {import('next').NextConfig} */
const nextConfig = {
  // API only: no UI, no image optimization, no "X-Powered-By" header
  poweredByHeader: false,
  // Lets a second instance (e.g. for tests) build into its own folder
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The shared server code is TypeScript source (packages/server)
  transpilePackages: ["@cleany/server", "@cleany/rules"],
  // The middleware reads the body first, and Next.js cuts it at 10 MB unless told otherwise: a booking's photos and videos, up to 100 MB in all (nginx allows 110m on that route, 12m elsewhere)
  experimental: { middlewareClientMaxBodySize: "110mb" },
  serverExternalPackages: ["pg", "bcryptjs", "nodemailer", "sharp"],
};

export default nextConfig;
