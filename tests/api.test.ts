import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@libsql/client'
import { randomUUID } from 'node:crypto'
import { install } from '../server/schema.js'
import { classroom, Problem } from '../server/classroom.js'
import { makeHandler } from '../api/app.js'
import { analyze } from '../server/ai.js'
async function fixture() {
  const db = createClient({ url: 'file::memory:' })
  await install(db)
  for (const id of ['amy', 'ben', 'teacher', 'other'])
    await db.execute({ sql: 'INSERT INTO cm_users VALUES(?,?)', args: [id, id] })
  const call = (id: string, action: string, p: Record<string, any> = {}, now = 100) =>
    classroom(db, id, action, p, () => now) as Promise<any>
  const cid = await call('teacher', 'create', { title: 'A' })
  const { invite } = await call('teacher', 'board', { cid })
  const join = (user: string, seat: number, number = String(seat)) =>
    call(user, 'join', { invite, name: user, number, seat })
  await join('amy', 1)
  const topic = await call('teacher', 'topic', { cid, title: 'sum', task: true, due: 100 })
  const save = {
    topic,
    code: 'sum()',
    notes: 'notes',
    analysis: '',
    label: 'v1',
    request: randomUUID(),
    filename: 'main.py',
    submit: true,
  }
  return { db, call, cid, invite, join, topic, save }
}
const denied = (p: Promise<any>) => assert.rejects(p, (e: Problem) => e.status === 403)
test('invite, duplicates, isolation and immediate revocation', async () => {
  const { db, call, cid, invite, join, topic, save } = await fixture()
  assert.equal((await call('ben', 'preview', { invite })).teacherName, 'teacher')
  await assert.rejects(join('ben', 1, '02'), /重複/)
  await assert.rejects(join('ben', 2, '1'), /重複/)
  await join('ben', 2)
  await denied(call('amy', 'board', { cid }))
  await denied(call('amy', 'topic', { cid, title: 'spoof', task: true, due: 10 }))
  await denied(call('other', 'work', { cid, uid: 'amy' }))
  const version = await call('amy', 'save', save)
  await denied(call('ben', 'version', { topic, version, uid: 'amy' }))
  await denied(call('amy', 'save', { ...save, uid: 'ben' }))
  await call('teacher', 'invite', { cid })
  await assert.rejects(call('other', 'preview', { invite }), /無效/)
  await call('teacher', 'remove', { cid, uid: 'amy' })
  await denied(call('amy', 'history', { topic }))
  await denied(call('amy', 'save', save))
  assert.equal((await call('teacher', 'board', { cid })).sent.length, 0)
  db.close()
})
test('teacher in another class cannot read private or unrelated work', async () => {
  const { db, call, cid } = await fixture()
  const b = await call('amy', 'create', { title: 'B' })
  const { invite } = await call('amy', 'board', { cid: b })
  await call('teacher', 'join', { invite, name: 'T', seat: 1, number: '001' })
  const privateId = await call('amy', 'topic', { title: 'private' })
  const shared = await call('amy', 'topic', { cid, title: 'class' })
  await denied(call('teacher', 'history', { topic: privateId, uid: 'amy' }))
  assert.deepEqual(await call('teacher', 'history', { topic: shared, uid: 'amy' }), [])
  const cross = await call('teacher', 'topic', { cid: b, title: 'B only' })
  await denied(call('other', 'history', { topic: cross, uid: 'teacher' }))
  assert.equal((await call('amy', 'work'))[0].id, privateId)
  assert.equal((await call('teacher', 'work', { cid, uid: 'amy' })).length, 2)
  await assert.rejects(call('amy', 'topic', { title: 'x', url: 'javascript:x' }))
  db.close()
})
test('existing submissions remain readable before the screenshot migration', async () => {
  const { db, call, topic, save } = await fixture()
  await db.execute('ALTER TABLE cm_results RENAME TO pending_results')
  const version = await call('amy', 'save', save)
  const params = { topic, version, uid: 'amy' }
  assert.equal((await call('teacher', 'version', params)).code, save.code)
  assert.equal((await call('amy', 'history', { topic, latest: true })).latest.code, save.code)
  await assert.rejects(
    call('amy', 'save', { ...save, request: randomUUID(), screenshot: 'test' }),
    (err: Problem) => err.status === 503,
  )
  assert.equal((await call('amy', 'history', { topic })).length, 1)
  db.close()
})
test('draft secrecy, immutable submissions, retry, timing and feedback', async () => {
  const { db, call, cid, join, topic, save } = await fixture()
  await join('ben', 2)
  for (const filename of [undefined, 'bad.exe', '../a.py']) {
    await assert.rejects(call('amy', 'save', { ...save, filename, request: randomUUID() }))
  }
  await assert.rejects(
    call('amy', 'save', { ...save, request: randomUUID(), screenshot: 'data:text/html;base64,SGk=' }),
  )
  const draft = await call('amy', 'save', { ...save, request: randomUUID(), submit: false })
  await denied(call('teacher', 'version', { uid: 'amy', version: draft, topic }))
  const first = await call('amy', 'save', save)
  assert.equal(await call('amy', 'save', save, 101), first)
  await call('amy', 'save', { ...save, request: randomUUID(), code: 'updated' }, 120)
  await call('ben', 'save', { ...save, request: randomUUID() }, 110)
  const { sent } = await call('teacher', 'board', { cid })
  assert.equal(sent.length, 2)
  assert.equal(sent.find((s: any) => s.uid === 'amy').firstSent, 100)
  assert.equal(sent.find((s: any) => s.uid === 'ben').firstSent, 110)
  const params = { topic, uid: 'amy', version: first }
  assert.equal((await call('teacher', 'history', params)).length, 2)
  assert.equal((await call('teacher', 'work', { cid, uid: 'amy' }))[0].versions, 2)
  await call('teacher', 'comment', { ...params, body: 'Hi' })
  const record = await call('amy', 'version', params)
  assert.equal(record.comments[0].student, 0)
  assert.equal(record.code, save.code)
  db.close()
})
test('authenticated sessions, cookie invalidation and blocked legacy requests', async () => {
  const { db } = await fixture()
  process.env.GOOGLE_CLIENT_ID = 'test.apps.googleusercontent.com'
  const handler = makeHandler(
    () => db,
    async (token, audience) => {
      assert.equal(audience, process.env.GOOGLE_CLIENT_ID)
      if (token === 'new') return { id: 'fresh', name: 'Fresh' }
      if (token !== 'test') throw new Problem(401, 'bad')
      return { id: 'amy', name: 'amy' }
    },
  )
  let cookie = '',
    account = ''
  async function post(action: string, args: any[] = [], header = '1', mode = 'student') {
    let data: any
    const res = {
      statusCode: 0,
      setHeader(k: string, v: string) {
        if (k === 'Set-Cookie' && ['login', 'password', 'register'].includes(action)) cookie = v.split(';')[0]
      },
      end(value: string) {
        data = JSON.parse(value)
      },
    }
    await handler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-codementor': header, 'x-account': account, cookie },
        body: { action, args, mode },
      } as any,
      res as any,
    )
    return { data, status: res.statusCode }
  }
  assert.equal((await post('home')).status, 401)
  assert.equal((await post('login', ['teacher', 'password'])).status, 401)
  const login = await post('login', ['test'])
  assert.equal(login.status, 200)
  assert.equal((await post('home')).status, 401)
  account = login.data.id
  assert.equal((await post('home')).status, 200)
  assert.equal((await post('home', [], '')).status, 403)
  assert.equal((await post('logout')).status, 200)
  assert.equal((await post('home')).status, 401)
  for (const address of ['teacher@code.mentor', 'student@code.mentor']) {
    assert.equal((await post('register', [address, 'longpassword', 'longpassword'])).status, 400)
    assert.equal((await post('password', [address, 'invalid'])).data.error, '帳號或密碼錯誤')
  }
  assert.equal((await post('register', ['tester@gmail.com', 'invalid', 'invalid'])).status, 400)
  const args = ['Co.der01@gmail.com', 'example-12345', 'example-12345']
  assert.equal((await post('register', args.slice(0, 2))).status, 400)
  assert.equal((await post('register', [args[0], args[1], 'wrong'])).status, 400)
  assert.equal((await post('register', ['coder01@example.com', args[1], args[1]])).status, 400)
  const created = await post('register', args)
  assert.equal(created.status, 200)
  account = created.data.id
  const classArgs = [{ title: 'A' }]
  assert.equal((await post('create', classArgs)).status, 403)
  const room = await post('create', classArgs, '1', 'teacher')
  assert.equal(room.status, 200)
  assert.equal((await post('join', [], '1', 'teacher')).status, 403)
  assert.equal((await post('topic', classArgs, '1', 'teacher')).status, 403)
  assert.equal((await post('topic', classArgs)).status, 200)
  assert.equal(created.data.canLink, true)
  assert.equal((await post('register', args)).status, 409)
  assert.equal((await post('link', ['test'])).status, 409)
  assert.equal((await post('link', ['new'])).status, 200)
  await post('logout')
  assert.equal((await post('password', [args[0], 'incorrect!'])).status, 400)
  assert.equal((await post('password', ['coder01@gmail.com', args[1]])).data.id, account)
  await post('logout')
  const linked = await post('login', ['new'])
  assert.equal(linked.data.id, account)
  assert.equal(linked.data.canLink, false)
  assert.equal((await post('home')).status, 200)
  db.close()
})
test('Gemini response is validated', async (t) => {
  process.env.GEMINI_API_KEY = 'test'
  const result = { timeComplexity: 'O(n)', spaceComplexity: 'O(1)', aiSuggestion: 'test' }
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] }),
  )
  assert.deepEqual(await analyze('x', 'y'), result)
})
test('practice editing and deletion are limited to the owner; teacher deadlines use original submission', async () => {
  const { db, call, cid, topic, save } = await fixture()
  const own = await call('amy', 'topic', { title: 'personal' })
  await call('amy', 'editTopic', { topic: own, title: 'changed' })
  assert.equal((await call('amy', 'work'))[0].title, 'changed')
  await denied(call('teacher', 'deletePractice', { topic: own }))
  await denied(call('amy', 'deletePractice', { topic }))
  await call('amy', 'deletePractice', { topic: own })
  assert.equal((await call('amy', 'work')).length, 0)
  assert.equal((await call('amy', 'home'))[0].pending, 1)
  await call('amy', 'save', save)
  assert.equal((await call('amy', 'home'))[0].pending, 0)
  await call('teacher', 'editTopic', { cid, topic, title: 'changed', task: true, due: 90 })
  assert.equal((await call('amy', 'work', { cid }))[0].firstSent, 100)
  db.close()
})
test('dashboard, review, membership, migration and private completion', async () => {
  const { db, call, cid, join, save } = await fixture()
  await join('ben', 2)
  const topic = await call('amy', 'topic', { title: 'A', cid, category: '陣列', code: 'x' })
  const personal = await call('amy', 'topic', { title: 'B' })
  await install(db)
  const snapshot = await call('amy', 'history', { topic, latest: true })
  assert.equal(snapshot.latest.code, 'x')
  assert.equal(snapshot.list.length, 1)
  await assert.rejects(call('teacher', 'review', { topic, approve: true, revision: -1 }), /已變更/)
  const view = (u: string) => call(u, 'dashboard')
  const item = async () => (await view('amy')).items.find((x: any) => x.id === topic)
  assert.equal((await item()).status, '待審核')
  assert.equal(
    (await view('ben')).items.some((x: any) => x.id === topic),
    false,
  )
  assert.equal((await view('teacher')).items.length, 1)
  assert.equal((await view('amy')).members.length, 2)
  await denied(call('ben', 'review', { topic, approve: true }))
  await denied(call('amy', 'settings', { cid, title: 'bad' }))
  await denied(call('teacher', 'complete', { topic: personal, done: true }))
  await call('amy', 'complete', { topic: personal, done: true })
  assert.equal((await view('amy')).items.find((x: any) => x.id === personal).status, '已完成')
  await call('teacher', 'review', { topic, approve: false, reason: '補說明' })
  assert.equal((await item()).reason, '補說明')
  await call('amy', 'editTopic', { topic, cid, title: 'A2' })
  assert.equal((await item()).status, '待審核')
  await call('teacher', 'review', { topic, approve: true })
  assert.equal((await item()).status, '已核准')
  const saved = await call('amy', 'save', { ...save, topic, submit: false, withHistory: true })
  assert.equal(saved.list[0].id, saved.id)
  assert.equal((await item()).status, '待審核')
  await call('teacher', 'settings', { cid, title: '嗨', description: '介紹' })
  assert.equal((await view('amy')).classes[0].description, '介紹')
  await call('amy', 'leave', { cid })
  assert.equal((await view('amy')).items.length, 1)
  assert.equal((await view('teacher')).items.length, 0)
  await join('amy', 1)
  assert.equal((await item()).category, '陣列')
  db.close()
})

