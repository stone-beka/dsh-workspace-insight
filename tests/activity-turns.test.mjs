// buildActivity: turns reach the payload, v4 cache is ignored, v5 is written.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { hostModule } from './host-module.mjs'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wi-turns-'))
process.env.DSH_HOME = home
const mod = await import(await hostModule())

let fail = 0
const check = (name, ok, extra) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' :: ' + extra}`) }

const at = (h, m) => new Date(2026, 11, 11, h, m).getTime()
const ev = (type, time, extra = {}) => JSON.stringify({ type, seq: 1, time, ...extra })

const dir = path.join(home, 'sessions', 'C--demo', 'session-test')
fs.mkdirSync(dir, { recursive: true })
const lines = [
  JSON.stringify({ type: 'session', version: 4, id: 'session-test', createdAt: at(9, 0), cwd: 'C:/demo' }),
  ev('turn/start', at(9, 12)),
  ev('user/message', at(9, 12), { data: { source: { kind: 'user' }, content: [{ type: 'text', text: '第一轮的问题' }] } }),
  ev('request/header', at(9, 12), { data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' } } } }),
  ev('turn/end', at(9, 40)),
]
const frame = zstdCompressSync(Buffer.from(lines.join('\n')))
fs.writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), frame)

// a stale v4 cache must be ignored
fs.mkdirSync(path.join(home, 'cache', 'workspace-insight'), { recursive: true })
fs.writeFileSync(path.join(home, 'cache', 'workspace-insight', 'session-days.v4.json'), JSON.stringify({ version: 4, files: {} }))

const doc = await mod.buildActivity()
const session = doc.sessions.find((s) => s.id === 'session-test')
check('session present', Boolean(session), JSON.stringify(doc.sessions.map((s) => s.id)))
check('turns reach the payload', session && session.turns && session.turns['2026-12-11']?.length === 1, JSON.stringify(session?.turns))
check(
  'turn shape',
  session && JSON.stringify(session.turns['2026-12-11'][0]) === JSON.stringify([552, 580, 'opencode-go', 'deepseek-v4.1-flash', '第一轮的问题', 1]),
  JSON.stringify(session && session.turns['2026-12-11'][0]),
)

const cacheFile = path.join(home, 'cache', 'workspace-insight', 'session-days.v5.json')
check('v5 cache written', fs.existsSync(cacheFile), cacheFile)
if (fs.existsSync(cacheFile)) {
  const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
  check('cache version 5', cached.version === 5, String(cached.version))
  check('cache stores turns', Object.values(cached.files).some((f) => f.turns && f.turns['2026-12-11']), JSON.stringify(cached.files).slice(0, 200))
}

fs.rmSync(home, { recursive: true, force: true })
console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
