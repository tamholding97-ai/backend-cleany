import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.js");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The companies' dashboard lives at cleany.qa/partner (the website is at cleany.qa, Cleany's own dashboard
  // at cleany.qa/admin). Locally: http://localhost:3032/partner
  basePath: "/partner",
};

export default withNextIntl(nextConfig);
