# 日回顾视图 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增「日回顾」视图：左侧纵向 0–24 点时间轴，第一行工作区表头，每列用工作区身份色铺淡底，列内每一轮对话画一段（提问 → 本轮结束），段颜色 = provider，段上竖排提问前几个字。

**Architecture:** Host 在既有会话日志扫描里多解析 `turn/start` / `turn/end` / `user/message` / `request/header`，按「会话 × 天」写入日索引缓存 v5；activity 路由把 `turns` 带给浏览器。Client 新增一个纯函数层（列、车道、标签、provider 颜色）和一个 `DayView` 组件，复用现有的根对话去重、工作区颜色、`useJson`、`openSession`。

**Tech Stack:** Node ≥ 20（ESM，无构建步骤）、`node:zlib` 的 zstd、React 由 DSH 注入（`h()`）、现有 `tests/*.test.mjs` 的 vm 渲染脚手架。

## Global Constraints

- 不改任何依赖，不引入构建步骤；`client.js` 与 `index.js` 仍是单文件。
- 所有面向用户的文案中文优先，同时补 `EN` 字典。
- 不用 `localStorage`；设置只走 Host 的 prefs 路由。
- 会话日志是多帧 zstd：逐帧解压，**绝不**对整份文件一次性解压。
- 子代理会话不单独成列/成段，只能折进主对话。
- 提交用英文 conventional commit（`feat:` / `test:` / `docs:`）。
- 不提交 `promo/`、`docs/launch/promo*`、本机绝对路径。
- 版本目标 `0.3.0`；`engines.dsh` 的缺失是既有问题，本计划不处理。

---

## File Structure

| 文件 | 责任 |
|---|---|
| `index.js` | 新增轮次扫描、缓存 v5、activity 路由字段、prefs 白名单 |
| `client.js` | 新增纯函数（列/车道/标签/颜色）与 `DayView`，接 tab、默认视图下拉、语言字典 |
| `tests/host-module.mjs` | 额外导出 `scanSessionFile` 供数据层测试 |
| `tests/turns-scan.test.mjs` | 新：扫描器单测（多帧 zstd fixture） |
| `tests/activity-turns.test.mjs` | 新：`buildActivity` 集成测试（临时 DSH_HOME + v4 缓存被忽略） |
| `tests/day-helpers.test.mjs` | 新：列 / 车道 / 标签 / 颜色的纯函数测试 |
| `tests/dayview.test.mjs` | 新：`DayView` 渲染测试（列、段、空日期、并行车道） |
| `tests/prefs-host.test.mjs` | 改：`day` 成为合法默认视图 |
| `tests/run.mjs` | 改：加入三个新 suite |
| `tests/data-audit.mjs` | 改：校验 turns 的分钟范围 |
| `README.md` / `README_EN.md` / `CHANGELOG.md` / `docs/DEV.md` / `package.json` | 文档与版本 |

---

### Task 1: Host 扫描器提取「每轮」

**Files:**
- Modify: `index.js:371-450`（`scanSessionFile` 及附近 helper）
- Modify: `tests/host-module.mjs:20`
- Test: `tests/turns-scan.test.mjs`（新建）

**Interfaces:**
- Consumes: 日志事件 `turn/start`、`turn/end`、`user/message`、`request/header`，每行都带 `"time":<13 位毫秒>`。
- Produces: `scanSessionFile(buf)` 的返回值新增 `turns`：
  `{ [day: 'YYYY-MM-DD']: Array<[startMin, endMin, provider, model, prompt, variants]> }`，
  `startMin/endMin` 是当地 0..1440 的整数，`prompt` 截 80 字，`variants` 是本轮内不同 `provider|model` 的数量。

- [ ] **Step 1: 写失败的测试**

新建 `tests/turns-scan.test.mjs`：

```js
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
  // turn 2: 10:05 -> no turn/end, falls back to the last event (10:22)
  ev('turn/start', at(10, 5)),
  ev('user/message', at(10, 5), { data: { source: { kind: 'user' }, content: [{ type: 'text', text: '再看一下时间轴的配色' }] } }),
  ev('request/header', at(10, 6), { data: { header: { config: { provider: 'opencode', model: 'glm-5.3-flash' } } } }),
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
check('cross-midnight clipped at 1440', d1[2] && d1[2][0] === 1430 && d1[2][1] === 1440, JSON.stringify(d1[2]))
check('nothing spills into the next day', d2.length === 0, JSON.stringify(d2))

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/turns-scan.test.mjs`
Expected: FAIL，`mod.scanSessionFile is not a function`（host-module 还没导出）。

- [ ] **Step 3: 导出扫描器并在 `index.js` 实现**

把 `tests/host-module.mjs` 第 20 行改成：

```js
    source + '\nexport { buildDoc, buildActivity, readSessions, servePrefs, readPrefs, writePrefs, scanSessionFile }\n',
```

在 `index.js` 的 `localDay`（约 375 行）下面加：

