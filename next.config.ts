import type { NextConfig } from 'next'

// The admin workspace has its own hostname, served by this same deployment.
// Sessions are per hostname, so signing in here is separate from the main site.
const ADMIN_HOST = process.env.ADMIN_HOST || 'admin.nospoilers.xyz'
const onAdminHost = [{ type: 'host' as const, value: ADMIN_HOST.replaceAll('.', '\\.') }]

const nextConfig: NextConfig = {
  // The film graph is read from disk, which build tracing cannot see.
  serverExternalPackages: ['onnxruntime-web'],
  outputFileTracingIncludes: {
    '/**': ['./data/film-graph/*'],
    '/api/finder': ['./data/finder/scenes.gz', './data/finder/minilm.onnx', './data/finder/vocab.json',
      './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.{mjs,wasm}'],
  },
  async redirects() {
    return [
      { source: '/', has: onAdminHost, destination: '/admin', permanent: false },
      // Where sign-in normally lands.
      { source: '/(dashboard|discover|onboarding)', has: onAdminHost, destination: '/admin', permanent: false },
      // Everything that is not the workspace belongs to the public site.
      {
        source: '/:path((?!admin(?:/|$)|api/|login$|_next/|.*\\.[a-z0-9]+$).+)',
        has: onAdminHost,
        destination: `${process.env.SITE_URL || 'https://www.nospoilers.xyz'}/:path`,
        permanent: false,
      },
    ]
  },
  async headers() {
    const privatePages = [
      '/login', '/register', '/onboarding/:path*', '/dashboard/:path*', '/creator/:path*',
      '/search', '/settings/:path*', '/notifications/:path*', '/watchlist', '/history',
      '/ratings', '/my-recommendations', '/wrapped', '/achievements', '/friends/:path*',
      '/social/:path*', '/compatibility/:path*', '/plot-passport', '/spoiler-zones',
      '/movie-night/:path*', '/collections/new', '/collections/search',
      '/collections/:id/analytics', '/admin/:path*', '/theater/new', '/theater/preview', '/theater/:id',
    ]
    const isPreview = process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production'
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
      { source: '/:path*', has: onAdminHost, headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      ...(isPreview ? ['/:path*'] : privatePages).map(source => ({
        source,
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, follow' }],
      })),
    ]
  },
  images: {
    // Bypass Vercel's image optimizer (Hobby plan: 1,000 optimizations/month).
    // TMDB already serves properly-sized images at the requested width (w185,
    // w342, w500 etc.) so there is no benefit to re-optimizing them — doing so
    // only burns the monthly quota and causes 403s once it's exhausted.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'image.tmdb.org',
        pathname: '/t/p/**',
      },
      {
        protocol: 'https',
        hostname: 'i.ytimg.com',
        pathname: '/vi/**',
      },
      // Legacy Supabase-hosted avatars remain readable after the database move.
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
}

export default nextConfig
