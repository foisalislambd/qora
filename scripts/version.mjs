#!/usr/bin/env node
// Release helper for VERSION.md (the single source of truth for the release version).
//
//   node scripts/version.mjs read            print the version from VERSION.md
//   node scripts/version.mjs notes           print the release notes (VERSION.md body)
//   node scripts/version.mjs check           decide whether to release; writes GitHub outputs
//   node scripts/version.mjs sync [version]  set the version in every public package.json
//
// `check` releases only when VERSION.md is strictly greater than the latest v* git tag and not
// lower than the version of @qora/core on npm (so a half-finished release can be re-run).
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/

export function parseVersionFile(text) {
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)
  const i = lines.findIndex((l) => l.trim() !== '')
  if (i === -1) throw new Error('VERSION.md is empty')
  const version = lines[i]
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/^version\s*[:=]\s*/i, '')
    .replace(/^v/, '')
    .trim()
  if (!SEMVER.test(version)) throw new Error(`VERSION.md: "${version}" is not a valid semver version`)
  return {
    version,
    notes: lines
      .slice(i + 1)
      .join('\n')
      .trim(),
  }
}

export function compare(a, b) {
  const pa = SEMVER.exec(a)
  const pb = SEMVER.exec(b)
  for (let k = 1; k <= 3; k++) if (+pa[k] !== +pb[k]) return +pa[k] > +pb[k] ? 1 : -1
  const ra = pa[4]
  const rb = pb[4]
  if (ra === rb) return 0
  if (ra === undefined) return 1 // 1.0.0 > 1.0.0-rc.1
  if (rb === undefined) return -1
  const xa = ra.split('.')
  const xb = rb.split('.')
  for (let k = 0; k < Math.max(xa.length, xb.length); k++) {
    if (xa[k] === undefined) return -1
    if (xb[k] === undefined) return 1
    const na = /^\d+$/.test(xa[k])
    const nb = /^\d+$/.test(xb[k])
    if (na && nb && +xa[k] !== +xb[k]) return +xa[k] > +xb[k] ? 1 : -1
    if (na !== nb) return na ? -1 : 1
    if (!na && xa[k] !== xb[k]) return xa[k] > xb[k] ? 1 : -1
  }
  return 0
}

const readVersion = () => parseVersionFile(readFileSync(join(root, 'VERSION.md'), 'utf8'))

function sh(cmd, args) {
  try {
    return execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

function latestTag() {
  const tags = sh('git', ['tag', '--list', 'v*'])
    .split('\n')
    .map((t) => t.trim().replace(/^v/, ''))
    .filter((t) => SEMVER.test(t))
  return tags.sort(compare).at(-1) ?? null
}

function output(values) {
  for (const [k, v] of Object.entries(values)) console.log(`${k}=${v}`)
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      Object.entries(values)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(''),
    )
  }
}

function publicPackages() {
  return readdirSync(join(root, 'packages'))
    .map((d) => join(root, 'packages', d, 'package.json'))
    .filter((f) => statSync(f, { throwIfNoEntry: false }))
    .filter((f) => !JSON.parse(readFileSync(f, 'utf8')).private)
}

function main(cmd, arg) {
  if (cmd === 'read') console.log(readVersion().version)
  else if (cmd === 'notes') console.log(readVersion().notes)
  else if (cmd === 'check') {
    const { version } = readVersion()
    const tag = latestTag()
    const npm = sh('npm', ['view', '@qora/core', 'version']) || null
    const prerelease = version.includes('-')
    let release = true
    let reason = `VERSION.md ${version} > latest tag ${tag ?? '(none)'}`
    if (tag && compare(version, tag) <= 0) {
      release = false
      reason = `VERSION.md ${version} is not greater than the latest tag v${tag}; nothing to release`
    } else if (npm && compare(version, npm) < 0) {
      release = false
      reason = `VERSION.md ${version} is lower than @qora/core ${npm} on npm; nothing to release`
    }
    console.log(reason)
    output({ release, version, prerelease, 'dist-tag': prerelease ? 'next' : 'latest' })
  } else if (cmd === 'sync') {
    const version = arg ?? readVersion().version
    if (!SEMVER.test(version)) throw new Error(`"${version}" is not a valid semver version`)
    for (const file of publicPackages()) {
      const json = JSON.parse(readFileSync(file, 'utf8'))
      json.version = version
      // Internal deps use workspace:* (pnpm pack turns them into the exact version); pin any others.
      for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
        for (const dep of Object.keys(json[field] ?? {})) {
          if (dep.startsWith('@qora/') && !json[field][dep].startsWith('workspace:')) json[field][dep] = `^${version}`
        }
      }
      writeFileSync(file, JSON.stringify(json, null, 2) + '\n')
      console.log(`${json.name} -> ${version}`)
    }
  } else {
    console.error('usage: node scripts/version.mjs <read|notes|check|sync [version]>')
    process.exit(2)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(...process.argv.slice(2))