```js
const MAX_TURNS_PER_DAY = 300

function localMinutes(ms) {
  const d = new Date(ms)
  return d.getHours() * 60 + d.getMinutes()
}

/** 只认真正的用户输入：系统注入的 user/message 必须排除。 */
function promptOf(line) {
  let doc
  try {
    doc = JSON.parse(line)
  } catch {
    return ''
  }
  const data = doc && doc.data
  if (!data || !data.source || data.source.kind !== 'user') return ''
  const parts = Array.isArray(data.content) ? data.content : []
  const text = parts
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join(' ')
  return text.replace(/\s+/g, ' ').trim().slice(0, 80)
}
```

把 `scanSessionFile`（约 400–450 行）整体替换为：保留原来的帧遍历、`days`、`title`、`header` 逻辑，加轮次状态机；**注意**：不要对整份文件解压，仍是一帧一帧来。

```js
function scanSessionFile(buf) {
  const offsets = []
  let i = 0
  while ((i = buf.indexOf(ZSTD_MAGIC, i)) !== -1) {
    offsets.push(i)
    i += 4
  }
  const days = new Set()
  const errors = []
  const turnsByDay = {}
  let header
  let title
  let open = null
  let maxTime = 0

  const closeTurn = (endMs) => {
    if (!open) return
    const startDay = localDay(open.startMs)
    const end = Math.max(open.startMs, endMs || open.lastMs || open.startMs)
    const endDay = localDay(end)
    const startMin = localMinutes(open.startMs)
    const endMin = endDay === startDay ? Math.max(startMin, localMinutes(end)) : 1440
    const list = turnsByDay[startDay] || (turnsByDay[startDay] = [])
    if (list.length < MAX_TURNS_PER_DAY) {
      list.push([
        startMin,
        Math.min(1440, endMin),
        open.provider || '',
        open.model || '',
        open.prompt || '',
        open.variants.size,
      ])
    }
    open = null
  }

  for (let k = 0; k < offsets.length; k++) {
    const start = offsets[k]
    let decoded
    for (let n = k + 1; n <= Math.min(offsets.length, k + 3); n++) {
      const end = n < offsets.length ? offsets[n] : buf.length
      try {
        decoded = decompressFrame(buf.subarray(start, end))
        break
      } catch (error) {
        if (errors.length < 3) errors.push(String(error && error.message ? error.message : error))
      }
    }
    if (decoded === undefined) continue
    const text = decoded
    for (const m of text.matchAll(/"time"\s*:\s*(\d{13})/g)) {
      const t = Number(m[1])
      days.add(localDay(t))
      if (t > maxTime) maxTime = t
    }
    for (const line of text.split('\n')) {
      if (!line || line.indexOf('"type":"') === -1) continue
      const tm = /"time":(\d{13})/.exec(line)
      const time = tm ? Number(tm[1]) : 0
      const type = /"type":"([^"]+)"/.exec(line)
      const kind = type ? type[1] : ''
      if (kind === 'turn/start') {
        closeTurn(0)
        open = { startMs: time, lastMs: time, prompt: '', provider: '', model: '', variants: new Set() }
        continue
      }
      if (open && time > open.lastMs) open.lastMs = time
      if (kind === 'turn/end') {
        closeTurn(time)
      } else if (kind === 'user/message') {
        if (open && !open.prompt) {
          const prompt = promptOf(line)
          if (prompt) open.prompt = prompt
        }
      } else if (kind === 'request/header') {
        if (open) {
          const m = /"config":\{"provider":"([^"]+)","model":"([^"]+)"/.exec(line)
          if (m) {
            open.variants.add(m[1] + '|' + m[2])
            if (!open.provider) {
              open.provider = m[1]
              open.model = m[2]
            }
          }
        }
      }
    }
    if (!title && text.indexOf('"type":"session/title"') !== -1) {
      const tm = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text)
      if (tm) {
        try {
          title = JSON.parse('"' + tm[1] + '"')
        } catch {
          /* keep an empty title */
        }
      }
    }
    if (!header) {
      const hm = /^\{"type":"session".*?\}/.exec(text)
      if (hm) {
        try {
          header = JSON.parse(hm[0])
        } catch {
          /* header stays undefined */
        }
      }
    }
  }
  closeTurn(maxTime)
  return { header, days: [...days].sort(), title: title || '', errors, turns: turnsByDay }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/turns-scan.test.mjs`
Expected: 7 条全 PASS，最后 `ALL PASS`。

- [ ] **Step 5: Commit**

```bash
git add index.js tests/host-module.mjs tests/turns-scan.test.mjs
git commit -m "feat(host): parse per-turn windows, prompts and providers from session logs"
```

---

### Task 2: 缓存 v5 + activity 路由 + prefs 白名单

**Files:**
- Modify: `index.js:467-485`（缓存路径/版本）、`index.js:487-618`（`buildActivity`）、`index.js:697`（TABS）
- Test: `tests/activity-turns.test.mjs`（新建）
- Test: `tests/prefs-host.test.mjs:57`

