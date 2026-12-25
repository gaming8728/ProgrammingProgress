import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { createClient } from '@libsql/client'
import { install } from '../server/schema.ts'
import { classroom } from '../server/classroom.ts'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const db = createClient({ url: 'file::memory:' })
await install(db)
for (const id of ['teacher', 'amy'])
  await db.execute({ sql: 'insert into cm_users values(?,?)', args: [id, id] })
const call = (id, action, p = {}) => classroom(db, id, action, p)
const cid = await call('teacher', 'create', { title: '嗨' })
const { invite } = await call('teacher', 'board', { cid })
for (let i = 1; i <= 7; i++)
  await call(i === 1 ? 'amy' : 'student' + i, 'join', {
    invite,
    seat: i,
    name: '學生' + i,
    number: String(i),
  })
await install(db)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  page.setDefaultTimeout(3000)
  let user = 'amy'
  let signedIn = true
  const calls = []
  page.on('pageerror', (e) => console.error(e.message))
  page.on('dialog', (d) => d.accept())
  await page.route('**/*', async (r) => {
    const u = new URL(r.request().url())
    if (u.hostname === 'accounts.google.com')
      return r.fulfill({
        contentType: 'application/javascript',
        body: 'window.google={accounts:{id:{initialize(o){window.signIn=o.callback},renderButton(){}}}}',
      })
    if (u.hostname !== 'example.test') return r.abort()
    if (u.pathname === '/api/app') {
      const { action, args } = r.request().postDataJSON()
      calls.push(action)
      if (action === 'login') {
        signedIn = true
        return r.fulfill({json:{id:user,name:user}})
      }
      try {
        return await r.fulfill({
          json:
            action === 'session'
              ? { clientId: 'test', user: signedIn ? { id: user, name: user } : null }
              : await call(user, action, args[0]),
        })
      } catch (e) {
        console.error(action, e)
        return r.fulfill({ status: 400, json: { error: e.message } })
      }
    }
    return r.fulfill({
      path: 'dist/' + (u.pathname.startsWith('/assets/') ? u.pathname.slice(1) : 'index.html'),
    })
  })
  const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const see = (s) => page.getByText(s, { exact: false }).first().waitFor()
  const ready = () => page.locator('main[aria-busy=false]').waitFor()
  async function check(name) {
    await ready()
    const w = await page.evaluate(() => document.documentElement.scrollWidth)
    assert.equal(w, 390, name)
    console.log(name, w)
  }
  const base = 'https://example.test'
  await page.goto(base)
  await see('新增第一題練習')
  await check('home')
  calls.length = 0
  await button('切換明暗')
  await page.locator('.private').click()
  await button('新增第一題練習')
  await page.locator('.dialog .primary').click()
  await see('請填寫標題')
  assert.deepEqual(calls, [])
  await button('取消')
  await button('陣列')
  await check('dialog')
  await page.locator('.dialog input').first().fill('練習甲')
  await page.locator('.dialog .primary').click()
  await button('標記完成')
  await ready()
  await check('private')
  calls.length = 0
  await button('我的教室')
  await see('已完成 1 題')
  await page.locator('.card:not(.private)').click()
  await see('我是學生')
  await check('class')
  assert.deepEqual(calls, [])
  await button('字串')
  await see('將新增到：嗨')
  await page.locator('.dialog input').first().fill('練習乙')
  await page.locator('.dialog .primary').click()
  await see('字串 · 待審核')
  await page.reload()
  await see('字串 · 待審核')
  assert.equal(await page.title(), '嗨 · CodeMentor')
  await page.locator('.tools input').fill('無結果')
  await button('清除篩選')
  await page.locator('.exercise .item').click()
  await see('版本名稱')
  await check('workspace')
  await page.goBack()
  await see('字串 · 待審核')
  user = 'teacher'
  await page.goto(base)
  await button('嗨 · 待審核 1')
  await check('review')
  await button('複製邀請碼')
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), invite)
  await button('重設代碼')
  await ready()
  assert.notEqual((await call(user, 'board', { cid })).invite, invite)
  await button('退回')
  await page.locator('.dialog textarea').fill('請補說明')
  await page.locator('.dialog .primary').click()
  await ready()
  user = 'amy'
  await page.goto(base + '/classes/' + cid)
  await see('請補說明')
  await button('編輯後重新送審')
  await page.locator('.dialog input').first().fill('修正')
  await button('儲存並重新送審')
  await see('字串 · 待審核')
  user = 'teacher'
  await page.reload()
  await button('核准')
  await see('字串 · 已核准')
  user = 'amy'
  await page.goto(base + '/private')
  await see('練習甲')
  await button('我的教室')
  await see('已完成 2 題')
  await page.locator('.card:not(.private)').click()
  await see('我是學生')
  assert.equal(await page.getByText('複製邀請碼').count(), 0)
  await page.locator('summary').first().click()
  await see('學生7')
  await button('退出班級')
  await see('我的教室')
  assert.equal((await call('amy', 'dashboard')).items.length, 1)
  await call('amy', 'topic', { title: 'Alpha', category: '字串' })
  await call('amy', 'topic', { title: 'Beta', category: '迴圈' })
  await page.goto(base + '/private')
  await see('Alpha')
  calls.length = 0
  await page.locator('.tools select').last().selectOption({ label: '標題' })
  await see('Beta')
  const titles = await page.locator('.exercise strong').allTextContents()
  assert.ok(titles.indexOf('Alpha') < titles.indexOf('Beta'))
  await page.locator('.tools select').first().selectOption({ label: '迴圈' })
  assert.deepEqual(await page.locator('.exercise strong').allTextContents(), ['Beta'])
  await page.locator('.tools input').fill('迴')
  await see('Beta')
  await button('新增練習')
  await page.keyboard.press('Escape')
  await page.locator('.dialog').waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), '新增練習')
  assert.deepEqual(calls, [])
  signedIn = false
  await page.goto(base + '/private')
  await see('重試登入')
  await page.evaluate(() => window.signIn({credential:'test'}))
  await see('練習甲')
  assert.equal(await page.title(), '私人練習 · CodeMentor')
  assert.equal(page.url(), base + '/private')
  console.log('browser flow passed, local navigation and filters made zero API calls')
} finally {
  await browser.close()
  db.close()
}
