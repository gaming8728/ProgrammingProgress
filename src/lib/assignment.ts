export function validLink(value: unknown) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false
  try {
    return !!new URL(value).hostname
  } catch {
    return false
  }
}
export function defaults() {
  return {
    language: 'python',
    starter: '',
    testUrl: '',
    required: false,
    category: '',
    cases: [] as { input: string; expected: string }[],
  }
}
const marker = '\n\n[CodeMentor:v1] '
export function encode(text: string, settings: ReturnType<typeof defaults>) {
  return (text || '') + marker + JSON.stringify(settings)
}
export function decode(text = '') {
  const pos = text.lastIndexOf(marker)
  if (pos >= 0) {
    try {
      const config = JSON.parse(text.slice(pos + marker.length))
      if (
        ['python', 'c', 'cpp'].includes(config.language) &&
        Array.isArray(config.cases) &&
        config.cases.every((x: any) => typeof x.input === 'string' && typeof x.expected === 'string')
      ) {
        if (!validLink(config.testUrl)) config.testUrl = ''
        return { text: text.slice(0, pos), config: config as ReturnType<typeof defaults> }
      }
    } catch {
      /* Keep legacy descriptions readable. */
    }
  }
  return { text, config: defaults() }
}
