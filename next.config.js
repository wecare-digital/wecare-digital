import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

// Resolve this file's directory reliably. `import.meta.dirname` can be
// undefined depending on how Next evaluates the config, whereas
// `import.meta.url` is always present in an ES module.
const projectRoot = dirname( fileURLToPath( import.meta.url ) );

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  trailingSlash: true,
  output: process.env.NODE_ENV === 'production' ? 'export' : undefined,
  // Pin the workspace root to this folder so Turbopack doesn't walk up to the
  // parent dir's stray package-lock.json / node_modules (the repo is nested
  // inside another npm project on some dev machines). On CI the repo is
  // checked out standalone, so this is a no-op there.
  turbopack: {
    root: projectRoot,
  },
  outputFileTracingRoot: projectRoot,
  images: {
    unoptimized: true
  },
  // Security headers — applied during static export build
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-XSS-Protection', value: '1; mode=block' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
      ],
    },
  ],
  env: {
    NEXT_PUBLIC_SEND_MODE: 'LIVE',
    NEXT_PUBLIC_ENV: 'production',
    // Specialize the existing opt-in rollback layout at build time, including
    // when its public environment variable is absent. Preserve exact-true opt-in.
    NEXT_PUBLIC_NANO_CLIMATE_LEGACY_MAP: process.env.NEXT_PUBLIC_NANO_CLIMATE_LEGACY_MAP === 'true' ? 'true' : 'false',
    // NEXT_PUBLIC_GA_MEASUREMENT_ID is deliberately left UNSET. All Google tags fire
    // exclusively through the GTM container GTM-TXZ8JT78 (see src/pages/_document.tsx),
    // so there is no direct gtag.js and no measurement id in the client bundle. The
    // property's authoritative GA4 Measurement ID is G-6GW8JXKKT7, which the container
    // is configured to fire in Tag Manager (out of repo). The previously hardcoded
    // G-S3G6REP6Q7 was a long-retired id in no container and has been removed.
  }
}

export default nextConfig
