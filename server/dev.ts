import { createServer } from 'vite'
import productionHandler from '../api/app.js'
import { createServer as http } from 'node:http'

const handler = process.argv.includes('--demo')
  ? await (await import('./demo.js')).demoHandler()
  : productionHandler
const vite = await createServer({ server: { middlewareMode: true } })
http(async (req, res) => {
  if (req.url !== '/api/app') return vite.middlewares(req, res)
  if (!['127.0.0.1:5187', 'localhost:5187'].includes(req.headers.host || '')) {
    res.writeHead(403).end()
    return
  }
  try {
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 1000000) {
        res.writeHead(413).end()
        return
      }
    }
    await handler(Object.assign(req, { body: JSON.parse(body || '{}') }), res)
  } catch {
    res.writeHead(400).end()
  }
}).listen(5187, '127.0.0.1', () => console.log('http://127.0.0.1:5187'))
