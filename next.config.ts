import type { NextConfig } from 'next'

const config: NextConfig = {
  serverExternalPackages: ['playwright-core'],
  devIndicators: false,
}

export default config
