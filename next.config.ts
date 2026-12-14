import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "playwright",
    "@modelcontextprotocol/sdk",
    "node:sqlite",
    "bun:sqlite",
  ],
};

export default nextConfig;
