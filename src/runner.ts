import { WASI } from '@runno/wasi'
import { createCompiler } from '@live-codes/clang-wasm'

self.onmessage = async ({ data: { language, code, input } }) => {
  let output = ''
  const write = (s: string) => {
    output += s
    if (output.length > 64000) throw Error('輸出超過限制')
  }
  try {
    let exitCode
    if (language === 'python') {
      const result = await WASI.start(fetch('/runtime/python.wasm'), {
        args: ['python', '-c', code],
        stdin: (max: number) => {
          if (!input) return null
          const chunk = input.slice(0, Math.max(1, Math.floor(max / 4)))
          input = input.slice(chunk.length)
          return chunk
        },
        stdout: write,
        stderr: write,
      })
      exitCode = result.exitCode
    } else {
      const compiler = await createCompiler(language, { baseUrl: new URL('/runtime/', location.href) })
      const result = await compiler.run(code, input)
      write(result.output || String(result.errors || ''))
      exitCode = result.exitCode
    }
    self.postMessage('結束代碼 ' + exitCode + '\n' + output)
  } catch (error) {
    self.postMessage(('執行失敗 ' + String(error) + '\n' + output).slice(0, 64000))
  }
}
