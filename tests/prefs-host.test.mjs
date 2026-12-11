// Host-side prefs route: GET/POST/validation/admission, against a throwaway DSH_HOME.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { hostModule } from './host-module.mjs'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wi-home-'))
process.env.DSH_HOME = home

const mod = await import(await hostModule())

let fail = 0
const check = (name, ok, extra) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' :: ' + extra}`) }

function request(method, body, headers = { 'x-workspace-insight': '1' }) {
  const req = new EventEmitter()
  req.method = method
  req.headers = headers
  req.destroy = () => {}
  const res = {
    status: null,
    headers: null,
    body: '',
    writeHead(code, hdrs) { this.status = code; this.headers = hdrs || null },
    end(chunk) { if (chunk !== undefined) this.body += String(chunk) },
  }
  const done = new Promise((resolve) => {
    const origEnd = res.end.bind(res)
    res.end = (chunk) => { origEnd(chunk); resolve() }
  })
  setImmediate(() => {
    if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)))
    req.emit('end')
  })
  return { req, res, done }
}

async function call(method, body, headers) {
  const { req, res, done } = request(method, body, headers)
  mod.servePrefs(req, res, undefined)
  await done
  let parsed = null
  try {
    parsed = res.body ? JSON.parse(res.body) : null
  } catch {
    parsed = res.body
  }
  return { status: res.status, body: parsed, raw: res.body }
}

// 1) default when nothing is stored
let r = await call('GET')
check('GET default', r.status === 200 && r.body.defaultTab === 'overview', JSON.stringify(r.body))

// 2) POST a valid tab
r = await call('POST', { defaultTab: 'month' })
check('POST accepted', r.status === 200 && r.body.defaultTab === 'month')
r = await call('POST', { defaultTab: 'day' })
check('POST accepts the day tab', r.status === 200 && r.body.defaultTab === 'day')
r = await call('POST', { defaultTab: 'month' })
check('POST switches back to month', r.status === 200 && r.body.defaultTab === 'month')
const file = path.join(home, 'workspace-insight', 'prefs.json')
check('file written', fs.existsSync(file), file)
check('file content', JSON.parse(fs.readFileSync(file, 'utf8')).defaultTab === 'month')

// 3) it sticks
r = await call('GET')
check('GET after POST', r.body.defaultTab === 'month')

// 4) rejects unknown tabs (and keeps the stored one)
r = await call('POST', { defaultTab: 'nope' })
check('POST rejects unknown tab', r.status === 400, String(r.status))
r = await call('GET')
check('rejection did not clobber', r.body.defaultTab === 'month')

// 5) rejects a broken hand-edited file
fs.writeFileSync(file, '{"defaultTab": 42}')
r = await call('GET')
check('corrupt value falls back', r.body.defaultTab === 'overview')
fs.writeFileSync(file, 'not json at all')
r = await call('GET')
check('corrupt file falls back', r.body.defaultTab === 'overview')

// 6) method + admission guards
r = await call('PUT', { defaultTab: 'month' })
check('PUT is 405', r.status === 405, String(r.status))
r = await call('GET', undefined, {})
check('no header, no connection -> 403', r.status === 403, String(r.status))
r = await call('POST', { defaultTab: 'timeline' }, {})
check('POST without header -> 403', r.status === 403, String(r.status))

// 7) HEAD sends headers only
{
  const { req, res, done } = request('HEAD')
  mod.servePrefs(req, res, undefined)
  await done
  check('HEAD has no body', res.status === 200 && res.body === '', `${res.status}/${res.body}`)
}

// 8) oversized body is refused
{
  const req = new EventEmitter()
  req.method = 'POST'
  req.headers = { 'x-workspace-insight': '1' }
  req.destroy = () => {}
  const res = { writeHead(c) { this.status = c }, end() { this.closed = true } }
  const done = new Promise((resolve) => { const e = res.end.bind(res); res.end = (c) => { e(c); resolve() } })
  mod.servePrefs(req, res, undefined)
  req.emit('data', Buffer.alloc(5000, 0x20))
  req.emit('end')
  await done
  check('oversized body -> 400', res.status === 400, String(res.status))
}

fs.rmSync(home, { recursive: true, force: true })
console.log(fail === 0 ? 'ALL PASS' : `${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