test('assignment decisions follow the submitted version and remain private', async () => {
  const { db, call, cid, save, topic, join } = await fixture()
  await join('ben', 2)
  const version = await call('amy', 'save', save)
  const decision = { topic, uid: 'amy', version, approve: false, reason: '補說明' }
  await denied(call('ben', 'review', decision))
  await assert.rejects(call('teacher', 'review', { ...decision, reason: '  ' }))
  await call('teacher', 'review', decision)
  const status = async (user: string) => (await call(user, 'dashboard')).items[0].status
  assert.equal(await status('amy'), '已退回')
  assert.equal(await status('ben'), '待繳交')
  await call('amy', 'save', { ...save, request: randomUUID(), submit: false })
  assert.equal(await status('amy'), '已退回')
  const next = await call('amy', 'save', { ...save, request: randomUUID() })
  assert.equal(await status('amy'), '待審核')
  await assert.rejects(call('teacher', 'review', decision))
  await call('teacher', 'review', { ...decision, version: next, approve: true, reason: '好' })
  assert.equal(await status('amy'), '已核准')
  await assert.rejects(call('teacher', 'review', { ...decision, version: next }))
  assert.equal((await call('amy', 'version', { topic, version: next })).comments.length, 1)
  await denied(call('amy', 'archive', { cid }))
  await call('teacher', 'archive', { cid })
  await denied(call('amy', 'history', { topic }))
  assert.equal((await call('teacher', 'dashboard')).classes.length, 0)
  db.close()
})
