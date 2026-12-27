import withSerwistInit from '@serwist/next';
import bundleAnalyzer from '@next/bundle-analyzer';
import createNextIntlPlugin from 'next-intl/plugin';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDevVars } from './dev-vars-node.mjs';

/** Projektwurzel = Ordner dieser Datei (auch in Worktrees unter `.claude/worktrees/…`) */
const projectRoot = dirname(fileURLToPath(import.meta.url));

const handbuchLoader = join(projectRoot, 'scripts', 'hilfe', 'handbuch-loader.mjs');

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

// Nur die Routen, die eine installierte PWA für den Offline-Kaltstart braucht (HTML-Shell aus dem
// Precache, die eigentlichen Daten kommen aus IndexedDB). Alles Weitere landet beim ersten Besuch im
// Laufzeit-Cache (`app-html`/`app-rsc`, siehe `src/app/sw.ts`); Unbekanntes fällt auf `/~offline` zurück.
// Bewusst klein: Bei jedem SW-Update holt der Service Worker alle Einträge gleichzeitig – jeder ist ein
// SSR-Rendering im Worker. 16 parallele Seiten (inkl. Alt-URLs, die nur weiterleiten und damit doppelt
// rendern) haben auf dem Free Tier gehäuft 1102 (`exceededCpu`) ausgelöst. Keine Redirect-Pfade aufnehmen.
// Revision: Commit-SHA wenn vorhanden, sonst feste App-Revision – nicht Date.now(),
// sonst invalidiert jeder Deploy alle Precache-Einträge und erzeugt Traffic-Spikes (1102).
const precacheUrls = [
  '/~offline',
  '/',
  '/packliste',
  '/pack-status',
  '/urlaube',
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
  // Bilder der Hilfe (rund 2 MB) nicht vorab laden – sie kommen beim Lesen in den Laufzeit-Cache
  // `hilfe-bilder` (siehe `src/app/sw.ts`). `.map` ist die Vorgabe von Serwist.
  exclude: [/\.map$/, /static\/media\/.*\.webp$/],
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
  // Turbopack (`pnpm dev`): Wurzel fest vorgeben – in einem Worktree findet Next sonst auch das
  // Lockfile des Haupt-Checkouts und rät die Workspace-Wurzel falsch.
  turbopack: {
    root: projectRoot,
    rules: { '**/docs/handbuch/*.md': { loaders: [handbuchLoader], as: '*.js' } },
  },
  // Handbuch (`docs/handbuch/`) beim Bauen in fertige Daten umwandeln – einzige Quelle der Hilfetexte
  webpack(config) {
    config.module.rules.push({ test: /docs[\\/]handbuch[\\/][^\\/]+\.md$/, use: handbuchLoader });
    return config;
  },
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

/** next-intl ohne Sprachpräfix (#350): Sprache und Texte aus `src/i18n/request.ts` */
const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

export default withBundleAnalyzer(withSerwist(withNextIntl(nextConfig)));
