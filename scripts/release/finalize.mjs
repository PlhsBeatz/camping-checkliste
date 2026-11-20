#!/usr/bin/env node
// Nach erfolgreichem Deploy (deploy.yml): Tag + GitHub-Release anlegen, Milestone schließen.
//
// Env: GITHUB_SHA (Commit, der deployt wurde), GH_TOKEN

import { existsSync, readFileSync } from 'node:fs'
import {
  DRAFT_MARKER,
  findMilestone,
  gh,
  info,
  latestTagVersion,
  notesPath,
  readPackageVersion,
  repo,
  tagExists,
  warn,
} from './lib.mjs'

const version = readPackageVersion()
const sha = process.env.GITHUB_SHA || ''
const tag = `v${version}`

if (tagExists(version)) {
  info(`${tag} existiert bereits – nichts zu tun.`)
  process.exit(0)
}

const file = notesPath(version)
let notes
if (existsSync(file)) {
  notes = readFileSync(file, 'utf8')
  if (notes.includes(DRAFT_MARKER)) warn(`Release-Notizen ${tag} sind noch als Entwurf markiert.`)
} else {
  const previous = latestTagVersion()
  warn(`Keine Release-Notizen für ${tag} gefunden – Release mit Minimaltext.`)
  notes = previous
    ? `**Full Changelog**: https://github.com/${repo()}/compare/v${previous}...${tag}\n`
    : `Release ${version}\n`
}

// `gh release create` legt den Tag auf genau den deployten Commit an.
const args = ['release', 'create', tag, '--title', version, '--notes-file', '-', '--latest']
if (sha) args.push('--target', sha)
const url = gh(args, { input: notes })
info(`✔ Release ${tag}: ${url}`)

const milestone = findMilestone(version, 'open')
if (milestone) {
  gh(['api', '-X', 'PATCH', `repos/${repo()}/milestones/${milestone.number}`, '-f', 'state=closed'])
  info(`✔ Milestone ${version} geschlossen`)
}
