/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: [
    "@agnesflora/constants",
    "@agnesflora/shared-types",
    "@agnesflora/validation",
  ],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
