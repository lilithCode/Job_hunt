import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Job Hunt',
    short_name: 'Job Hunt',
    description: 'Find recent jobs and track applications from your profile.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#5d0703',
    theme_color: '#5d0703',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-full.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
