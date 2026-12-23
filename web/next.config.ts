import type { NextConfig } from 'next';

// Cross-origin isolation lets Zama's SDK run its encryption on several threads. Without these two headers it
// still works, on one thread and more slowly. Every outside resource the pages load (the display font) is
// served with CORS headers, which is what `require-corp` asks for.
const config: NextConfig = {
  // This app has its own lockfile inside a repository that has another one at its root.
  turbopack: { root: import.meta.dirname },
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
    ];
  },
};

export default config;
