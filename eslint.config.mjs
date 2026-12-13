import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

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
  // Mehrsprachigkeit (#350): neue Texte über messages/de.json (useTranslations), nicht als
  // JSX-Literal. Zunächst nur Warnung – Bestand wird bereichsweise migriert (siehe docs/i18n.md).
  {
    files: ["src/**/*.tsx"],
    ignores: ["src/**/__tests__/**", "src/components/ui/**"],
    rules: {
      "react/jsx-no-literals": [
        "warn",
        {
          noStrings: false,
          ignoreProps: true,
          allowedStrings: ["·", "–", "—", "-", "/", "|", "•", "…", "%", "+", "×", ":", "(", ")", "€", "km", "kg"],
        },
      ],
    },
  },
];

export default eslintConfig;
