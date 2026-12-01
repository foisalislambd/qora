/**
 * ENSIP-15 name normalisation (https://docs.ens.domains/ensip/15), implemented from the
 * specification using the official spec.json data (compressed in ./data.ts).
 * Validated against the official ens-normalize test vectors.
 *
 * Import from `@qora/utils/ensip15` (kept out of the main entry because of the data size).
 */
import { DATA, UNICODE_VERSION } from './data.js'

export { UNICODE_VERSION }

type Group = { name: string; restricted: boolean; checkNsm: boolean; P: Set<number>; Q: Set<number> }
type Whole = { V: number[]; M: Map<number, Set<Group>> }

const FE0F = 0xfe0f
const UNIQUE = 1 as const

let MAPPED: Map<number, number[]>
let IGNORED: Set<number>
let CM: Set<number>
let NSM: Set<number>
let NSM_MAX: number
let FENCED: Map<number, string>
let GROUPS: Group[]
let WHOLE: Map<number, Whole | typeof UNIQUE>
let VALID: Set<number>
type Node = Map<number, Node> & { V?: number[] }
let EMOJI_ROOT: Node

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

function init() {
  if (MAPPED) return
  const dec = new Int8Array(128)
  for (let i = 0; i < 64; i++) dec[A.charCodeAt(i)] = i
  let pos = 0
  const u = (): number => {
    let n = 0
    let mul = 1
    for (;;) {
      const d = dec[DATA.charCodeAt(pos++)]!
      n += (d & 31) * mul
      if (!(d & 32)) return n
      mul *= 32
    }
  }
  const z = () => {
    const n = u()
    return n & 1 ? -(n + 1) / 2 : n / 2
  }
  const arr = (): number[] => {
    const out: number[] = []
    let prev = 0
    for (let r = u(); r > 0; r--) {
      const st = prev + u()
      const len = u() + 1
      for (let i = 0; i < len; i++) out.push(st + i)
      prev = st + len
    }
    return out
  }
  const str = () => {
    let s = ''
    for (let n = u(); n > 0; n--) s += String.fromCharCode(u())
    return s
  }

  MAPPED = new Map()
  let prev = 0
  for (let n = u(); n > 0; n--) {
    const cp = prev + u()
    prev = cp
    const vs: number[] = []
    for (let k = u(); k > 0; k--) vs.push(cp + z())
    MAPPED.set(cp, vs)
  }
  IGNORED = new Set(arr())
  CM = new Set(arr())
  NSM = new Set(arr())
  NSM_MAX = u()
  FENCED = new Map()
  for (let n = u(); n > 0; n--) FENCED.set(u(), str())
  GROUPS = []
  for (let n = u(); n > 0; n--) {
    const name = str()
    const flags = u()
    GROUPS.push({ name, restricted: !!(flags & 1), checkNsm: !(flags & 2), P: new Set(arr()), Q: new Set(arr()) })
  }
  const has = (g: Group, cp: number) => g.P.has(cp) || g.Q.has(cp)

  WHOLE = new Map()
  for (let n = u(); n > 0; n--) {
    const valid = arr()
    const confused = arr()
    const w: Whole = { V: [...valid, ...confused], M: new Map() }
    for (const cp of confused) WHOLE.set(cp, w)
  }
  // Precompute confusable extents (see ENSIP-15 "Wholes").
  for (const w of new Set([...WHOLE.values()] as Whole[])) {
    const recs: { G: Set<Group>; V: number[] }[] = []
    for (const cp of w.V) {
      const gs = GROUPS.filter((g) => has(g, cp))
      let rec = recs.find(({ G }) => gs.some((g) => G.has(g)))
      if (!rec) recs.push((rec = { G: new Set(), V: [] }))
      rec.V.push(cp)
      gs.forEach((g) => rec!.G.add(g))
    }
    const union = recs.flatMap((r) => [...r.G])
    for (const { G, V } of recs) {
      const complement = new Set(union.filter((g) => !G.has(g)))
      for (const cp of V) w.M.set(cp, complement)
    }
  }
  VALID = new Set()
  const multi = new Set<number>()
  for (const g of GROUPS)
    for (const s of [g.P, g.Q])
      for (const cp of s) {
        if (VALID.has(cp)) multi.add(cp)
        else VALID.add(cp)
      }
  for (const cp of VALID) if (!WHOLE.has(cp) && !multi.has(cp)) WHOLE.set(cp, UNIQUE)
  for (const cp of [...VALID]) for (const d of nfd([cp])) VALID.add(d)

  EMOJI_ROOT = new Map() as Node
  let last: number[] = []
  for (let n = u(); n > 0; n--) {
    const len = u()
    const e: number[] = []
    for (let i = 0; i < len; i++) e.push((last[i] ?? 0) + z())
    last = e
    let nodes: Node[] = [EMOJI_ROOT]
    for (const cp of e) {
      const next = nodes.map((node) => {
        let child = node.get(cp)
        if (!child) node.set(cp, (child = new Map() as Node))
        return child
      })
      if (cp === FE0F)
        nodes.push(...next) // FE0F is optional on input
      else nodes = next
    }
    for (const x of nodes) x.V = e
  }
}