**Interfaces:**
- Consumes: Task 1 的 `scanSessionFile(...).turns`。
- Produces: `buildActivity()` 的 `sessions[]` 每项多一个 `turns` 字段，形状同 Task 1；缓存文件名 `session-days.v5.json`，`{ version: 5, files: { [path]: { …, turns } } }`。

- [ ] **Step 1: 写失败的测试**

新建 `tests/activity-turns.test.mjs`：

```js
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
check('turn shape', session && JSON.stringify(session.turns['2026-12-11'][0]) === JSON.stringify([552, 580, 'opencode-go', 'deepseek-v4.1-flash', '第一轮的问题', 1]), JSON.stringify(session.turns['2026-12-11'][0]))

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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/activity-turns.test.mjs`
Expected: FAIL —— `turns reach the payload` 失败（`session.turns` 为 undefined），v5 缓存不存在。

- [ ] **Step 3: 实现**

`index.js` 的 `activityCachePath` 改成：

```js
function activityCachePath(home) {
  return path.join(home, 'cache', 'workspace-insight', 'session-days.v5.json')
}
```

`loadActivityCache` 版本判断改成 `doc.version === 5`，兜底 `{ version: 5, files: {} }`。

`buildActivity` 里 `entry` 新增 `turns: scanned.turns`；`saveActivityCache(home, { version: 5, files: scanCache })`；`sessionDays.set(...)` 里加 `turns: entry.turns || {}`；`sessionList` 每项加 `turns: v.turns || {}`。

`TABS` 改成：

```js
const TABS = new Set(['overview', 'month', 'timeline', 'day'])
```

- [ ] **Step 4: 更新 prefs 测试并跑**

`tests/prefs-host.test.mjs` 在「POST a valid tab」后面加：

```js
r = await call('POST', { defaultTab: 'day' })
check('POST accepts the day tab', r.status === 200 && r.body.defaultTab === 'day')
r = await call('POST', { defaultTab: 'month' })
check('POST switches back to month', r.status === 200 && r.body.defaultTab === 'month')
```

Run: `node tests/activity-turns.test.mjs && node tests/prefs-host.test.mjs`
Expected: 两个都 `ALL PASS`。

- [ ] **Step 5: Commit**

```bash
git add index.js tests/activity-turns.test.mjs tests/prefs-host.test.mjs
git commit -m "feat(host): cache v5 turns and expose them on the activity route"
```

---

### Task 3: Client 纯函数（列 / 车道 / 标签 / 颜色）

**Files:**
- Modify: `client.js`（加在 `rootCount` 之后、`useJson` 之前，约 383 行）
- Test: `tests/day-helpers.test.mjs`（新建）

**Interfaces:**
- `providerColor(provider: string): string` —— 固定 HSL。
- `minuteLabel(min: number): string` —— `'09:12'`。
- `labelChars(heightPx: number): number` —— `Math.floor((heightPx - 6) / 11)`，最小 0。
- `assignLanes(turns)` —— 返回 `{ items, laneCount }`，`items[i].lane` 从 0 开始。
- `dayColumns(activity, day, opts, t)` —— 返回 `{ columns, totals }`：
  ```js
  // columns: [{ id, title, color, turns: [{ a, b, provider, model, prompt, convId, convTitle, lane, archived }], laneCount }]
  // totals: { turns, conversations, workspaces }
  ```

- [ ] **Step 1: 写失败的测试**

新建 `tests/day-helpers.test.mjs`（沿用 `monthview.test.mjs` 的 vm 脚手架前 44 行，把注入改掉）：

```js
import fs from 'node:fs'
import vm from 'node:vm'

const path = new URL('../client.js', import.meta.url)
let src = fs.readFileSync(path, 'utf8')
src = src.replace(
  /(\s*)return \{\r?\n(\s*)inject: \['slots'/,
  (m, lead, inner) => `${lead}globalThis.__parts = { providerColor, minuteLabel, labelChars, assignLanes, dayColumns }\n${lead}return {\n${inner}inject: ['slots'`,
)
if (!src.includes('globalThis.__parts')) throw new Error('injection point not found')

let captured = null
const window = { __ModuleLoader__: { load: (d) => { captured = d } }, innerWidth: 1440, innerHeight: 900 }
const React = { createElement: () => null }
const sandbox = { window, console, setTimeout, clearTimeout, Date, Math, JSON, Map, Set, Number, String, Array, Object, fetch: () => new Promise(() => {}) }
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(src, sandbox, { filename: 'client.js' })
const mod = captured.factory((n) => { if (n === 'react') return React; throw new Error('require ' + n) })
const ctx = {
  slots: { inject: (n, fn) => fn(), register: () => ({ dispose() {} }) },
  locale: { register() {}, bind: () => (k) => k },
  uiWorkspace: {},
  get: () => undefined,
  effect: (fn) => fn(),
}
mod.apply(ctx)
const H = sandbox.__parts

let fail = 0
const check = (name, ok, extra) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' :: ' + extra}`) }

