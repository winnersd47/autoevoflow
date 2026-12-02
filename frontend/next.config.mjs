/** @type {import('next').NextConfig} */
const APP_URL =
  process.env.URL ||                      // Netlify injects this automatically
  process.env.NEXT_PUBLIC_APP_URL ||
  "http://localhost:3067";

const nextConfig = {
  env: { NEXT_PUBLIC_APP_URL: APP_URL },
  images: { unoptimized: true },
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion"],
    workerThreads: false,
    cpus: 1,
  },
  webpack(config) {
    config.externals = config.externals ?? [];
    if (Array.isArray(config.externals)) {
      config.externals.push({
        "utf-8-validate": "commonjs utf-8-validate",
        bufferutil: "commonjs bufferutil",
      });
    }
    return config;
  },
};

export default nextConfig;
