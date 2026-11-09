import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.js");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Cleany's dashboard has its own address: admin.cleany.qa (the website is cleany.qa, the companies'
  // dashboard partner.cleany.qa). Locally: http://localhost:3030
};

export default withNextIntl(nextConfig);
