// Renders the real DayView with synthetic activity data.
import fs from 'node:fs'
import vm from 'node:vm'

const path = new URL('../client.js', import.meta.url)
let src = fs.readFileSync(path, 'utf8')
src = src.replace(
  /(\s*)return \{\r?\n(\s*)inject: \['slots'/,
  (m, lead, inner) => `${lead}globalThis.__parts = { DayView }\n${lead}return {\n${inner}inject: ['slots'`,
)
if (!src.includes('globalThis.__parts')) throw new Error('injection point not found')

let captured = null
const window = { __ModuleLoader__: { load: (d) => { captured = d } }, innerWidth: 1440, innerHeight: 900 }
let hookState = []
let hookIndex = 0
const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false) }
  },
  useState(init) {
    const i = hookIndex++
    if (hookState.length <= i) hookState[i] = typeof init === 'function' ? init() : init
    return [hookState[i], () => {}]
  },
  useRef(init) { const i = hookIndex++; if (hookState.length <= i) hookState[i] = { current: init }; return hookState[i] },
  useMemo(fn) { hookIndex++; return fn() },
  useCallback(fn) { hookIndex++; return fn },
  useEffect() { hookIndex++ },
}
const sandbox = { window, console, setTimeout, clearTimeout, Date, Math, JSON, Map, Set, Number, String, Array, Object, fetch: () => new Promise(() => {}) }
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(src, sandbox, { filename: 'client.js' })
const mod = captured.factory((n) => { if (n === 'react') return React; throw new Error('require ' + n) })
const ctx = {
  slots: { inject: (n, fn) => fn(), register: () => ({ dispose() {} }) },
  locale: { register() {}, bind: () => (k) => k },
  uiWorkspace: { openSession() {}, archiveSession: async () => {}, unarchiveSession: async () => {} },
  get: () => undefined,
  effect: (fn) => fn(),
}
mod.apply(ctx)
const { DayView } = sandbox.__parts

let fail = 0
const check = (name, ok, extra) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' :: ' + extra}`) }

const day = '2026-12-11'
const activity = {
  generatedAt: Date.now(),
  warnings: [],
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
const countSegs = (node, n = 0) => {
  if (!node || typeof node !== 'object') return n
  if (Array.isArray(node)) return node.reduce((acc, child) => countSegs(child, acc), n)
  if (node.props && node.props['data-seg']) n += 1
  if (node.children) n = node.children.reduce((acc, child) => countSegs(child, acc), n)
  return n
}
const render = (element) => {
  if (element === null || element === undefined) return null
  if (typeof element === 'string' || typeof element === 'number') return element
  if (Array.isArray(element)) return element.map(render)
  const { type, props, children } = element
  if (typeof type === 'function') {
    hookIndex = 0
    return render(type({ ...props, children: children.length === 1 ? children[0] : children }))
  }
  return { type, props, children: children.map(render) }
}
const renderTree = (extra = {}) => {
  hookState = []
  hookIndex = 0
  const props = { activity, t: (k) => k, act: () => {}, busy: null, compact: false, initialDay: day, ...extra }
  return render({ type: DayView, props, children: [] })
}

let tree = renderTree()
let text = collect(tree).join(' | ')
check('both workspaces get a column', text.includes('工作区洞察') && text.includes('qqbot'), text.slice(0, 200))
check('turn prompts are listed', text.includes('把月视图的计数改成顶层对话'), text.slice(0, 300))
check('segments rendered', countSegs(tree) === 3, String(countSegs(tree)))
const hasDateInput = (node) => {
  if (!node || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(hasDateInput)
  if (node.props && node.props.type === 'date') return true
  return (node.children || []).some(hasDateInput)
}
check('date navigation is present', hasDateInput(tree) && text.includes('today'), text.slice(0, 120))

tree = renderTree({ initialDay: '2026-12-10' })
text = collect(tree).join(' | ')
check('empty day says so', text.includes('dayEmpty'), text.slice(0, 200))
check('empty day renders no segments', countSegs(tree) === 0, String(countSegs(tree)))

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