const activity = {
  generatedAt: Date.now(),
  warnings: [],
  workspaces: [
    { id: 'w1', title: '工作区洞察', path: 'C:/demo', exists: true, createdAt: null, newestSessionAt: 1 },
    { id: 'w2', title: 'qqbot', path: 'C:/qq', exists: true, createdAt: null, newestSessionAt: 2 },
  ],
  sessions: [
    { id: 'session-a', title: '对话 A', workspaceId: 'w1', cwd: 'C:/demo', days: ['2026-12-11'], parentId: null,
      turns: { '2026-12-11': [[552, 580, 'opencode-go', 'deepseek-v4.1-flash', '把月视图的计数改成顶层对话', 1]] } },
    { id: 'session-b', title: '对话 B', workspaceId: 'w1', cwd: 'C:/demo', days: ['2026-12-11'], parentId: null,
      turns: { '2026-12-11': [[845, 888, 'opencode', 'glm-5.3-flash', '日回顾的段上要显示提问', 1]] } },
    { id: 'session-c', title: '子代理', workspaceId: 'w1', cwd: 'C:/demo', days: ['2026-12-11'], parentId: 'session-a',
      turns: { '2026-12-11': [[560, 590, 'opencode-go', 'deepseek-v4.1-flash', '子代理不该出现', 1]] } },
  ],
  records: [
    { d: '2026-12-11', w: 'w1', s: 'session-a' },
    { d: '2026-12-11', w: 'w1', s: 'session-b' },
  ],
  range: { from: '2026-12-11', to: '2026-12-11' },
}

check('minuteLabel pads', H.minuteLabel(552) === '09:12', H.minuteLabel(552))
check('labelChars grows', H.labelChars(100) === 8 && H.labelChars(10) === 0, H.labelChars(100) + '/' + H.labelChars(10))
check('providerColor stable', H.providerColor('opencode-go') === H.providerColor('opencode-go'))
check('providerColor differs', H.providerColor('opencode-go') !== H.providerColor('opencode'))
check('unknown provider is grey', H.providerColor('') === '#9ca3af')

const lanes = H.assignLanes([{ a: 10, b: 30 }, { a: 20, b: 40 }])
check('overlaps get separate lanes', lanes.laneCount === 2 && lanes.items[1].lane === 1, JSON.stringify(lanes))
const capped = H.assignLanes([{ a: 10, b: 40 }, { a: 12, b: 40 }, { a: 14, b: 40 }, { a: 16, b: 40 }])
check('lanes cap at 3', capped.laneCount === 3 && capped.items[3].lane === 2, JSON.stringify(capped))

const model = H.dayColumns(activity, '2026-12-11', {})
check('one column per workspace', model.columns.length === 1 && model.columns[0].id === 'w1', JSON.stringify(model.columns.map((c) => c.id)))
check('subagent turns are dropped', model.columns[0].turns.length === 2, String(model.columns[0].turns.length))
check('turns carry prompt + provider', model.columns[0].turns[0].prompt === '把月视图的计数改成顶层对话', JSON.stringify(model.columns[0].turns[0]))
check('totals count conversations', model.totals.conversations === 2 && model.totals.turns === 2, JSON.stringify(model.totals))
const empty = H.dayColumns(activity, '2026-12-10', {})
check('empty day has no columns', empty.columns.length === 0 && empty.totals.turns === 0, JSON.stringify(empty))

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/day-helpers.test.mjs`
Expected: FAIL —— 注入点找不到，或 `providerColor is not defined`。

- [ ] **Step 3: 实现**

在 `client.js` 的 `rootCount`（约 378–383 行）后面加：

```js
    // 日回顾：provider 固定颜色（跨天稳定），和工作区身份色分开用。
    function providerColor(provider) {
      if (!provider) return '#9ca3af'
      let sum = 0
      for (let i = 0; i < provider.length; i++) sum = (sum * 31 + provider.charCodeAt(i)) >>> 0
      return 'hsl(' + (sum % 360) + ', 62%, 55%)'
    }

    function minuteLabel(min) {
      return pad2(Math.floor(min / 60)) + ':' + pad2(min % 60)
    }

    function labelChars(heightPx) {
      return Math.max(0, Math.floor((heightPx - 6) / 11))
    }

    /** 同一工作区的并行轮次分道：最多 3 道，第 4 条起并入最右道。 */
    function assignLanes(turns) {
      const sorted = [...turns].sort((x, y) => x.a - y.a || x.b - y.b)
      const ends = []
      const items = sorted.map((turn) => {
        let lane = 0
        while (lane < ends.length && ends[lane] > turn.a) lane++
        if (lane > 2) lane = 2
        ends[lane] = turn.b
        return { ...turn, lane }
      })
      return { items, laneCount: Math.max(1, Math.min(3, ends.length)) }
    }

    /**
     * 日回顾的数据整形：列 = 当天有活动的工作区，列内 = 顶层对话的轮次。
     * 子代理轮次丢弃（父轮的 turn/end 已经覆盖）；工区顺序按当天首次提问。
     */
    function dayColumns(activity, day, opts = {}, t = (k) => k) {
      const sessions = activity.sessions || []
      const root = rootResolver(sessions)
      const wsTitle = new Map((activity.workspaces || []).map((w) => [w.id, w.title]))
      const colors = columnColorsFor(activity, Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))))
      const byWs = new Map()
      const conversations = new Set()
      let turnTotal = 0

      for (const session of sessions) {
        const turns = session.turns && session.turns[day]
        if (!turns || turns.length === 0) continue
        if (root(session.id) !== session.id) continue // 子代理不单独成段
        const wsId = session.workspaceId || '__unassigned__'
        let bucket = byWs.get(wsId)
        if (!bucket) {
          bucket = { id: wsId, title: wsTitle.get(wsId) || (wsId === '__unassigned__' ? t('unassigned') : wsId), color: colors.get(wsId) || '#94a3b8', turns: [] }
          byWs.set(wsId, bucket)
        }
        for (const [a, b, provider, model, prompt, variants] of turns) {
          bucket.turns.push({ a, b, provider, model, prompt, convId: session.id, convTitle: session.title || session.id, variants: variants || 0 })
          conversations.add(session.id)
          turnTotal += 1
        }
      }

      const columns = [...byWs.values()]
        .map((col) => {
          const { items, laneCount } = assignLanes(col.turns)
          return { ...col, turns: items, laneCount }
        })
        .sort((x, y) => (x.turns[0]?.a ?? 9999) - (y.turns[0]?.a ?? 9999) || String(x.title).localeCompare(String(y.title)))

      if (opts.showAll) {
        for (const w of activity.workspaces || []) {
          if (byWs.has(w.id)) continue
          columns.push({ id: w.id, title: w.title, color: colors.get(w.id) || '#94a3b8', turns: [], laneCount: 1 })
        }
      }

      return { columns, totals: { turns: turnTotal, conversations: conversations.size, workspaces: [...byWs.keys()].length } }
    }
