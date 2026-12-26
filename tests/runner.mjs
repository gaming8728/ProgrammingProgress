import { preview } from 'vite'
import { chromium } from 'playwright-core'
import { readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
const server = await preview({ preview: { host: '127.0.0.1' } })
try {
  const page = await browser.newPage()
  await page.goto(server.resolvedUrls.local[0] + 'runtime/runtime-manifest.v1.json')
  const file = readdirSync('dist/assets').find((f) => /^runner-.*js$/.test(f))
  for (const [language, code] of Object.entries({
    python: 'print(int(input())+1)',
    c: '#include <stdio.h>\nint main(){int x;scanf("%d",&x);printf("%d",x+1);}',
    cpp: '#include <iostream>\nint main(){int x;std::cin>>x;std::cout<<x+1;}',
  })) {
    const result = await page.evaluate(
      ({ file, language, code }) =>
        new Promise((resolve) => {
          const worker = new Worker('/assets/' + file, { type: 'module' })
          worker.onmessage = (e) => {
            resolve(e.data)
            worker.terminate()
          }
          worker.onerror = (e) => resolve(e.message)
          worker.postMessage({ language, code, input: '41\n' })
          setTimeout(() => resolve('timeout'), 60000)
        }),
      { file, language, code },
    )
    console.log(language, result)
    assert.equal(result.trim(), '結束代碼 0\n42')
  }
} finally {
  await browser.close()
  await server.close()
}
