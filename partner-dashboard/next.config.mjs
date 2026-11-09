import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.js");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The companies' dashboard has its own address: partner.cleany.qa (the website is cleany.qa, Cleany's own
  // dashboard admin.cleany.qa). Locally: http://localhost:3032
};

export default withNextIntl(nextConfig);