```

注意：`dayColumns` 里用了 `t('unassigned')`，函数签名改成 `dayColumns(activity, day, opts = {}, t = (k) => k)`；组件里传 `t`，测试里不传也不影响。

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/day-helpers.test.mjs`
Expected: `ALL PASS`。

- [ ] **Step 5: Commit**

```bash
git add client.js tests/day-helpers.test.mjs
git commit -m "feat(client): day view helpers for columns, lanes and labels"
```

---

### Task 4: `DayView` 组件与接线

**Files:**
- Modify: `client.js`（ZH/EN 字典约 25–246 行；`App` 的 tabs 约 3029–3038 行、默认视图下拉约 3114–3117 行、渲染分支约 3210–3230 行；`DayView` 放在 `Timeline` 之后）
- Test: `tests/dayview.test.mjs`（新建）

**Interfaces:**
- Consumes: Task 2 的 `activity.sessions[].turns`；Task 3 的 `providerColor` / `dayColumns` / `minuteLabel` / `labelChars`。
- Produces: `DayView({ activity, t, act, busy, compact })`；tab id `'day'`。

- [ ] **Step 1: 写失败的测试**

新建 `tests/dayview.test.mjs`：把 `monthview.test.mjs` 前 44 行原样复制，注入改成 `{ DayView }`，然后：

```js
const { DayView } = parts
const day = '2026-12-11'
const activity = {
  generatedAt: Date.now(), warnings: [],
  workspaces: [
    { id: 'w1', title: '工作区洞察', path: 'C:/demo', exists: true, createdAt: null, newestSessionAt: 1 },
    { id: 'w2', title: 'qqbot', path: 'C:/qq', exists: true, createdAt: null, newestSessionAt: 2 },
  ],
  sessions: [
    { id: 'session-a', title: '对话 A', workspaceId: 'w1', cwd: 'C:/demo', days: [day], parentId: null,
      turns: { [day]: [[552, 580, 'opencode-go', 'm1', '把月视图的计数改成顶层对话', 1], [845, 888, 'opencode', 'm2', '日回顾的段上要显示提问', 1]] } },
    { id: 'session-b', title: '对话 B', workspaceId: 'w2', cwd: 'C:/qq', days: [day], parentId: null,
      turns: { [day]: [[370, 374, 'deepseek', 'm3', '检查昨晚的定时任务', 1]] } },
  ],
  records: [{ d: day, w: 'w1', s: 'session-a' }, { d: day, w: 'w2', s: 'session-b' }],
  range: { from: day, to: day },
}
const collect = (node, out = []) => {
  if (node === null || node === undefined) return out
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
  if (Array.isArray(node)) { node.forEach((c) => collect(c, out)); return out }
  if (node.children) node.children.forEach((c) => collect(c, out))
  return out
}
const renderDay = (props) => {
  hookState = []
  hookIndex = 0
  return render({ type: DayView, props: { activity, t: (k) => k, act: () => {}, busy: null, compact: false, ...props }, children: [] })
}

let tree = renderDay({ initialDay: day })
let text = collect(tree).join(' | ')
check('both workspaces get a column', text.includes('工作区洞察') && text.includes('qqbot'), text.slice(0, 200))
check('turn prompts are listed', text.includes('把月视图的计数改成顶层对话'), text.slice(0, 300))
check('the short turn is still a segment', (() => {
  let n = 0
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    if (node.props && node.props['data-seg']) n++
    if (node.children) node.children.forEach(walk)
  }
  walk(tree)
  return n === 3
})(), 'expected 3 segments')

// empty day: date input is there, plus the empty hint
tree = renderDay({ initialDay: '2026-12-10' })
text = collect(tree).join(' | ')
check('empty day says so', text.includes('dayEmpty'), text.slice(0, 200))
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/dayview.test.mjs`
Expected: FAIL —— 注入点找不到 `DayView`。

