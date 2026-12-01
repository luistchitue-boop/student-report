import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF.js resolves its Node worker relative to its own package, not a bundled chunk.
  serverExternalPackages: ["pdfjs-dist"],
  outputFileTracingIncludes: {
    "/api/turmas/*/roster-order/pdf": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
  },
};

export default nextConfig;
