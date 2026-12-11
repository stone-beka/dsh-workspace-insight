#!/usr/bin/env node
/**
 * 回归测试总入口：跑所有不依赖正在运行的 DSH 的测试。
 *
 *   node tests/run.mjs
 *
 * 依赖真实 `~/.dsh` 的数据核对是单独一条（只读，慢一点）：
 *
 *   node tests/data-audit.mjs
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const suites = [
  ['lineage helpers', 'lineage.test.mjs'],
  ['overview', 'overview.test.mjs'],
  ['month + timeline', 'monthview.test.mjs'],
  ['host prefs route', 'prefs-host.test.mjs'],
  ['default view', 'prefs-client.test.mjs'],
  ['turns scanner', 'turns-scan.test.mjs'],
  ['activity turns', 'activity-turns.test.mjs'],
  ['day helpers', 'day-helpers.test.mjs'],
  ['day view', 'dayview.test.mjs'],
]

let failed = 0
for (const [name, file] of suites) {
  const started = Date.now()
  const run = spawnSync(process.execPath, [path.join(here, file)], { encoding: 'utf8' })
  const lines = `${run.stdout || ''}${run.stderr || ''}`.trim().split('\n')
  const ok = run.status === 0
  if (!ok) failed += 1
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(18)} ${String(Date.now() - started).padStart(5)}ms  ${lines[lines.length - 1] || ''}`,
  )
  if (!ok) console.log(lines.map((line) => '      ' + line).join('\n'))
}
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} suite(s) failed`)
process.exit(failed === 0 ? 0 : 1)
