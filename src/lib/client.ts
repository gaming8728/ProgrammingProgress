import { ref } from 'vue'
export const mode = ref<'student' | 'teacher' | ''>('')
export const account = ref('')
export const expired = ref(false)
export const warning = ref('')
export async function api<T = any>(action: string, ...args: unknown[]): Promise<T> {
  let res
  try {
    res = await fetch('/api/app', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CodeMentor': '1', 'X-Account': account.value },
      body: JSON.stringify({ action, args, mode: mode.value }),
      signal: AbortSignal.timeout(35000),
    })
  } catch {
    throw Error('連線中斷，請檢查網路並重試')
  }
  if (res.status === 401 && action !== 'login') expired.value = true
  const data = await res.json().catch(() => ({ error: '服務暫時無法使用' }))
  if (!res.ok) throw Error(action === 'analyze' ? String(res.status) : data?.error || '操作失敗，請重試')
  return data
}
export function message(e: unknown) {
  warning.value = e instanceof Error ? e.message : '操作失敗'
}
export function time(t: number) {
  return new Date(t).toLocaleString('zh-TW', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
export function state(sent: number | null, due: number) {
  return !sent ? '未交' : sent <= due ? '準時' : '遲交'
}
