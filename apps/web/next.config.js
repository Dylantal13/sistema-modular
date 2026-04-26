/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['127.0.0.1'],
  experimental: {
    serverActions: { allowedOrigins: ['localhost:3001', '127.0.0.1'] },
  },
};

module.exports = nextConfig;
