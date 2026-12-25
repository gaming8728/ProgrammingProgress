import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import { createClient, type Client } from '@libsql/client/web'
import { classroom, check, Problem } from '../server/classroom.js'
import { analyze } from '../server/ai.js'

const google = new OAuth2Client()
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
let db: Client
function connect() {
  return (db ??= createClient({
    url: process.env.TURSO_DATABASE_URL!.trim(),
    authToken: process.env.TURSO_AUTH_TOKEN!.trim(),
  }))
}
async function identity(credential: string, audience: string) {
  const ticket = await google.verifyIdToken({ idToken: credential, audience }).catch(() => null)
  const info = ticket?.getPayload()
  check(info?.sub, 'Google 登入驗證失敗', 401)
  return { id: info.sub, name: info.name || '使用者' }
}
export function makeHandler(open: () => Client, verify: typeof identity) {
  return async (req: IncomingMessage & { body?: any }, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'private, no-store')
    function send(status: number, data: unknown) {
      res.statusCode = status
      res.end(JSON.stringify(data))
    }
    try {
      check(
        req.method === 'POST' &&
          req.headers['x-codementor'] === '1' &&
          req.headers['content-type']?.startsWith('application/json'),
      )
      const { action, args } = req.body || {}
      check(typeof action === 'string' && Array.isArray(args), '無效請求', 400)
      const cookie = req.headers.cookie?.match(/(?:^|;\s*)cm_session=([a-f0-9]{64})/)?.[1] || ''
      const hash = digest(cookie)
      const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
      const db = open()
      const setCookie = (value: string, seconds: number) =>
        res.setHeader(
          'Set-Cookie',
          'cm_session=' +
            value +
            '; Path=/; SameSite=Lax; HttpOnly; Max-Age=' +
            seconds +
            (process.env.VERCEL ? '; Secure' : ''),
        )
      if (action === 'logout') {
        await db.execute({ sql: 'DELETE FROM cm_sessions WHERE token=?', args: [hash] })
        setCookie('', 0)
        return send(200, null)
      }
      if (action === 'login') {
        check(clientId, '尚未設定 Google 登入', 503)
        check(typeof args[0] === 'string' && args[0].length < 10000, '憑證無效', 400)
        const profile = await verify(args[0], clientId)
        const token = randomBytes(32).toString('hex')
        const lifetime = 7 * 86400
        await db.batch(
          [
            {
              sql: 'INSERT INTO cm_users VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name',
              args: [profile.id, profile.name],
            },
            { sql: 'DELETE FROM cm_sessions WHERE token=? OR expires<=?', args: [hash, Date.now()] },
            {
              sql: 'INSERT INTO cm_sessions VALUES(?,?,?)',
              args: [digest(token), profile.id, Date.now() + lifetime * 1000],
            },
          ],
          'write',
        )
        setCookie(token, lifetime)
        return send(200, { id: digest(profile.id), name: profile.name })
      }
      const user = cookie
        ? (
            await db.execute({
              sql: 'SELECT u.* FROM cm_users u JOIN cm_sessions s ON u.id=s.uid WHERE s.token=? AND expires>?',
              args: [hash, Date.now()],
            })
          ).rows[0]
        : null
      if (action === 'session')
        return send(200, { clientId, user: user ? { id: digest(String(user.id)), name: user.name } : null })
      check(user, '登入已逾期，請重新登入', 401)
      const uid = String(user.id)
      check(req.headers['x-account'] === digest(uid), '帳號已變更，請重新登入', 401)
      if (action === 'analyze') {
        const [code, title] = args
        check(
          typeof code === 'string' &&
            code.length <= 32000 &&
            typeof title === 'string' &&
            title.length <= 500,
          '程式過長',
          400,
        )
        const period = Math.floor(Date.now() / 3600000)
        const usage = await db.execute({
          sql: 'INSERT INTO cm_usage VALUES(?,?,1) ON CONFLICT(uid,period) DO UPDATE SET total=total+1 RETURNING total',
          args: [uid, period],
        })
        check(Number(usage.rows[0].total) <= 30, '已達每小時分析上限', 429)
        return send(200, await analyze(code, title))
      }
      return send(200, await classroom(db, uid, action, args[0] || {}))
    } catch (e) {
      if (e instanceof Problem) return send(e.status, { error: e.message })
      if (e instanceof Error && e.message === 'gemini-quota') return send(429, { error: 'Gemini 額度不足' })
      return send(502, { error: '連線失敗，請稍後重試' })
    }
  }
}
export default makeHandler(connect, identity)
