import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep WASM/native Postgres drivers external so Next.js doesn't try to bundle them incorrectly
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
};

export default nextConfig;