- [ ] **Step 3: 实现组件 + 接线**

在 `client.js` 的 `Timeline` 组件之后（约 2900 行）加：

```js
    const DAY_H = 960

    function DayView({ activity, t, act, busy, compact, initialDay }) {
      const [day, setDay] = useState(initialDay || dayKeyOf(new Date()))
      const [showAll, setShowAll] = useState(false)
      const [peek, setPeek] = useState(null)
      const model = useMemo(() => dayColumns(activity, day, { showAll }, t), [activity, day, showAll, t])
      const height = compact ? 520 : DAY_H
      const shiftDay = (delta) => {
        const d = parseDay(day)
        d.setDate(d.getDate() + delta)
        setDay(dayKeyOf(d))
      }
      const pct = (min) => (min / 1440) * 100
      const now = new Date()
      const nowMin = now.getHours() * 60 + now.getMinutes()

      const head = h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        h('button', { style: btnStyle(true), onClick: () => shiftDay(-1), title: t('prevDay') }, '‹'),
        h('button', { style: btnStyle(true), onClick: () => setDay(dayKeyOf(new Date())) }, t('today')),
        h('button', { style: btnStyle(true), onClick: () => shiftDay(1), title: t('nextDay') }, '›'),
        h('input', {
          type: 'date',
          value: day,
          onChange: (event) => { if (event.target.value) setDay(event.target.value) },
          style: { fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid ' + COLOR.borderStrong, background: 'transparent', color: COLOR.text },
        }),
        h('label', { style: { marginLeft: 'auto', fontSize: 11.5, color: COLOR.dim, display: 'inline-flex', gap: 6, alignItems: 'center' } },
          t('showAllWs'),
          h('input', { type: 'checkbox', checked: showAll, onChange: (event) => setShowAll(event.target.checked) }),
        ),
      )

      const activeMinutes = model.columns.reduce(
        (sum, col) => sum + col.turns.reduce((s, turn) => s + Math.max(0, turn.b - turn.a), 0),
        0,
      )
      const providers = [...new Set(model.columns.flatMap((col) => col.turns.map((turn) => turn.provider || '')))]
      const cards = h(
        'div',
        { style: { display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' } },
        h(StatCard, { label: t('dayConversations'), value: model.totals.conversations }),
        h(StatCard, { label: t('dayTurns'), value: model.totals.turns }),
        h(StatCard, { label: t('dayWorkspaces'), value: model.totals.workspaces }),
        h(StatCard, { label: t('dayActiveTime'), value: Math.floor(activeMinutes / 60) + 'h ' + (activeMinutes % 60) + 'm' }),
      )

      const legend = h(
        'div',
        { style: { display: 'flex', gap: 14, marginTop: 10, fontSize: 11.5, color: COLOR.dim, flexWrap: 'wrap' } },
        providers.map((provider) =>
          h('span', { key: provider || 'unknown' },
            h('span', { style: { display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: providerColor(provider), marginRight: 5 } }),
            provider || t('unknownProvider'),
          ),
        ),
        h('span', { style: { color: COLOR.dim } }, t('providerHint')),
      )

      const axis = h(
        'div',
        { style: { width: 54, flex: 'none', borderRight: '1px solid ' + COLOR.border, position: 'relative', background: COLOR.layer1 } },
        [0, 3, 6, 9, 12, 15, 18, 21, 24].map((hh) =>
          h('div', { key: hh, style: { position: 'absolute', top: (hh / 24) * height, right: 8, transform: hh === 24 ? 'translateY(-100%)' : 'none', fontSize: 10, color: COLOR.dim } }, pad2(hh) + ':00'),
        ),
      )

      const grid = h(
        'div',
        { style: { flex: 1, display: 'flex', position: 'relative' } },
        model.columns.map((col) =>
          h('div', {
            key: col.id,
            style: { flex: 1, minWidth: 72, position: 'relative', borderRight: '1px solid ' + COLOR.border, background: 'color-mix(in srgb, ' + col.color + ' 5%, transparent)' },
          },
            col.turns.map((turn, index) => {
              const segH = Math.max(2, ((turn.b - turn.a) / 1440) * height)
              const lanes = col.laneCount || 1
              const width = (100 - 8) / lanes
              const chars = labelChars(segH)
              const label = chars > 0 ? turn.prompt.slice(0, chars) + (chars < turn.prompt.length ? '…' : '') : ''
              return h('div', {
                key: index,
                'data-seg': '1',
                title: minuteLabel(turn.a) + '–' + minuteLabel(turn.b) + ' ' + turn.prompt,
                onClick: () => act(turn.convId, 'open'),
                onMouseEnter: () => setPeek(turn),
                onMouseLeave: () => setPeek(null),
                style: {
                  position: 'absolute',
                  top: pct(turn.a) + '%',
                  height: segH,
                  left: (4 + width * turn.lane) + '%',
                  width: (width - 1) + '%',
                  borderRadius: 3,
                  background: providerColor(turn.provider),
                  opacity: turn.lane === 2 ? 0.7 : 1,
                  overflow: 'hidden',
                  cursor: 'pointer',
                },
              }, label ? h('div', { style: { writingMode: 'vertical-rl', fontSize: 10, lineHeight: 1, color: '#fff', padding: '2px 0' } }, label) : null)
            }),
          ),
        ),
        day === dayKeyOf(new Date())
          ? h('div', { key: 'now', style: { position: 'absolute', left: 0, right: 0, top: pct(nowMin) + '%', height: 1, background: '#ef4444', zIndex: 3 } })
          : null,
      )

      const rows = model.columns
        .flatMap((col) => col.turns.map((turn) => ({ ...turn, ws: col.title })))
        .sort((x, y) => x.a - y.a)
      const list = h(
        'div',
        { style: { marginTop: 12, borderTop: '1px solid ' + COLOR.border, paddingTop: 10 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, t('dayListTitle')),
        rows.slice(0, 50).map((row, index) =>
          h('div', {
            key: row.convId + '-' + index,
            onClick: () => act(row.convId, 'open'),
            style: { display: 'flex', gap: 10, padding: '4px 0', fontSize: 11.5, cursor: 'pointer', borderBottom: '1px solid ' + COLOR.border },
          },
            h('span', { style: { flex: 'none', width: 84, color: COLOR.dim } }, minuteLabel(row.a) + '–' + minuteLabel(row.b)),
            h('span', { style: { flex: 'none', width: 116, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.ws),
            h('span', { style: { flex: 1, color: COLOR.text } }, row.prompt || t('noPrompt')),
          ),
        ),
      )

      const chart = h(
        'div',
        { style: { marginTop: 12, border: '1px solid ' + COLOR.border, borderRadius: 10, overflow: 'hidden', background: COLOR.layer1 } },
        h('div', { style: { display: 'flex', borderBottom: '1px solid ' + COLOR.border } },
          h('div', { style: { width: 54, flex: 'none' } }),
          model.columns.map((col) => h('div', { key: col.id, style: { flex: 1, minWidth: 72, padding: '7px 8px', borderRight: '1px solid ' + COLOR.border } },
            h('div', { style: { fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, col.title),
            h('div', { style: { fontSize: 10.5, color: COLOR.dim, marginTop: 2 } }, col.turns.length + ' ' + t('turns') + ' / ' + new Set(col.turns.map((x) => x.convId)).size + ' ' + t('conversations')),
          )),
        ),
        h('div', { style: { display: 'flex', height, overflowY: 'auto', position: 'relative' } }, axis, grid),
      )

      const empty = model.totals.turns === 0
      return h(
        'div',
        null,
        head,
        empty ? h('div', { style: { padding: 28, color: COLOR.dim } }, t('dayEmpty')) : null,
        empty ? null : cards,
        empty ? null : legend,
        empty ? null : chart,
        empty ? null : list,
        peek
          ? h('div', { style: { marginTop: 8, padding: '8px 10px', border: '1px solid ' + COLOR.borderStrong, borderRadius: 8, fontSize: 11.5, color: COLOR.text } },
              peek.prompt + ' · ' + minuteLabel(peek.a) + '–' + minuteLabel(peek.b) + ' · ' + (peek.provider || t('unknownProvider')) + ' / ' + peek.model)
          : null,
      )
    }
```

