import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";
import { GETDB_FREIGABEN } from "./eslint/getdb-freigaben.mjs";


const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  // `eslint .` (statt `next lint`) prüft das ganze Repo – Build-Ausgaben und generierte Dateien auslassen
  {
    ignores: [
      ".next/**",
      ".open-next/**",
      ".wrangler/**",
      "out/**",
      "build/**",
      "public/sw.js",
      "public/swe-worker-*.js",
      "public/workbox-*.js",
      "next-env.d.ts",
      "env.d.ts",
      // Worktree-Kopien von Claude Code (vollständige zweite Checkouts) und Playwright-Ausgaben
      ".claude/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/no-empty-object-type": "warn",
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  // Keine Browser-Fenster (#582): Fehler über toast.error, Pflichtangaben über useFeldFehler, Rückfragen über ConfirmDialog
  {
    files: ["src/**/*.ts", "src/**/*.tsx"],
    rules: { "no-alert": "error" },
  },
  // Mehrsprachigkeit (#350): neue Texte über messages/de.json (useTranslations), nicht als
  // JSX-Literal. Seit der Migration des Bestands ein Fehler (siehe docs/i18n.md).
  {
    files: ["src/**/*.tsx"],
    ignores: ["src/**/__tests__/**", "src/components/ui/**"],
    rules: {
      "react/jsx-no-literals": [
        "error",
        {
          noStrings: false,
          ignoreProps: true,
          allowedStrings: ["·", "–", "—", "-", "/", "|", "•", "…", "%", "+", "×", ":", "(", ")", "€", "km", "kg"],
        },
      ],
    },
  },
// Mandantentrennung (#404): Datenbank nur über withAuth (mit Team), getDB() direkt nur an
  // freigegebenen Stellen – Liste und Begründungen in eslint/getdb-freigaben.mjs
  {
    files: ["src/**/*.ts", "src/**/*.tsx", "worker.ts"],
    ignores: ["src/**/__tests__/**", ...Object.keys(GETDB_FREIGABEN)],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              // erfasst @/lib/db/client und relative Pfade
              group: ["**/db/client", "./client"],
              importNames: ["getDB"],
              message:
                "Datenbank über withAuth ({ db, tenant }) holen – getDB() nur an freigegebenen Stellen (eslint/getdb-freigaben.mjs, #404).",
            },
          ],
        },
      ],
    },
  },
];

export default eslintConfig;
