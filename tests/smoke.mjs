import assert from 'node:assert/strict'
const base = process.argv[2] || 'http://127.0.0.1:5187'
const html = await (await fetch(base)).text()
const path = html.match(/src="([^"]+\.js)"/)?.[1]
assert.ok(path)
const js = await (await fetch(new URL(path, base))).text()
assert.ok(js.includes('accounts.google.com/gsi/client'))
for (const k of [
  'TURSO_AUTH_TOKEN',
  'GEMINI_API_KEY',
  'SESSION_SECRET',
  'STUDENT_PASSWORD',
  'TEACHER_PASSWORD',
]) {
  if (process.env[k]) assert.ok(!js.includes(process.env[k]), k)
}
async function post(action, args = [], expected = 200) {
  const res = await fetch(base + '/api/app', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CodeMentor': '1' },
    body: JSON.stringify({ action, args }),
  })
  console.log(action, res.status)
  assert.equal(res.status, expected)
  return res.json()
}
const s = await post('session')
assert.equal(s.user, null)
assert.ok(s.clientId && s.clientId === process.env.GOOGLE_CLIENT_ID?.trim())
await post('home', [], 401)
await post('login', ['student', 'invalid'], 401)
await post('login', ['malformed'], 401)
await post('getProblems', [], 401)
console.log('Google configuration and anonymous checks passed')
