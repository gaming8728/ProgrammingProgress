import { JSDOM } from 'jsdom'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
const file = readFileSync('dist/index.html', 'utf8').match(/src="([^"]+\.js)"/)[1]
const dom = new JSDOM('<div id="app"></div>', { url: 'https://example.test/', pretendToBeVisual: true })
for (const k of [
  'window',
  'document',
  'Document',
  'location',
  'history',
  'localStorage',
  'Element',
  'Node',
  'HTMLInputElement',
  'SVGElement',
  'HTMLElement',
  'MutationObserver',
  'Event',
])
  globalThis[k] = dom.window[k]
const screens = []
function capture() {
  screens.push(document.body.innerHTML)
}
let callback,
  expired = false,
  teacher = false,
  submitted = false
const topic = { id: 't', due: Date.now() + 300000, title: 'Sum', owner: null }
const me = { id: 'a', name: 'Amy' }
let googleClick
window.google = {
  accounts: {
    id: {
      initialize: (o) => (callback = o.callback),
      renderButton: (_, o) => {
        googleClick = o.click_listener
      },
    },
  },
}
globalThis.fetch = async (_, opts) => {
  const { action, args } = JSON.parse(opts.body)
  if (expired && action === 'save') return Response.json({ error: 'expired' }, { status: 401 })
  if (action === 'save') {
    submitted = args[0].submit
    return Response.json({ id: 'v1', list: [{ id: 'v1', label: 'v1', sent: Date.now() }] })
  }
  const history = submitted ? [{ id: 'v1', label: 'v1', created: Date.now(), sent: Date.now() }] : []
  const data = {
    session: { clientId: 'demo', user: null },
    dashboard: {
      classes: [
        { id: '1', title: 'Class', teaching: teacher, seat: 1, students: 1, pending: 1, deadline: topic.due },
      ],
      items: teacher
        ? []
        : [{ ...topic, cid: '1', versions: history.length, firstSent: submitted ? Date.now() : null }],
      members: [],
      events: [],
    },
    login: me,
    home: [
      { id: '1', title: 'Class', teaching: teacher, seat: 1, students: 1, pending: 1, deadline: topic.due },
    ],
    work: [{ ...topic, versions: history.length, firstSent: history[0]?.sent || null }],
    history: {
      list: history,
      latest: history.length
        ? { ...history[0], code: 'return 1', notes: '', analysis: '', comments: [] }
        : null,
    },
    version: { id: 'v1', label: 'v1', notes: '', code: 'return 1', analysis: '', comments: [] },
    board: {
      tasks: [topic],
      people: [{ name: 'Amy', uid: 'a', number: '001', seat: 1, practices: 0 }],
      sent: [{ status: '待審核', topic: 't', uid: 'a', firstSent: Date.now() }],
    },
  }
  assert.ok(action in data, action)
  return Response.json(data[action])
}
const find = (s) => document.querySelector(s)
async function click(s) {
  const el = find(s)
  assert.ok(el, s)
  el.click()
  await pause(15)
}
await import('../dist/' + file)
await pause(30)
find('script').onload()
googleClick()
await pause(10)
assert.match(find('[role=status]').textContent, /等待 Google/)
await click('.landing [role=status] + .row button.plain')
assert.equal(find('[role=status]').textContent, '')
await callback({ credential: 'test' })
await pause(30)
capture()
await click('.card:has(.lucide-graduation-cap)')
capture()
await click('main section .line button')
capture()
const input = find('textarea.editor')
const upload = find('input[type=file]')
assert.equal(find('.submission .primary').disabled, true)
Object.defineProperty(upload, 'files', { value: [new File(['return 1'], 'main.py')] })
upload.dispatchEvent(new Event('change'))
await pause(10)
assert.equal(find('.submission .primary').disabled, false)
assert.match(find('.submission').textContent, /main\.py/)
expired = true
await click('.submission .primary')
assert.equal(find('#app > div:last-child').style.display, 'none')
assert.equal(document.querySelectorAll('.landing [role=status] + .row button.plain').length, 1)
await click('.landing [role=status] + .row button.plain')
assert.equal(input.value, 'return 1')
capture()
expired = false
await callback({ credential: 'test' })
await pause(10)
assert.equal(find('#app > div:last-child').style.display, '')
assert.equal(input.value, 'return 1')
await click('.submission .primary')
assert.equal(submitted, true)
assert.match(find('.submission [role=status]').textContent, /已繳交/)
assert.equal(find('.submission .primary').disabled, true)
await click('.context button')
teacher = true
await click('nav button')
await click('[aria-label="切換模式"] button:last-child')
assert.equal(find('[aria-label="切換模式"] [aria-pressed="true"]').textContent, '老師模式')
capture()
await click('.card:has(.lucide-graduation-cap)')
capture()
assert.match(find('.assignment').textContent, /已繳交 1 \/ 1/)
await click('.assignment summary')
await click('.assignment .line button')
capture()
assert.ok(find('pre.editor')?.textContent.includes('return 1'))
assert.equal(find('textarea.editor'), null)
console.log('Student workspace, login recovery, submission and teacher review passed')
dom.window.close()

if (process.argv.includes('--layout')) {
  const { createServer } = await import('node:http')
  const css = readFileSync(
    'dist/' + readFileSync('dist/index.html', 'utf8').match(/href="([^"]+\.css)"/)[1],
    'utf8',
  )
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html;charset=UTF-8')
    if (req.url !== '/') {
      res.end()
      return
    }
    res.end(
      '<body><h1>Responsive test</h1><div id="report"></div><script>const screens=' +
        JSON.stringify(screens) +
        ';const css=' +
        JSON.stringify(css) +
        ';for(const w of [390,1366])screens.forEach((html,i)=>{const frame=document.createElement("iframe");frame.width=w;frame.height=812;frame.style.display="block";frame.onload=()=>{const doc=frame.contentDocument; const n=doc.documentElement.scrollWidth; document.getElementById("report").innerText+=w+"px screen "+i+" "+(n<=w?"PASS":"FAIL "+n)+"\\n"};frame.srcdoc="<!doctype html><style>"+css+"</style>"+html;document.body.appendChild(frame)})</script>',
    )
  })
  server.listen(5293, '127.0.0.1', () => console.log('http://127.0.0.1:5293'))
  setTimeout(() => server.close(), 120000)
}
