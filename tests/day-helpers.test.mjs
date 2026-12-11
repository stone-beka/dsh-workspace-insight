// Day-view helpers: columns, lanes, label truncation, provider colours.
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
const React = { createElement: () => null, useState: (v) => [v, () => {}], useEffect() {}, useCallback: (f) => f, useMemo: (f) => f(), useRef: (v) => ({ current: v }) }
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