接通三处：

1）`tabs`（3029–3038）两个数组都加 `['day', t('tabDay')]`：

```js
      const tabs = compact
        ? [['month', t('tabMonth')], ['timeline', t('tabTimeline')], ['day', t('tabDay')]]
        : [['overview', t('tabOverview')], ['month', t('tabMonth')], ['timeline', t('tabTimeline')], ['day', t('tabDay')]]
```

2）默认视图下拉（3114–3117）加一行：

```js
                      ['day', t('tabDay')],
```

3）渲染分支（3210 附近）改成：

```js
                ? tab === 'day'
                  ? h(DayView, { activity: activity.data, t, act, busy, compact })
                  : tab === 'timeline'
                    ? h(Timeline, { activity: activity.data, t, act, busy, compact, focusWs: timelineFocus, onClearFocus: () => setTimelineFocus('') })
                    : h(MonthView, { activity: activity.data, t, act, busy, goTimeline: (wsId) => { setTimelineFocus(wsId); switchTab('timeline') } })
```

4）字典加键（ZH 与 EN 各一份）：

```js
      tabDay: '日回顾',
      today: '今天',            // 已有则不用重复
      prevDay: '前一天',
      nextDay: '后一天',
      showAllWs: '显示全部工作区',
      dayConversations: '对话（顶层）',
      dayTurns: '轮次',
      dayWorkspaces: '工作区',
      dayActiveTime: '活跃时长',
      dayEmpty: '这一天没有对话活动。',
      dayListTitle: '当天轮次',
      providerHint: '颜色 = provider（渠道）；本地拿不到你在服务商那里给 Key 起的名字',
      unknownProvider: '渠道未知',
      noPrompt: '（这一轮没有记录到用户提问）',
```

