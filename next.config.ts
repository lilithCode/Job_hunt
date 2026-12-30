import type { NextConfig } from 'next'

const config: NextConfig = {
  serverExternalPackages: ['playwright-core'],
  devIndicators: false,
  // stops the dev server from adding its own AGENTS.md to the project
  agentRules: false,
  experimental: { agentUpgrade: false },
  // a second build folder, so a test build doesn't replace the one a running app uses
  distDir: process.env.NEXT_DIST_DIR || '.next',
}

export default config
