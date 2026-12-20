/**
 * Erzeugt CHANGELOG.md aus den Release-Notizen in docs/releases/ (#358): je Version Titel und Links
 * auf die Notizen und das GitHub-Release, neueste zuerst. Die Notizen selbst bleiben die Quelle –
 * dieselben Texte zeigt die App unter Einstellungen → Infos zur App (GitHub-Releases).
 *
 *   pnpm changelog
 *
 * Läuft auch in `pnpm release` (prepare.mjs); `changelog.test.ts` meldet fehlende Versionen.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const NOTES_DIR = join(root, "docs", "releases");
const REPO_URL = "https://github.com/PlhsBeatz/camping-checkliste";

/** Versionen aus docs/releases (`vX.Y.Z.md`), neueste zuerst */
export function releaseVersionen(dir = NOTES_DIR) {
  return readdirSync(dir)
    .map((f) => /^v(\d+)\.(\d+)\.(\d+)\.md$/.exec(f))
    .filter(Boolean)
    .map((m) => ({
      version: `${m[1]}.${m[2]}.${m[3]}`,
      teile: [Number(m[1]), Number(m[2]), Number(m[3])],
    }))
    .sort(
      (a, b) =>
        b.teile[0] - a.teile[0] ||
        b.teile[1] - a.teile[1] ||
        b.teile[2] - a.teile[2],
    )
    .map((v) => v.version);
}

/** Titel = erste `##`-Überschrift der Notizen (ohne führendes Emoji bzw. Platzhalter `<Emoji>`) */
function titel(version, dir) {
  const text = readFileSync(join(dir, `v${version}.md`), "utf8");
  const zeile = text.split("\n").find((z) => z.startsWith("## "));
  return (zeile ?? "")
    .replace(/^##\s+/, "")
    .replace(/^<[^>]*>\s*/, "")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .trim();
}

export function changelogInhalt(dir = NOTES_DIR) {
  const zeilen = releaseVersionen(dir).map((v) => {
    const t = titel(v, dir);
    return `## ${v}${t ? ` – ${t}` : ""}\n\n[Release-Notizen](docs/releases/v${v}.md) · [GitHub-Release](${REPO_URL}/releases/tag/v${v})\n`;
  });
  return `# Changelog

Alle Versionen von CampCheck, neueste zuerst. Die ausführlichen Notizen liegen in [docs/releases/](docs/releases/);
dieselben Texte zeigt die App unter *Einstellungen → Infos zur App*.

Diese Datei wird erzeugt (\`pnpm changelog\`) – nicht von Hand bearbeiten.

${zeilen.join("\n")}`;
}

export function schreibeChangelog() {
  writeFileSync(join(root, "CHANGELOG.md"), changelogInhalt());
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  schreibeChangelog();
  console.log("CHANGELOG.md aktualisiert.");
}
