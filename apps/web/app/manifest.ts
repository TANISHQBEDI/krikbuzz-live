import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Krikbuzz Live',
    short_name: 'Krikbuzz',
    description: 'Live cricket: ball-by-ball scores, over predictions, fan chat and AI commentary.',
    start_url: '/match/demo',
    display: 'standalone',
    background_color: '#f3f5f0',
    theme_color: '#0d4a33',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
