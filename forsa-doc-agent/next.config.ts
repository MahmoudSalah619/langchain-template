import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The agent reads these Markdown files at runtime, so deploy them with the chat route.
  outputFileTracingIncludes: { "/api/chat": ["./knowledge/**/*.md", "./lib/agent/skills/*.md"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
