import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.js");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The dashboard for Cleany's team and its partner companies: admin.cleany.qa (the website is cleany.qa).
  // Locally: http://localhost:3030
};

export default withNextIntl(nextConfig);
