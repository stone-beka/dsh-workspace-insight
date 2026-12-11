// Scanner: turn pairing, prompt filtering, provider capture, cross-midnight clip.
import { zstdCompressSync } from 'node:zlib'
import { hostModule } from './host-module.mjs'

const mod = await import(await hostModule())

let fail = 0
const check = (name, ok, extra) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' :: ' + extra}`) }

const at = (h, m, day = 11) => new Date(2026, 11, day, h, m, 0, 0).getTime()
const ev = (type, time, extra = {}) => JSON.stringify({ type, seq: 1, time, ...extra })

function frame(lines) {
  return zstdCompressSync(Buffer.from(lines.join('\n')))
}

const header = JSON.stringify({ type: 'session', version: 4, id: 'session-test', createdAt: at(9, 0), cwd: 'C:/demo' })

const lines = [
  header,
  // turn 1: 09:12 -> 09:40, provider opencode-go
  ev('turn/start', at(9, 12)),
  ev('user/message', at(9, 12), { data: { source: { kind: 'agent-instructions' }, content: [{ type: 'text', text: '<system-reminder>ignore me' }] } }),
  ev('user/message', at(9, 12), { data: { source: { kind: 'user' }, content: [{ type: 'text', text: '把月视图的计数改成顶层对话' }] } }),
  ev('request/header', at(9, 12), { data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' } } } }),
  ev('assistant/message', at(9, 20), { data: {} }),
  ev('turn/end', at(9, 40)),
  // turn 2: 10:05 -> no turn/end, falls back to the last event (10:22);
  // no request/header either, so it inherits turn 1's provider/model.
  ev('turn/start', at(10, 5)),
  ev('user/message', at(10, 5), { data: { source: { kind: 'user' }, content: [{ type: 'text', text: '再看一下时间轴的配色' }] } }),
  ev('tool/call', at(10, 22), { data: {} }),
  // turn 3: 23:50 -> next day 00:20, must clip at 24:00
  ev('turn/start', at(23, 50)),
  ev('user/message', at(23, 50), { data: { source: { kind: 'user' }, content: [{ type: 'text', text: '跨午夜的一轮' }] } }),
  ev('request/header', at(23, 51), { data: { header: { config: { provider: 'deepseek', model: 'deepseek-chat' } } } }),
]

// split across two zstd frames to prove state survives frame boundaries
const buf = Buffer.concat([frame(lines.slice(0, 8)), frame(lines.slice(8).concat([ev('turn/end', at(0, 20, 12))]))])
const out = mod.scanSessionFile(buf)
const d1 = out.turns['2026-12-11'] || []
const d2 = out.turns['2026-12-12'] || []

check('three turns on day 1', d1.length === 3, JSON.stringify(d1))
check('turn 1 window', d1[0] && d1[0][0] === 552 && d1[0][1] === 580, JSON.stringify(d1[0]))
check('turn 1 provider/model', d1[0] && d1[0][2] === 'opencode-go' && d1[0][3] === 'deepseek-v4.1-flash')
check('system injection is not the prompt', d1[0] && d1[0][4] === '把月视图的计数改成顶层对话', d1[0] && d1[0][4])
check('turn 2 falls back to last event', d1[1] && d1[1][1] === 622, JSON.stringify(d1[1]))
check('turn 2 inherits the session provider', d1[1] && d1[1][2] === 'opencode-go' && d1[1][3] === 'deepseek-v4.1-flash', JSON.stringify(d1[1]))
check('cross-midnight clipped at 1440', d1[2] && d1[2][0] === 1430 && d1[2][1] === 1440, JSON.stringify(d1[2]))
check('nothing spills into the next day', d2.length === 0, JSON.stringify(d2))

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
