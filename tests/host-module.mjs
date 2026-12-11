/**
 * 载入 Host 半（index.js）用来做数据层测试：它不是给被 import 用的模块（只导出
 * name / inject / apply），所以复制一份到临时目录、尾部补上内部函数再 import。
 * 每次运行都重新复制，永远测的是当前工作区里的那份代码。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

let cached = null

export async function hostModule() {
  if (cached) return cached
  const source = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-insight-host-'))
  const file = path.join(dir, 'index.mjs')
  fs.writeFileSync(
    file,
    source + '\nexport { buildDoc, buildActivity, readSessions, servePrefs, readPrefs, writePrefs, scanSessionFile }\n',
  )
  cached = pathToFileURL(file).href
  return cached
}
