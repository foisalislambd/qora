#!/usr/bin/env node
// Publishes every public workspace package in dependency order.
//
//   node scripts/publish.mjs [--registry <url>] [--scope @name] [--provenance] [--tag <dist-tag>] [--dry-run]
//
// Each package is packed with `pnpm pack` (which turns workspace:* into real versions) and the
// tarball is published with the npm CLI, so npm Trusted Publishing (OIDC) and provenance work.
// --scope rewrites "@qora/" to the given scope in package.json, dist and README (GitHub Packages
// requires the repository owner's scope). Versions already on the registry are skipped.
// Prints "New tag: <name>@<version>" lines, which changesets/action uses to create git tags.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const flag = (name) => args.includes(name)
const registry = opt('--registry') ?? 'https://registry.npmjs.org/'
const scope = opt('--scope')
const tag = opt('--tag') ?? 'latest'
const provenance = flag('--provenance')
const dryRun = flag('--dry-run')

const root = resolve(import.meta.dirname, '..')
const run = (cmd, argv, cwd = root, inherit = false) =>
  execFileSync(cmd, argv, { cwd, encoding: 'utf8', stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'] })

// Discover public packages and sort them topologically by internal dependencies.
const pkgs = readdirSync(join(root, 'packages'))
  .map((d) => join(root, 'packages', d))
  .filter((d) => statSync(join(d, 'package.json'), { throwIfNoEntry: false }))
  .map((dir) => ({ dir, json: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) }))
  .filter((p) => !p.json.private)
const byName = new Map(pkgs.map((p) => [p.json.name, p]))
const ordered = []
const seen = new Set()
const visit = (p) => {
  if (seen.has(p.json.name)) return
  seen.add(p.json.name)
  const deps = { ...p.json.dependencies, ...p.json.peerDependencies, ...p.json.optionalDependencies }
  for (const d of Object.keys(deps)) if (byName.has(d)) visit(byName.get(d))
  ordered.push(p)
}
pkgs.forEach(visit)

const rename = (s) => (scope ? s.replaceAll('@qora/', `${scope}/`) : s)
const textFile = /\.(js|mjs|cjs|ts|mts|cts|map|json|md)$/

function rewriteTree(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) rewriteTree(p)
    else if (textFile.test(entry.name)) {
      const s = readFileSync(p, 'utf8')
      const r = rename(s)
      if (r !== s) writeFileSync(p, r)
    }
  }
}

function published(name, version) {
  try {
    run('npm', ['view', `${name}@${version}`, 'version', '--registry', registry])
    return true
  } catch {
    return false
  }
}

for (const { dir, json } of ordered) {
  const name = rename(json.name)
  const version = json.version
  if (published(name, version)) {
    console.log(`skip ${name}@${version} (already on ${registry})`)
    continue
  }
  const out = mkdtempSync(join(tmpdir(), 'qora-pack-'))
  run('pnpm', ['pack', '--pack-destination', out], dir)
  const tgz = join(
    out,
    readdirSync(out).find((f) => f.endsWith('.tgz')),
  )
  let target = tgz
  if (scope) {
    run('tar', ['-xzf', tgz, '-C', out])
    target = join(out, 'package')
    rewriteTree(target)
    const pj = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8'))
    delete pj.publishConfig
    writeFileSync(join(target, 'package.json'), JSON.stringify(pj, null, 2) + '\n')
  }
  const npmArgs = ['publish', target, '--registry', registry, '--tag', tag, '--access', 'public']
  npmArgs.push(provenance ? '--provenance' : '--provenance=false')
  if (dryRun) npmArgs.push('--dry-run')
  try {
    run('npm', npmArgs, root, true)
    console.log(`New tag: ${name}@${version}`)
  } catch {
    // Stop at the first failure: later packages depend on earlier ones.
    console.error(`FAILED ${name}@${version}; stopping`)
    process.exit(1)
  }
}
