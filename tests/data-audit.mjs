// Data-level verification for the lineage + id fix (runs against the real, read-only ~/.dsh).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { hostModule } from './host-module.mjs'

const mod = await import(await hostModule())
const home = path.join(os.homedir(), '.dsh')

const doc = mod.buildDoc()
const sessions = []
for (const w of doc.workspaces.concat(doc.unassigned || [])) {
  for (const s of w.sessionList) sessions.push({ ...s, ws: w.id || w.path, wsTitle: w.title })
}

// 1) every id must be a real persisted session (store directory name)
const storeIds = new Set()
const root = path.join(home, 'sessions')
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (/session\.(v\d+\.)?jsonl\.zstd$/.test(fs.readdirSync(full).join(','))) storeIds.add(e.name)
      else walk(full)
    }
  }
}
walk(root)

const fabricated = sessions.filter((s) => !storeIds.has(s.id))
const prefixSuspects = sessions.filter((s) => s.id.startsWith('session-') && !storeIds.has(s.id))
console.log('sessions in doc      :', sessions.length)
console.log('ids not in store     :', fabricated.length, fabricated.slice(0, 3).map((s) => s.id))
console.log('prefixed non-store   :', prefixSuspects.length, prefixSuspects.slice(0, 3).map((s) => s.id))

// 2) lineage coverage
const byId = new Map(sessions.map((s) => [s.id, s]))
const children = sessions.filter((s) => s.parentId)
const orphans = children.filter((s) => !byId.has(s.parentId))
const selfLinked = children.filter((s) => s.parentId === s.id)
console.log('children with parent :', children.length)
console.log('  parent missing     :', orphans.length, orphans.slice(0, 3).map((s) => s.id))
console.log('  self-linked        :', selfLinked.length)
console.log('  labelled           :', children.filter((s) => s.subagentLabel).length)
console.log('totals.rootSessions  :', doc.totals.rootSessions, '/ subagentSessions:', doc.totals.subagentSessions, '/ sessions:', doc.totals.sessions)

// 3) parents list their children (sample)
const parents = sessions.filter((s) => !s.parentId && sessions.some((c) => c.parentId === s.id))
console.log('parents with children:', parents.length)
for (const p of parents.slice(0, 2)) {
  const kids = sessions.filter((c) => c.parentId === p.id)
  console.log(`  ${p.wsTitle} | ${p.title.slice(0, 34)}  (${kids.length} kids)`)
  for (const k of kids.slice(0, 3)) console.log(`     ↳ ${k.subagentLabel || '(no label)'} :: ${k.title.slice(0, 30)}`)
}

// 4) workspace counters agree with their own session list
let mismatch = 0
for (const w of doc.workspaces.concat(doc.unassigned || [])) {
  const kids = w.sessionList.filter((s) => s.parentId).length
  if (w.subagents !== kids || w.rootSessions !== w.sessions - kids) mismatch++
}
console.log('workspace counter mismatches:', mismatch)

// 5) activity doc lineage
const act = await mod.buildActivity()
const actById = new Map(act.sessions.map((s) => [s.id, s]))
const actKids = act.sessions.filter((s) => s.parentId)
const actOrphans = actKids.filter((s) => !actById.has(s.parentId))
console.log('activity sessions    :', act.sessions.length, '| children:', actKids.length, '| parent missing:', actOrphans.length, '| reScanned:', act.reScanned)
const docIds = new Set(act.sessions.map((s) => s.id))
const missingInDoc = actKids.filter((s) => !docIds.has(s.id))
console.log('activity ids sample  :', act.sessions.slice(0, 2).map((s) => s.id))

// 6) day turns: minute ranges, prompt/provider coverage
let turnCount = 0
let badRange = 0
let withPrompt = 0
let withProvider = 0
const turnDays = new Set()
for (const s of act.sessions) {
  for (const [day, list] of Object.entries(s.turns || {})) {
    turnDays.add(day)
    for (const turn of list) {
      turnCount += 1
      if (!Array.isArray(turn) || turn.length < 6) {
        badRange += 1
        continue
      }
      if (!Number.isInteger(turn[0]) || !Number.isInteger(turn[1]) || turn[0] < 0 || turn[1] < turn[0] || turn[1] > 1440) badRange += 1
      if (turn[4]) withPrompt += 1
      if (turn[2]) withProvider += 1
    }
  }
}
console.log('turns                :', turnCount, '| days:', turnDays.size, '| bad ranges:', badRange)
console.log('  with prompt        :', withPrompt, '| with provider:', withProvider)
