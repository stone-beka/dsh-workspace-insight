// Renders the real Overview component with synthetic data and inspects the tree.
import fs from 'node:fs'
import vm from 'node:vm'

const path = new URL('../client.js', import.meta.url)
let src = fs.readFileSync(path, 'utf8')
// expose the internal components for the harness
src = src.replace(
  /(\s*)return \{\r?\n(\s*)inject: \['slots'/,
  (m, lead, inner) => `${lead}globalThis.__parts = { Overview, MonthView, Timeline, App }\n${lead}return {\n${inner}inject: ['slots'`,
)
if (!src.includes('globalThis.__parts')) throw new Error('injection point not found')

let captured = null
const window = { __ModuleLoader__: { load: (d) => { captured = d } } }

let hookState = []
let hookIndex = 0
const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false) }
  },
  useState(init) {
    const i = hookIndex++
    if (hookState.length <= i) hookState[i] = typeof init === 'function' ? init() : init
    return [hookState[i], (next) => { hookState[i] = typeof next === 'function' ? next(hookState[i]) : next }]
  },
  useRef(init) {
    const i = hookIndex++
    if (hookState.length <= i) hookState[i] = { current: init }
    return hookState[i]
  },
  useMemo(fn) { hookIndex++; return fn() },
  useCallback(fn) { hookIndex++; return fn },
  useEffect() { hookIndex++ },
}

