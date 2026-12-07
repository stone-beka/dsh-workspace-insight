// Renders the real MonthView with synthetic activity data (detail panel + hover tip).
import fs from 'node:fs'
import vm from 'node:vm'

const path = new URL('../client.js', import.meta.url)
let src = fs.readFileSync(path, 'utf8')
src = src.replace(
  /(\s*)return \{\r?\n(\s*)inject: \['slots'/,
  (m, lead, inner) => `${lead}globalThis.__parts = { Overview, MonthView, Timeline, App }\n${lead}return {\n${inner}inject: ['slots'`,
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
const parts = sandbox.__parts
const { MonthView } = parts

const day = '2026-12-03'
const activity = {
  generatedAt: Date.now(),
  warnings: [],
  workspaces: [
    { id: 'w1', title: 'Demo 工作区', path: 'C:/demo', exists: true, createdAt: null, newestSessionAt: Date.now() },
    { id: 'w2', title: '另一个工作区', path: 'C:/other', exists: true, createdAt: null, newestSessionAt: Date.now() },
  ],
  sessions: [
    { id: 'session-parent-1', title: '主对话', workspaceId: 'w1', cwd: 'C:/demo', days: [day], parentId: null, subagentLabel: '' },
    { id: 'child-1', title: '子代理 A', workspaceId: 'w1', cwd: 'C:/demo', days: [day], parentId: 'session-parent-1', subagentLabel: 'worker' },
    { id: 'child-2', title: '子代理 B', workspaceId: 'w1', cwd: 'C:/demo', days: [day], parentId: 'session-parent-1', subagentLabel: 'reviewer' },
    // 同一天另一个工作区：两个真正的对话（没有子代理）→ 计数应该比 w1 多
    { id: 'session-p2a', title: '对话二', workspaceId: 'w2', cwd: 'C:/other', days: [day], parentId: null, subagentLabel: '' },
    { id: 'session-p2b', title: '对话三', workspaceId: 'w2', cwd: 'C:/other', days: [day], parentId: null, subagentLabel: '' },
  ],
  records: [
    { d: day, w: 'w1', s: 'session-parent-1' },
    { d: day, w: 'w1', s: 'child-1' },
    { d: day, w: 'w1', s: 'child-2' },
    { d: day, w: 'w2', s: 'session-p2a' },
    { d: day, w: 'w2', s: 'session-p2b' },
  ],
  range: { from: day, to: day },
}

const texts = []
const walk = (node) => {
  if (node === null || node === undefined) return
  if (typeof node === 'string' || typeof node === 'number') { texts.push(String(node)); return }
  if (Array.isArray(node)) { node.forEach(walk); return }
  if (node.children) node.children.forEach(walk)
}
const visitAll = (node, visit) => {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { node.forEach((child) => visitAll(child, visit)); return }
  visit(node)
  if (node.children) node.children.forEach((child) => visitAll(child, visit))
}
const render = (element) => {
  if (element === null || element === undefined) return null
  if (typeof element === 'string' || typeof element === 'number') return element
  if (Array.isArray(element)) return element.map(render)
  const { type, props, children } = element
  if (typeof type === 'function') {
    hookIndex = 0
    if (!type._t) type._t = (k) => k
    return render(type({ ...props, children: children.length === 1 ? children[0] : children }))
  }
  return { type, props, children: children.map(render) }
}

let fail = 0
const check = (name, ok, extra) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' :: ' + extra}`) }

const props = { activity, t: (k) => k, act: () => {}, busy: null, goTimeline: () => {} }

// hook order: month, wsFilter, selectedDay, peek, hoverRow, ...
const renderWith = (selectedDay, peek) => {
  hookState = ['2026-12', '', selectedDay, peek, null]
  hookIndex = 0
  const tree = render({ type: MonthView, props, children: [] })
  texts.length = 0
  walk(tree)
  return { tree, text: texts.join(' | ') }
}

// 1) day selected, no hover: detail panel nests the two subagents
let out = renderWith(day, null).text
check('detail shows the parent', out.includes('主对话'))
check('detail shows both children', out.includes('子代理 A') && out.includes('子代理 B'))
check('detail marks children with ↳', out.includes('↳'))
check('detail header counts roots only', out.includes('1') && out.includes('conversations'), out.slice(0, 400))

// 2) hover tip on the workspace segment
const hovered = renderWith(day, { day, wsId: 'w1', rect: { top: 100, bottom: 140, left: 200 } })
out = hovered.text
check('tip lists every session of the day', out.includes('主对话') && out.includes('子代理 A') && out.includes('子代理 B'))
check('tip reports root + subagent split', out.includes('1') && out.includes('subagents'), out.slice(0, 500))

// 3) the calendar cells carry their weekday column colour
const cells = []
visitAll(hovered.tree, (node) => {
  if (node.type === 'div' && node.props && node.props.style && typeof node.props.style.height === 'number' && node.props.style.height === 118) cells.push(node)
})
check('day cells found', cells.length > 0, String(cells.length))
const weekdayTinted = cells.filter((c) => String(c.props.style.background).includes('color-mix(in srgb, #27ae60'))
check('cells use the Thursday column colour', weekdayTinted.length > 0, JSON.stringify(cells.map((c) => c.props.style.background).slice(0, 2)))
const alphas = weekdayTinted.map((c) => Number(( / (\d+(?:\.\d+)?)%/.exec(c.props.style.background) || [])[1]))
check('column alpha fades downward', alphas.length <= 1 || Math.max(...alphas) > Math.min(...alphas), JSON.stringify(alphas))

// 4) 格子里的段宽与日期角标只数「用户开的对话」
const collectText = (node, out = []) => {
  if (node === null || node === undefined) return out
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
  if (Array.isArray(node)) { node.forEach((child) => collectText(child, out)); return out }
  if (node.children) node.children.forEach((child) => collectText(child, out))
  return out
}
const dayNumber = String(Number(day.slice(8)))
const dayCell = cells.find((c) => collectText(c).includes(dayNumber))
const segs = []
if (dayCell) {
  visitAll(dayCell, (n) => {
    if (n.type === 'div' && n.props && n.props.style && typeof n.props.style.flexGrow === 'number') segs.push(n.props.style.flexGrow)
  })
}
check('segment widths count root conversations only', JSON.stringify(segs) === JSON.stringify([2, 1]), JSON.stringify(segs))
const dayNumbers = dayCell ? collectText(dayCell) : []
check('day corner number counts conversations, not sessions', dayNumbers.includes('3'), dayNumbers.join(' | '))

// 4) the timeline tints each workspace column
const Timeline = parts.Timeline
hookState = []
hookIndex = 0
const timelineTree = render({ type: Timeline, props: { activity, t: (k) => k, act: () => {}, busy: null, compact: false, focusWs: '', onClearFocus: () => {} }, children: [] })
const timelineTexts = []
const walkT = (node) => {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { node.forEach(walkT); return }
  const bg = node.props && node.props.style && node.props.style.background
  if (typeof bg === 'string' && bg.includes('color-mix(in srgb, hsl(')) timelineTexts.push(bg)
  if (node.children) node.children.forEach(walkT)
}
walkT(timelineTree)
check('timeline cells tinted by workspace colour', timelineTexts.length > 0, String(timelineTexts.length))
const timelineText = collectText(timelineTree).join(' | ')
check('timeline lists the parent conversation', timelineText.includes('主对话'), timelineText.slice(0, 200))
check('timeline does not list subagent sessions as rows', !timelineText.includes('子代理 A') && !timelineText.includes('子代理 B'))
check('timeline marks the folded subagents', timelineText.includes('+2'), timelineText.slice(0, 260))

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
