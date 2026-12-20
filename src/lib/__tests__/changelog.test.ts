/**
 * CHANGELOG.md listet jede Version aus docs/releases (#358) – sonst `pnpm changelog` ausführen.
 * Bewusst nur die Versionen: Titel ändern sich im Release-PR, dort soll kein Test blockieren.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { releaseVersionen } from "../../../scripts/changelog.mjs";

describe("CHANGELOG.md", () => {
  const datei = readFileSync(join(process.cwd(), "CHANGELOG.md"), "utf8");

  it("führt jede Version genau einmal, neueste zuerst (sonst: pnpm changelog)", () => {
    const versionen = releaseVersionen() as string[];
    const imChangelog = [...datei.matchAll(/^## (\d+\.\d+\.\d+)/gm)].map(
      (m) => m[1],
    );
    expect(imChangelog).toEqual(versionen);
  });
});