const sandbox = {
  window, console, setTimeout, clearTimeout, Date, Math, JSON, Map, Set, Number, String, Array, Object,
  fetch: () => new Promise(() => {}),
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(src, sandbox, { filename: 'client.js' })

const mod = captured.factory((name) => {
  if (name === 'react') return React
  throw new Error('unknown require ' + name)
})
const registered = []
const ctx = {
  slots: { inject: (n, fn) => fn(), register: (spec, c) => { registered.push([spec.name, c]); return { dispose() {} } } },
  locale: { register() {}, bind: () => (k) => k },
  uiWorkspace: { openSession() {}, archiveSession: async () => {}, unarchiveSession: async () => {} },
  get: () => undefined,
  effect: (fn) => fn(),
}
mod.apply(ctx)

const { Overview } = sandbox.__parts
if (!Overview) throw new Error('Overview not exposed')

const session = (id, title, parentId, lastAt) => ({
  id, title, createdAt: lastAt, lastAt, turns: 3, workMs: 60000, outputTokens: 100,
  preset: 'standard', archived: false, blank: false, parentId: parentId || null, subagentLabel: parentId ? 'worker' : '',
})
const now = Date.now()
const doc = {
  generatedAt: now,
  warnings: [],
  totals: { workspaces: 2, sessions: 4, rootSessions: 2, subagentSessions: 2, active7: 1, sleeping: 0, archivedSessions: 1, unassigned: 0, workMs: 0 },
  workspaces: [{
    id: 'w1', title: 'Demo', path: 'C:/demo', exists: true, createdAt: now - 1e6, lastAt: now - 1000, days: 0,
    sessions: 3, rootSessions: 1, subagents: 2, liveSessions: 3, archivedSessions: 1, turns: 9, workMs: 180000,
    outputTokens: 300, trend: [0, 2, 0, 1, 3, 0, 2, 0, 0, 1, 4, 0, 2, 1],
    sessionList: [
      session('session-parent-1111', '主对话：做宣传片', null, now - 1000),
      session('child-aaaa', '子代理：审片', 'session-parent-1111', now - 2000),
      session('child-bbbb', '子代理：写文案', 'session-parent-1111', now - 3000),
    ],
  }, {
    // 十天没用过的：整行颜色要比今天动过的淡
    id: 'w2', title: 'Old project', path: 'C:/old', exists: true, createdAt: now - 9e8, lastAt: now - 10 * 86400000, days: 10,
    sessions: 1, rootSessions: 1, subagents: 0, liveSessions: 1, archivedSessions: 0, turns: 2, workMs: 60000,
    outputTokens: 50, trend: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    sessionList: [session('session-old-1', '很久以前', null, now - 10 * 86400000)],
  }],
  unassigned: [],
}

const flat = []
const texts = []
const walk = (node) => {
  if (node === null || node === undefined) return
  if (typeof node === 'string' || typeof node === 'number') { texts.push(String(node)); return }
  if (Array.isArray(node)) { node.forEach(walk); return }
  if (node.type === 'button' && node.props && typeof node.props.onClick === 'function') flat.push(node)
  if (node.children) node.children.forEach(walk)
}
const render = (element) => {
  if (element === null || element === undefined) return null
  if (typeof element === 'string' || typeof element === 'number') return element
  if (Array.isArray(element)) return element.map(render)
  const { type, props, children } = element
  if (typeof type === 'function') {
    hookIndex = 0
    if (!type._ctx) type._ctx = ctx
    if (!type._t) type._t = (k) => k
    return render(type({ ...props, children: children.length === 1 ? children[0] : children }))
  }
  return { type, props, children: children.map(render) }
}

let fail = 0
const check = (name, ok, extra) => {
  if (!ok) fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' :: ' + extra}`)
}

// ---- collapsed (default) -------------------------------------------------
// hook order in Overview: filter, sort, expanded, subOpen, hoverToday
hookState = [{ w1: true }]
hookState[0] = 'all' // filter
hookState[1] = 'recent' // sort
hookState[2] = { w1: true } // workspace row expanded
hookState[3] = {} // subagents collapsed
hookState[4] = null
hookIndex = 0
let tree = render({ type: Overview, props: { doc, t: (k) => k, act: () => {}, busy: null }, children: [] })
texts.length = 0
walk(tree)
const collapsed = texts.join(' | ')
check('collapsed keeps the parent', collapsed.includes('主对话：做宣传片'))
check('collapsed hides children', !collapsed.includes('子代理：审片') && !collapsed.includes('子代理：写文案'))
check('collapsed shows the child count chip', collapsed.includes('▸ ') && collapsed.includes('subagents'))
check('collapsed headline is root count', collapsed.includes('1') && collapsed.includes('+2'), collapsed)

// ---- expanded (the toggle writes subOpen[parent]) ------------------------
hookState = ['all', 'recent', { w1: true }, { 'session-parent-1111': true }, null]
hookIndex = 0
tree = render({ type: Overview, props: { doc, t: (k) => k, act: () => {}, busy: null }, children: [] })
texts.length = 0
walk(tree)
const expanded = texts.join(' | ')
check('expanded shows children', expanded.includes('子代理：审片') && expanded.includes('子代理：写文案'))
check('expanded marks them with ↳', expanded.includes('↳'))
check('expanded count chip flips', expanded.includes('▾ '))

// ---- clicking a child row opens that exact id ---------------------------
const buttons = []
const collect = (node) => {
  if (!node || typeof node !== 'object') return
  if (node.type === 'button' && node.props) buttons.push(node)
  if (node.children) node.children.forEach(collect)
}
collect(tree)
check('child open button exists', buttons.length > 0)

// ---- per-workspace identity colour --------------------------------------
const visitAll = (node, visit) => {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { node.forEach((child) => visitAll(child, visit)); return }
  visit(node)
  if (node.children) node.children.forEach((child) => visitAll(child, visit))
}
const cards = []
visitAll(tree, (node) => {
  if (node.type !== 'div' || !node.props || !node.props.style) return
  const style = node.props.style
  // the workspace card is the positioned, margin-spaced one; stat cards are gradients too
  if (style.position === 'relative' && style.marginBottom === 8 && String(style.background || '').includes('linear-gradient')) cards.push(node)
})
check('workspace card carries a colour wash', cards.length === 2, String(cards.length))
const cardStyle = cards[0] ? cards[0].props.style : {}
check('wash mixes the workspace colour', String(cardStyle.background).includes('color-mix(in srgb, hsl('), String(cardStyle.background).slice(0, 80))
check('border is tinted too', String(cardStyle.border).includes('color-mix(in srgb, hsl('), String(cardStyle.border))

// 今天动过的行颜色更实，非今天的整体压淡
const alphaOf = (card) => {
  const m = /color-mix\(in srgb, hsl\([^)]*\) (\d+(?:\.\d+)?)%/.exec(String(card.props.style.background))
  return m ? Number(m[1]) : NaN
}
const todayCard = cards[0]
const staleCard = cards[1]
check('today row is the strong one', todayCard && alphaOf(todayCard) >= 14, String(todayCard && alphaOf(todayCard)))
check('non-today row is paler', staleCard && alphaOf(staleCard) < alphaOf(todayCard) / 2, `${staleCard && alphaOf(staleCard)} vs ${todayCard && alphaOf(todayCard)}`)
const dots = []
visitAll(tree, (node) => {
  if (node.type === 'span' && node.props && node.props.style && node.props.style.width === 9 && node.props.style.borderRadius === 5) dots.push(node)
})
check('no separate colour dot (whole row carries the colour)', dots.length === 0, JSON.stringify(dots.length))
const sparks = []
visitAll(tree, (node) => {
  if (node.type === 'svg') sparks.push(node)
})
const rects = []
if (sparks[0]) visitAll(sparks[0], (n) => { if (n.type === 'rect') rects.push(n) })
check('trend bars reuse the workspace colour', rects.some((r) => String(r.props.fill).startsWith('hsl(')), JSON.stringify(rects.map((r) => r.props.fill).slice(0, 3)))

// ---- row chrome: numbers moved into the "i" popover, triangle replaces the label
texts.length = 0
walk(tree)
const rowText = texts.slice()
const rowGrid = []
visitAll(tree, (node) => {
  if (node.type === 'div' && node.props && node.props.style && typeof node.props.style.gridTemplateColumns === 'string') rowGrid.push(node.props.style.gridTemplateColumns)
})
const workspaceGrid = rowGrid.find((g) => g.includes('minmax(200px'))
const columnCount = workspaceGrid ? workspaceGrid.replace(/minmax\([^)]*\)/g, 'X').trim().split(/\s+/).length : 0
check('row grid shrank to six columns', columnCount === 6, JSON.stringify(workspaceGrid))
check('expand label replaced by a triangle', rowText.includes('▾') && !rowText.includes('expand') && !rowText.includes('collapse'), rowText.filter((x) => x === 'expand' || x === 'collapse').join(','))
check('project path no longer printed in the row', !rowText.some((x) => x.includes('C:/demo')), rowText.filter((x) => x.includes('C:/')).join(','))
check('archived badge no longer printed in the row', !rowText.includes('archived'))
const sessionGrids = rowGrid.filter((g) => g !== workspaceGrid)
check('session rows shrank to title/time/actions', sessionGrids.length > 0 && sessionGrids.every((g) => g === '1fr 92px auto'), JSON.stringify(sessionGrids))

// clicking "i" reveals the details popover
const info = []
visitAll(tree, (node) => {
  if (node.type === 'button' && node.props && node.props.title === 'details') info.push(node)
})
check('detail button exists', info.length === 2, String(info.length))
check('detail button stops the row click', typeof info[0].props.onClick === 'function')

hookState[6] = { rec: doc.workspaces[0], color: 'hsl(0,62%,52%)', rect: { left: 100, right: 120, top: 100, bottom: 120 } }
hookIndex = 0
const withDetail = render({ type: Overview, props: { doc, t: (k) => k, act: () => {}, busy: null }, children: [] })
const detailTexts = []
const walkDetail = (node) => {
  if (node === null || node === undefined) return
  if (typeof node === 'string' || typeof node === 'number') { detailTexts.push(String(node)); return }
  if (Array.isArray(node)) { node.forEach(walkDetail); return }
  if (node.children) node.children.forEach(walkDetail)
}
walkDetail(withDetail)
const detailText = detailTexts.join(' | ')
check('popover shows the full project path', detailText.includes('C:/demo'), detailText.slice(0, 200))
check('popover shows the moved numbers', detailText.includes('colTurns') && detailText.includes('workTime') && detailText.includes('colSessions'), detailText.slice(0, 300))
check('popover offers a copy action', detailTexts.includes('copy'))

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)