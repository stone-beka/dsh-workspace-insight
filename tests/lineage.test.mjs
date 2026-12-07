// Extracts the real lineage helpers from client.js and exercises them.
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const start = src.indexOf('function lineageRows(')
const end = src.indexOf('function useJson(')
if (start < 0 || end < 0) throw new Error('markers not found')
const body = src.slice(start, end)
const helpers = new Function(body + '\nreturn { lineageRows, childCounts, rootCount }')()

let fail = 0
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  const ok = a === e
  if (!ok) fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n  got ${a}\n  want ${e}`}`)
}

// 1) parent then children, children indented, parent order preserved
const list = [
  { id: 'a', parentId: null },
  { id: 'a1', parentId: 'a' },
  { id: 'b', parentId: null },
  { id: 'a2', parentId: 'a' },
  { id: 'b1', parentId: 'b' },
]
const rows = helpers.lineageRows(list)
check('order', rows.map((r) => r.item.id), ['a', 'a1', 'a2', 'b', 'b1'])
check('depths', rows.map((r) => r.depth), [0, 1, 1, 0, 1])

// 2) collapsed parent hides children (and grandchildren)
const tree = [
  { id: 'p', parentId: null },
  { id: 'c1', parentId: 'p' },
  { id: 'g1', parentId: 'c1' },
]
check('collapsed flags', helpers.lineageRows(tree, (id) => id !== 'p').map((r) => [r.item.id, r.visible]), [
  ['p', true],
  ['c1', false],
  ['g1', false],
])
check(
  'collapsed renders parent only',
  helpers.lineageRows(tree, (id) => id !== 'p').filter((r) => r.visible).map((r) => r.item.id),
  ['p'],
)
check('expanded', helpers.lineageRows(tree, () => true).map((r) => [r.item.id, r.depth, r.visible]), [
  ['p', 0, true],
  ['c1', 1, true],
  ['g1', 2, true],
])

// 3) child whose parent is absent degrades to root
check('orphan root', helpers.lineageRows([{ id: 'x', parentId: 'gone' }]).map((r) => [r.item.id, r.depth]), [['x', 0]])

// 4) self-reference and cycles never drop or hang
check('self ref', helpers.lineageRows([{ id: 's', parentId: 's' }]).map((r) => r.item.id), ['s'])
const cyc = helpers.lineageRows([
  { id: 'm', parentId: 'n' },
  { id: 'n', parentId: 'm' },
])
check('cycle kept', cyc.map((r) => r.item.id).sort(), ['m', 'n'])

// 5) counts only count children whose parent is in the same batch
const counts = helpers.childCounts(list.concat([{ id: 'z1', parentId: 'zzz' }]))
check('childCounts', [...counts.entries()], [['a', 2], ['b', 1]])
check('rootCount', helpers.rootCount(list.concat([{ id: 'z1', parentId: 'zzz' }])), 3)

console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