const explode = (s: string): number[] => Array.from(s, (c) => c.codePointAt(0)!)
const implode = (cps: number[]): string => {
  let s = ''
  for (let i = 0; i < cps.length; i += 4096) s += String.fromCodePoint(...cps.slice(i, i + 4096))
  return s
}
const nfc = (cps: number[]) => explode(implode(cps).normalize('NFC'))
const nfd = (cps: number[]) => explode(implode(cps).normalize('NFD'))
const hex = (cp: number) => cp.toString(16).toUpperCase().padStart(2, '0')
const quote = (cp: number) => `"${implode([cp])}" {${hex(cp)}}`

export class EnsNormalizeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EnsNormalizeError'
  }
}

type Token = { emoji: boolean; cps: number[] }

function consumeEmoji(input: number[], i: number): { emoji: number[]; end: number } | undefined {
  let node: Node | undefined = EMOJI_ROOT
  let found: { emoji: number[]; end: number } | undefined
  for (let p = i; p < input.length; p++) {
    node = node.get(input[p]!)
    if (!node) break
    if (node.V) found = { emoji: node.V, end: p + 1 }
  }
  return found
}

function tokenize(input: number[]): Token[] {
  const out: Token[] = []
  let buf: number[] = []
  for (let i = 0; i < input.length;) {
    const e = consumeEmoji(input, i)
    if (e) {
      if (buf.length) {
        out.push({ emoji: false, cps: nfc(buf) })
        buf = []
      }
      out.push({ emoji: true, cps: e.emoji })
      i = e.end
      continue
    }
    const cp = input[i++]!
    if (VALID.has(cp)) buf.push(cp)
    else {
      const m = MAPPED.get(cp)
      if (m) buf.push(...m)
      else if (!IGNORED.has(cp)) throw new EnsNormalizeError(`disallowed character: ${quote(cp)}`)
    }
  }
  if (buf.length) out.push({ emoji: false, cps: nfc(buf) })
  return out
}

const has = (g: Group, cp: number) => g.P.has(cp) || g.Q.has(cp)

function checkFenced(cps: number[]) {
  let prev = FENCED.get(cps[0]!)
  if (prev) throw new EnsNormalizeError(`illegal placement: leading ${prev}`)
  let last = -1
  for (let i = 1; i < cps.length; i++) {
    const m = FENCED.get(cps[i]!)
    if (m) {
      if (last === i) throw new EnsNormalizeError(`illegal placement: ${prev} + ${m}`)
      last = i + 1
      prev = m
    }
  }
  if (last === cps.length) throw new EnsNormalizeError(`illegal placement: trailing ${prev}`)
}

function groupError(g: Group, cp: number) {
  const gg = GROUPS.find((x) => x.P.has(cp))
  return new EnsNormalizeError(`illegal mixture: ${g.name} + ${gg ? `${gg.name} ` : ''}${quote(cp)}`)
}

function determineGroup(unique: number[]): Group {
  let groups = GROUPS
  for (const cp of unique) {
    const gs = groups.filter((g) => has(g, cp))
    if (!gs.length) {
      if (!GROUPS.some((g) => has(g, cp))) throw new EnsNormalizeError(`disallowed character: ${quote(cp)}`)
      throw groupError(groups[0]!, cp)
    }
    groups = gs
    if (gs.length === 1) break
  }
  return groups[0]!
}

