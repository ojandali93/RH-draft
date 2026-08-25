import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't advertise the framework to every visitor once this is a public
  // Render URL rather than localhost.
  poweredByHeader: false,
};

export default nextConfig;
