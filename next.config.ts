import type { NextConfig } from 'next'

const config: NextConfig = {
  serverExternalPackages: ['playwright-core', 'imapflow'],
  // other websites can't show the app inside their own page
  headers: async () => [{ source: '/:path*', headers: [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'same-origin' }] }],
  devIndicators: false,
  // stops the dev server from adding its own AGENTS.md to the project
  agentRules: false,
  experimental: { agentUpgrade: false },
  // a second build folder, so a test build doesn't replace the one a running app uses
  distDir: process.env.NEXT_DIST_DIR || '.next',
}

export default config
