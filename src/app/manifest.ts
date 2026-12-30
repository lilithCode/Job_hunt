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
    background_color: '#f4f1f8',
    theme_color: '#f4f1f8',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  }
}
