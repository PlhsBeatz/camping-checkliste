import withSerwistInit from '@serwist/next';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

// DEBUG #418: Komponenten-Stack aus onRecoverableError sichtbar machen (nur Debug-Branch)
for (const f of [
  'node_modules/next/dist/client/react-client-callbacks/on-recoverable-error.js',
  'node_modules/next/dist/esm/client/react-client-callbacks/on-recoverable-error.js',
]) {
  if (!process.env.CI || !existsSync(f)) continue;
  const src = readFileSync(f, 'utf8');
  if (src.includes('__recov')) continue;
  writeFileSync(
    f,
    src.replace(
      'onRecoverableError = (error)=>{',
      "onRecoverableError = (error, errorInfo)=>{ try { window.__recov = (window.__recov || []).concat([String(error && error.message).slice(0, 120) + ' | ' + String(errorInfo && errorInfo.componentStack)]); } catch {}"
    )
  );
}

import bundleAnalyzer from '@next/bundle-analyzer';
import { loadDevVars } from './dev-vars-node.mjs';

/**
 * Lokales `pnpm dev`: Wrangler `getPlatformProxy` stellt Bindings bereit (u.a. D1 `DB`).
 * Top-level await: Init muss fertig sein, bevor der Dev-Server Anfragen annimmt (sonst fehlt `DB`).
 */
if (process.argv.includes('dev')) {
  try {
    const { initOpenNextCloudflareForDev } = await import('@opennextjs/cloudflare');
    await initOpenNextCloudflareForDev();
  } catch (err) {
    console.error('[OpenNext] Cloudflare-Dev-Init fehlgeschlagen:', err);
  }
}

/** Für Next `env:`; echtes `process.env` setzt `pnpm dev` via `scripts/next-dev.mjs` + `.dev.vars`. */
const devVars = loadDevVars();

// Häufig genutzte Top-Level-Routen, die wir aktiv precachen wollen, damit die installierte
// PWA auch beim ersten Cold-Start offline brauchbar ist (HTML-Shell aus dem Precache,
// die eigentlichen Daten kommen aus IndexedDB).
// Revision: Commit-SHA wenn vorhanden, sonst feste App-Revision – nicht Date.now(),
// sonst invalidiert jeder Deploy alle Precache-Einträge und erzeugt Traffic-Spikes (1102).
const precacheUrls = [
  '/~offline',
  '/',
  '/packliste',
  '/pack-status',
  '/urlaube',
  '/ausruestung',
  '/kategorien',
  '/tags',
  '/mitreisende',
  '/transportmittel',
  '/campingplaetze',
  '/profil',
  '/tools/sonnen-ausrichtung',
  '/tools/checklisten',
  '/tools/wartung',
  '/tools/optimierungen',
  '/manifest.json',
];
const swRevision =
  process.env.CF_PAGES_COMMIT_SHA?.slice(0, 12) ||
  process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 12) ||
  process.env.GITHUB_SHA?.slice(0, 12) ||
  'precache-v2';
const additionalPrecacheEntries = precacheUrls.map((url) => ({
  url,
  revision: swRevision,
}));

const withSerwist = withSerwistInit({
  swSrc: 'src/app/sw.ts',
  swDest: 'public/sw.js',
  register: false,
  // Niemals automatisch neu laden, wenn die Verbindung zurückkehrt (verhindert „Seite baut sich neu auf").
  reloadOnOnline: false,
  additionalPrecacheEntries,
});

const appBuildId = (
  process.env.NEXT_PUBLIC_APP_BUILD_ID ||
  process.env.CF_PAGES_COMMIT_SHA ||
  process.env.WORKERS_CI_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  ''
)
  .trim()
  .slice(0, 7);

/**
 * E2E-Build (`pnpm test:e2e:build`, CI-Job „E2E-Smoke“): Lint und Typprüfung übernimmt der
 * CI-Job „Checks“ bzw. `pnpm lint` / `tsc` – hier nicht doppelt laufen lassen.
 */
const skipBuildChecks = process.env.E2E_BUILD === '1';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: skipBuildChecks },
  typescript: { ignoreBuildErrors: skipBuildChecks },
  env: {
    ...devVars,
    ...(appBuildId ? { NEXT_PUBLIC_APP_BUILD_ID: appBuildId } : {}),
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: [
      '@radix-ui/react-icons',
      'lucide-react',
    ],
  },
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
  async rewrites() {
    // Viele Browser laden standardmäßig /favicon.ico; die echte Marke liegt als SVG vor.
    return [{ source: '/favicon.ico', destination: '/icon.svg' }];
  },
};

/**
 * Bundle-Analyse: `pnpm analyze` (bzw. `ANALYZE=true next build`) schreibt Reports nach
 * `.next/analyze/`. `ANALYZE=json` liefert maschinenlesbare `client.json` statt HTML.
 */
const analyzeMode = process.env.ANALYZE;
const withBundleAnalyzer = bundleAnalyzer({
  enabled: analyzeMode === 'true' || analyzeMode === 'json',
  openAnalyzer: false,
  analyzerMode: analyzeMode === 'json' ? 'json' : 'static',
});

export default withBundleAnalyzer(withSerwist(nextConfig));
