import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.js");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Cleany's dashboard lives at cleany.qa/admin (the website is at cleany.qa, the companies' dashboard at
  // cleany.qa/partner). Locally: http://localhost:3030/admin
  basePath: "/admin",
};

export default withNextIntl(nextConfig);