function checkGroup(g: Group, cps: number[]) {
  for (const cp of cps) if (!has(g, cp)) throw groupError(g, cp)
  if (!g.checkNsm) return
  const d = nfd(cps)
  for (let i = 1; i < d.length; i++) {
    if (!NSM.has(d[i]!)) continue
    let j = i + 1
    for (; j < d.length && NSM.has(d[j]!); j++) {
      for (let k = i; k < j; k++) if (d[k] === d[j]) throw new EnsNormalizeError(`duplicate non-spacing marks: ${quote(d[j]!)}`)
    }
    if (j - i > NSM_MAX) throw new EnsNormalizeError(`excessive non-spacing marks (${j - i}/${NSM_MAX})`)
    i = j
  }
}

function checkWhole(g: Group, unique: number[]) {
  let maker: Group[] | undefined
  const shared: number[] = []
  for (const cp of unique) {
    const w = WHOLE.get(cp)
    if (w === UNIQUE) return
    if (w) {
      const set = w.M.get(cp)!
      maker = maker ? maker.filter((x) => set.has(x)) : [...set]
      if (!maker.length) return
    } else shared.push(cp)
  }
  if (maker) for (const x of maker) if (shared.every((cp) => has(x, cp))) throw new EnsNormalizeError(`whole-script confusable: ${g.name}/${x.name}`)
}

export interface LabelInfo {
  input: number[]
  output?: number[]
  /** `ASCII`, `Emoji`, a script group name (e.g. `Latin`), or `Restricted[...]`. */
  type?: string
  error?: EnsNormalizeError
}

function processLabel(label: string, keepFe0f: boolean): LabelInfo {
  const input = explode(label)
  const info: LabelInfo = { input }
  try {
    const tokens = tokenize(input)
    if (!tokens.length) throw new EnsNormalizeError('empty label')
    const norm = tokens.flatMap((t) => (t.emoji && !keepFe0f ? t.cps.filter((c) => c !== FE0F) : t.cps))
    info.output = norm
    // underscore only at the start
    for (let i = norm.lastIndexOf(0x5f); i > 0;) if (norm[--i] !== 0x5f) throw new EnsNormalizeError('underscore allowed only at start')
    const emoji = tokens.length > 1 || tokens[0]!.emoji
    if (!emoji && norm.every((cp) => cp < 0x80)) {
      if (norm.length >= 4 && norm[2] === 0x2d && norm[3] === 0x2d) throw new EnsNormalizeError(`invalid label extension: "${implode(norm.slice(0, 4))}"`)
      info.type = 'ASCII'
      return info
    }
    const chars = tokens.flatMap((t) => (t.emoji ? [] : t.cps))
    if (!chars.length) {
      info.type = 'Emoji'
      return info
    }
    if (CM.has(norm[0]!)) throw new EnsNormalizeError('illegal placement: leading combining mark')
    for (let i = 1; i < tokens.length; i++) {
      const t = tokens[i]!
      if (!t.emoji && CM.has(t.cps[0]!)) throw new EnsNormalizeError('illegal placement: emoji + combining mark')
    }
    checkFenced(norm)
    const unique = [...new Set(chars)]
    const g = determineGroup(unique)
    checkGroup(g, chars)
    checkWhole(g, unique)
    info.type = g.restricted ? `Restricted[${g.name}]` : g.name
  } catch (e) {
    info.error = e as EnsNormalizeError
  }
  return info
}

/** Split + normalise every label (no throw); useful for showing per-label errors. */
export function ensSplit(name: string): LabelInfo[] {
  if (!name) return []
  init()
  return name.split('.').map((l) => processLabel(l, false))
}

function flatten(labels: LabelInfo[]): string {
  return labels
    .map(({ input, error, output }) => {
      if (error) throw labels.length === 1 ? error : new EnsNormalizeError(`Invalid label "${implode(input).slice(0, 63)}": ${error.message}`)
      return implode(output!)
    })
    .join('.')
}

/** ENSIP-15 normalise a name. Throws `EnsNormalizeError` if it cannot be normalised. */
export function ensNormalize(name: string): string {
  return flatten(ensSplit(name))
}

/** Normalised name with emoji presentation (FE0F) restored and Greek ξ fixed — for display only. */
export function ensBeautify(name: string): string {
  if (!name) return ''
  init()
  const labels = name.split('.').map((l) => processLabel(l, true))
  for (const l of labels) if (!l.error && l.type !== 'Greek' && l.output) l.output = l.output.map((cp) => (cp === 0x3be ? 0x39e : cp))
  return flatten(labels)
}

/** True if the name is already normalised. */
export function isNormalized(name: string): boolean {
  try {
    return ensNormalize(name) === name
  } catch {
    return false
  }
}