EN：

```js
      tabDay: 'Day',
      prevDay: 'Previous day',
      nextDay: 'Next day',
      showAllWs: 'Show all workspaces',
      dayConversations: 'Conversations',
      dayTurns: 'Turns',
      dayWorkspaces: 'Workspaces',
      dayActiveTime: 'Active time',
      dayEmpty: 'No conversations on this day.',
      dayListTitle: 'Turns this day',
      providerHint: 'Colour = provider; local data has no key name',
      unknownProvider: 'Unknown provider',
      noPrompt: '(no prompt recorded)',
```

- [ ] **Step 4: 跑测试**

Run: `node tests/dayview.test.mjs && node tests/run.mjs`
Expected: `ALL PASS`（含原 5 条）。

- [ ] **Step 5: Commit**

```bash
git add client.js tests/dayview.test.mjs
git commit -m "feat(client): day view tab with date navigation and per-turn bands"
```

---

### Task 5: 文档、版本、全量验收

**Files:**
- Modify: `package.json:2`、`CHANGELOG.md`、`README.md`、`README_EN.md`、`docs/DEV.md`、`tests/run.mjs:16-22`、`tests/data-audit.mjs`

- [ ] **Step 1: 加测试 suite**

`tests/run.mjs` 的 `suites` 加：

```js
  ['turns scanner', 'turns-scan.test.mjs'],
  ['activity turns', 'activity-turns.test.mjs'],
  ['day helpers', 'day-helpers.test.mjs'],
  ['day view', 'dayview.test.mjs'],
```

`tests/data-audit.mjs` 里遍历 `doc.sessions` 的 `turns`：每个 `[a,b]` 都要 `0 <= a <= b <= 1440`，否则打印 FAIL 并计数。

- [ ] **Step 2: 文档与版本**

- `package.json` 版本 `0.3.0`。
- `CHANGELOG.md` 顶部加 `## 0.3.0 — 2026-12-11`：新增日回顾（竖轴 24h、列 = 工作区、段 = 每轮、provider 上色）、缓存升级 v5、提问口径（只认 `source.kind === "user"`）。
- `README.md` 加「### 日回顾」小节：列、段、颜色、日期切换、空日期；注明「本地只有 provider，没有 Key 名」。
- `README_EN.md` 同结构英文一段。
- `docs/DEV.md`：数据来源表加一段 v5；「两个必须记住的坑」补第三条「`user/message` 有系统注入，必须过滤 `source.kind`」。

- [ ] **Step 3: 全量跑**

Run: `node tests/run.mjs`
Expected: 9 个 suite 全 PASS。

Run: `node tests/data-audit.mjs`
Expected: 只读扫真实 `~/.dsh` 通过（首扫可能要 1–2 分钟）。

- [ ] **Step 4: 手动看一眼真实数据**

在 DSH 设置 → 插件里把 `include:workspace-insight` 关掉再打开（或重启 DSH），硬刷新页面，打开「日回顾」：确认今天有列、段高与时间轴对齐、悬停有完整提问、下方列表能打开对话。

- [ ] **Step 5: Commit**

```bash
git add package.json CHANGELOG.md README.md README_EN.md docs/DEV.md tests/run.mjs tests/data-audit.mjs
git commit -m "docs: release 0.3.0 with the day view"
```

---

## 风险与已知取舍

- **首扫变慢**：从「正则找时间」变成「按行找事件」，770 个日志预计 60–90 秒；只发生在缓存 v5 第一次建立时。若实测超过 2 分钟，再考虑把「轮次扫描」拆成后台任务，本计划不做。
- **段上文字很少**：中位数一轮 2.9 分钟，标准高度 960px 下几乎显示不了字；这是「时间轴优先」的既定取舍，不要为了塞字去改比例。
- **provider 只有渠道**：日志里没有 Key 名，README 与图例都要写明。
- **跨午夜**：只画到 24:00，次日列不补；设计稿明确接受。
- **并行超过 3 道**：合并到第 3 道并降透明度，不无限分道。

## 验收清单

- [ ] `node tests/run.mjs` 全绿（9 suites）
- [ ] 真实数据里「日回顾」能回答：某天用了哪些工作区、每个工作区几轮、每轮的提问开头和 provider
- [ ] 空日期显示空态、不自动跳日期
- [ ] 日期切换、今天按钮、显示全部工作区开关都生效
- [ ] 子代理不产生独立列/段
- [ ] `node "C:\Users\23077\Desktop\work_place\dsh插件制作\插件开发\tools\check-plugin-package.mjs" .` 除既有 `engines.dsh` 外无新增 FAIL
