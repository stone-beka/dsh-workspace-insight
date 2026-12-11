// Renders the real DayView with synthetic activity data.
import fs from 'node:fs'
import vm from 'node:vm'

const path = new URL('../client.js', import.meta.url)
let src = fs.readFileSync(path, 'utf8')
src = src.replace(
  /(\s*)return \{\r?\n(\s*)inject: \['slots'/,
  (m, lead, inner) => `${lead}globalThis.__parts = { DayView, dayTickStep, dayTicks }\n${lead}return {\n${inner}inject: ['slots'`,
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
const { DayView, dayTickStep, dayTicks } = sandbox.__parts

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
const renderTree = (extra = {}, seed = null) => {
  hookState = seed ? [...seed] : []
  hookIndex = 0
  const props = { activity, t: (k) => k, act: () => {}, busy: null, compact: false, initialDay: day, ...extra }
  return render({ type: DayView, props, children: [] })
}
/** 在渲染树里按条件找节点（缩放/滚动容器都是普通 div，只能靠 style 认）。 */
const findNode = (node, pred, out = []) => {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    node.forEach((child) => findNode(child, pred, out))
    return out
  }
  if (pred(node)) out.push(node)
  ;(node.children || []).forEach((child) => findNode(child, pred, out))
  return out
}

let tree = renderTree()
let text = collect(tree).join(' | ')
check('both workspaces get a column', text.includes('工作区洞察') && text.includes('qqbot'), text.slice(0, 200))
check('turn prompts are listed', text.includes('把月视图的计数改成顶层对话'), text.slice(0, 300))
check('segments rendered', countSegs(tree) === 3, String(countSegs(tree)))

const labelStyles = []
const walkLabels = (node) => {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) return node.forEach(walkLabels)
  const style = node.props && node.props.style
  if (style && style.whiteSpace === 'nowrap' && style.textOverflow === 'ellipsis' && style.fontWeight >= 700) labelStyles.push(style)
  if (node.children) node.children.forEach(walkLabels)
}
walkLabels(tree)
check(
  'labels are horizontal and bold',
  labelStyles.length > 0 && labelStyles.every((style) => !style.writingMode && style.fontWeight >= 700),
  JSON.stringify(labelStyles.slice(0, 1)),
)
const hasDateInput = (node) => {
  if (!node || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(hasDateInput)
  if (node.props && node.props.type === 'date') return true
  return (node.children || []).some(hasDateInput)
}
check('date navigation is present', hasDateInput(tree) && text.includes('today'), text.slice(0, 120))

// ── 缩放（2026-12-11）：轴仍 0–24，画布纵向放大，只靠 Ctrl/⌘ + 滚轮 ──
check(
  '刻度步长随缩放变细（1×=2h / 2×=1h / 4×=30m / 8×=10m）',
  dayTickStep(960) === 120 && dayTickStep(960 * 2) === 60 && dayTickStep(960 * 4) === 30 && dayTickStep(960 * 8) === 10,
  [960, 960 * 2, 960 * 4, 960 * 8].map(dayTickStep).join(','),
)
check('16× 起 5 分钟一格', dayTickStep(960 * 16) === 5, String(dayTickStep(960 * 16)))
const ticks1x = dayTicks(960)
check(
  '1× 刻度从 00:00 到 24:00 共 13 个',
  ticks1x.length === 13 && ticks1x[0] === 0 && ticks1x[ticks1x.length - 1] === 1440,
  ticks1x.length + ' 个',
)

const isScroller = (node) => node.props && node.props.style && node.props.style.overflowY === 'auto'
/** 滚动容器里「画布」那一层：靠 height 认（表头没有 height）。 */
const canvasOf = (scroller, expected) =>
  scroller.children.find((child) => child.props && child.props.style && child.props.style.height === expected) || null
const plain = renderTree()
const scrollers = findNode(plain, isScroller)
check('图表区是可滚容器、可视高固定 960', scrollers.length === 1 && scrollers[0].props.style.height === 960, String(scrollers.length))
check(
  '1× 时画布高 = 可视高（和以前一样，不出滚动条）',
  scrollers.length === 1 && !!canvasOf(scrollers[0], 960),
  scrollers.length === 1 ? String(canvasOf(scrollers[0], 960) && canvasOf(scrollers[0], 960).props.style.height) : 'no scroller',
)
check(
  '工作区表头吸顶（跟着滚但不出画布）',
  findNode(plain, (node) => node.props && node.props.style && node.props.style.position === 'sticky').length === 1,
)

// 第 4 个 state 是 zoom：直接种进 hookState，等价于用户已经缩放到 4×
const zoomed = renderTree({}, [day, false, null, 4])
const zoomedScrollers = findNode(zoomed, isScroller)
check(
  '4× 时画布高 960×4、可视区仍是 960',
  zoomedScrollers.length === 1 &&
    zoomedScrollers[0].props.style.height === 960 &&
    !!canvasOf(zoomedScrollers[0], 3840),
  zoomedScrollers.length === 1 ? String(canvasOf(zoomedScrollers[0], 3840) && canvasOf(zoomedScrollers[0], 3840).props.style.height) : 'no scroller',
)
check('缩放后段数不变（比例语义没改）', countSegs(zoomed) === 3, String(countSegs(zoomed)))

const daySrc = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
check(
  '缩放只由 Ctrl/⌘ + 滚轮触发，普通滚轮不拦',
  daySrc.includes("if (!(event.ctrlKey || event.metaKey)) return") &&
    daySrc.includes("addEventListener('wheel', onWheel, { passive: false })"),
)
check('缩放无上限：只夹下限 1×', daySrc.includes('Math.max(DAY_ZOOM_MIN, current *'), daySrc.includes('DAY_ZOOM_MAX') ? '还有上限' : '')

tree = renderTree({ initialDay: '2026-12-10' })
text = collect(tree).join(' | ')
check('empty day says so', text.includes('dayEmpty'), text.slice(0, 200))
check('empty day renders no segments', countSegs(tree) === 0, String(countSegs(tree)))

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
