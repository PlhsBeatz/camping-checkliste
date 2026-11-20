#!/usr/bin/env node
// Deploy-Gate (deploy.yml): Wird für den aktuellen main-Stand deployt?
//
// Ja  → die Version in package.json hat noch keinen Tag (= Release-PR wurde gemergt).
// Nein → alles andere. Dann gibt es keinen Build; die Änderungen sammeln sich bis zum nächsten Release.
//
// Outputs: deploy=true|false, version, previous

import {
  bumpType,
  latestTagVersion,
  readAppVersion,
  readPackageVersion,
  setOutput,
  summary,
  tagExists,
  fail,
  info,
} from './lib.mjs'

const version = readPackageVersion()
const app = readAppVersion()
const previous = latestTagVersion()

if (version !== app) fail(`package.json (${version}) und app-version.ts (${app}) sind nicht gleich – kein Deploy.`)

setOutput('version', version)
setOutput('previous', previous ?? '')

if (tagExists(version)) {
  info(`Version ${version} ist bereits veröffentlicht → kein Deploy.`)
  setOutput('deploy', 'false')
  summary(
    `## Kein Deploy\n\nVersion **${version}** ist schon veröffentlicht. Die Änderungen werden mit dem nächsten Release ausgeliefert ` +
      '(siehe Issue „🚀 Nicht veröffentlichte Änderungen“).'
  )
  process.exit(0)
}

if (previous && !bumpType(previous, version)) {
  fail(`${version} ist kein erlaubter Schritt ab ${previous} – kein Deploy.`)
}

info(`Neue Version ${previous ?? '–'} → ${version} → Deploy.`)
setOutput('deploy', 'true')
summary(`## Release ${version}\n\n${previous ?? '–'} → **${version}**: Build, Migrationen, Deploy, Tag + Release.`)
