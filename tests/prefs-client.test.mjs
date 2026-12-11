// End-to-end (component level) check of the default-view preference:
// App reads /workspace-insight/prefs, opens that tab once, lets a manual switch win,
// and POSTs the new default when the header select changes.
import fs from 'node:fs'
import vm from 'node:vm'

const path = new URL('../client.js', import.meta.url)
let src = fs.readFileSync(path, 'utf8')
src = src.replace(
  /(\s*)return \{\r?\n(\s*)inject: \['slots'/,
  (m, lead, inner) => `${lead}globalThis.__parts = { Overview, MonthView, Timeline, App }\n${lead}return {\n${inner}inject: ['slots'`,
)

let captured = null
const window = { __ModuleLoader__: { load: (d) => { captured = d } }, innerWidth: 1440, innerHeight: 900 }

// ---------- hooks engine ----------
const stores = new Map()
let hookIndex = 0
let currentStore = null
let pending = []
let dirty = false

const sameDeps = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))

const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true) }
  },
  useState(init) {
    const i = hookIndex++
    if (currentStore.length <= i) currentStore[i] = { kind: 'state', v: typeof init === 'function' ? init() : init }
    const slot = currentStore[i]
    return [slot.v, (next) => {
      const nv = typeof next === 'function' ? next(slot.v) : next
      if (!Object.is(nv, slot.v)) { slot.v = nv; dirty = true }
    }]
  },
  useRef(init) {
    const i = hookIndex++
    if (currentStore.length <= i) currentStore[i] = { kind: 'ref', current: init }
    return currentStore[i]
  },
  useMemo(fn, deps) {
    const i = hookIndex++
    if (currentStore.length <= i || !sameDeps(currentStore[i].deps, deps)) currentStore[i] = { kind: 'memo', v: fn(), deps }
    return currentStore[i].v
  },
  useCallback(fn, deps) {
    const i = hookIndex++
    if (currentStore.length <= i || !sameDeps(currentStore[i].deps, deps)) currentStore[i] = { kind: 'cb', v: fn, deps }
    return currentStore[i].v
  },
  useEffect(fn, deps) {
    const i = hookIndex++
    const slot = currentStore[i]
    const changed = slot === undefined || !sameDeps(slot.deps, deps)
    currentStore[i] = { kind: 'effect', deps }
    if (changed) pending.push(fn)
  },
}

// ---------- fetch stub ----------
const calls = []
const prefsDoc = { defaultTab: 'month' }
const fetchStub = (url, init = {}) => {
  calls.push({ url, method: init.method || 'GET', body: init.body })
  const ok = (doc) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(doc) })
  if (url === '/workspace-insight/prefs') {
    if (init.method === 'POST') return ok(JSON.parse(init.body))
    return ok(prefsDoc)
  }
  if (url.startsWith('/workspace-insight/data')) {
    return ok({
      generatedAt: Date.now(), warnings: [],
      totals: { workspaces: 0, sessions: 0, rootSessions: 0, subagentSessions: 0, active7: 0, sleeping: 0, archivedSessions: 0, unassigned: 0, workMs: 0 },
      workspaces: [], unassigned: [],
    })
  }
  if (url.startsWith('/workspace-insight/activity')) {
    return ok({ generatedAt: Date.now(), warnings: [], workspaces: [], sessions: [], records: [], range: { from: null, to: null } })
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) })
}

const sandbox = { window, console, setTimeout, clearTimeout, Date, Math, JSON, Map, Set, Number, String, Array, Object, fetch: fetchStub }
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
const { App } = sandbox.__parts

// ---------- render ----------
const walk = (el, visit, prefix = '') => {
  if (!el) return
  if (Array.isArray(el)) { el.forEach((child, i) => walk(child, visit, prefix + '/' + i)); return }
  if (typeof el !== 'object') return
  visit(el, prefix)
  if (el.children) el.children.forEach((child, i) => walk(child, visit, prefix + '/' + i))
}
const renderTree = (el, prefix = '') => {
  if (el === null || el === undefined || typeof el !== 'object') return el
  if (Array.isArray(el)) return el.map((child, i) => renderTree(child, prefix + '/' + i))
  const { type, props, children } = el
  if (typeof type === 'function') {
    const key = prefix + '@' + (type.name || 'anon')
    if (!stores.has(key)) stores.set(key, { hooks: [] })
    const store = stores.get(key)
    const savedStore = currentStore
    const savedIndex = hookIndex
    currentStore = store.hooks
    hookIndex = 0
    try {
      return renderTree(type({ ...props, children: children.length === 1 ? children[0] : children }), key + '/')
    } finally {
      currentStore = savedStore
      hookIndex = savedIndex
    }
  }
  return { type, props, children: children.map((child, i) => renderTree(child, prefix + '/' + i)) }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function settle(rounds = 14, mode = 'settings') {
  let tree = null
  for (let i = 0; i < rounds; i++) {
    dirty = false
    pending = []
    hookIndex = 0
    tree = renderTree({ type: App, props: { mode }, children: [] })
    const effects = pending.slice()
    pending = []
    for (const fn of effects) {
      try { fn() } catch { /* the app reports its own failures */ }
    }
    await flush()
    if (!dirty && i > 0) return tree
  }
  return tree
}

let fail = 0
const check = (name, ok, extra) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' :: ' + extra}`) }

// Tab buttons are the only ones in the tree using marginBottom: -1 (see the tab bar).
const tabButtons = (tree) => {
  const out = []
  walk(tree, (node) => {
    if (node.type === 'button' && node.props && node.props.style && node.props.style.marginBottom === -1) out.push(node)
  })
  return out
}
const activeTab = (tree) => {
  const tabs = tabButtons(tree)
  const on = tabs.filter((b) => String(b.props.style.borderBottom).includes('brand'))
  return { count: tabs.length, active: on.length === 1 ? tabs.indexOf(on[0]) : -1, on: on.length }
}

const tree = await settle()
check('prefs endpoint was read', calls.some((c) => c.url === '/workspace-insight/prefs' && c.method === 'GET'))

// Settings mode tab order: overview, month, timeline, day
const first = activeTab(tree)
check('four tabs rendered', first.count === 4, String(first.count))
check('month tab is active from prefs', first.active === 1, JSON.stringify(first))
check('overview tab is not active', first.on === 1)

// clicking timeline wins and stays
const tabs = tabButtons(tree)
tabs[2].props.onClick()
const afterClick = await settle()
const second = activeTab(afterClick)
check('manual switch applies', second.active === 2, JSON.stringify(second))

// the header select POSTs the new default
let select = null
walk(afterClick, (node) => { if (node.type === 'select' && node.props && typeof node.props.onChange === 'function') select = node })
check('default view select exists', !!select)
const postsBefore = calls.filter((c) => c.method === 'POST').length
select.props.onChange({ target: { value: 'overview' } })
await flush()
const posts = calls.filter((c) => c.method === 'POST')
check('select persists the default', posts.length === postsBefore + 1 && posts[posts.length - 1].url === '/workspace-insight/prefs', JSON.stringify(posts))
check('POST carries the tab', posts.length > 0 && posts[posts.length - 1].body === JSON.stringify({ defaultTab: 'overview' }), posts.length ? String(posts[posts.length - 1].body) : 'no POST')

// The sidebar tab has no overview: an "overview" default must fall back to the timeline.
stores.clear()
prefsDoc.defaultTab = 'overview'
const compactTree = await settle(14, 'sidebar')
const compact = activeTab(compactTree)
check('compact renders three tabs', compact.count === 3, String(compact.count))
check('overview default falls back to timeline', compact.active === 1, JSON.stringify(compact))

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
