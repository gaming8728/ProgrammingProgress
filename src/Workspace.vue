<script setup lang="ts">
const copyText = (text: string) => navigator.clipboard.writeText(text)
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { ArrowLeft, History, X, Sparkles, Copy, ExternalLink } from '@lucide/vue'
import { decode } from './lib/assignment'
import Prism from 'prismjs'
import 'prismjs/components/prism-typescript'
import 'prismjs/components/prism-python'
import 'prismjs/components/prism-c'
import 'prismjs/components/prism-cpp'
import 'prismjs/themes/prism-tomorrow.css'
import { analyzeCodeWithAI } from './lib/aiAnalyzer'
import { api, message, warning, time } from './lib/client'
const props = defineProps<{
  topic: {
    id: string
    title: string
    description: string
    url: string
    owner: string | null
    due: number
    firstSent: number | null
  }
  status: string
  seat?: number
  revision?: number
  uid: string
  student?: string
  classTitle?: string
}>()
const emit = defineEmits(['saved', 'back', 'reviewed'])
const assignment = decode(props.topic.description)
const testIndex = ref(-1)
const test = computed(() => assignment?.config.cases[testIndex.value])
const previous = ref<string>()
const compare = ref(!!props.student)
const gutter = ref<HTMLElement>()
const diff = computed(() => {
  const a = previous.value?.split('\n') ?? [],
    b = code.value.split('\n')
  const rows: { line: string; sign: string; num: number }[] = []
  let i = 0,
    j = 0
  // Bound lookahead for large student files.
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      rows.push({ line: b[j]!, sign: ' ', num: ++j })
      i++
      continue
    }
    const add = b.slice(j, j + 60).indexOf(a[i]!)
    const remove = a.slice(i, i + 60).indexOf(b[j]!)
    if (j < b.length && (i === a.length || (add >= 0 && (remove < 0 || add < remove))))
      rows.push({ line: b[j]!, sign: '+', num: ++j })
    else rows.push({ line: a[i]!, sign: '-', num: ++i })
  }
  return rows
})
const scope = { topic: props.topic.id, uid: props.uid }
const history = ref<any[]>([]),
  version = ref(''),
  label = ref('初始解法'),
  code = ref(assignment.config.starter || ''),
  notes = ref(''),
  analysis = ref(''),
  comment = ref(''),
  comments = ref<any[]>([])
const first = ref(props.topic.firstSent),
  busy = ref(false),
  dirty = ref(false),
  hint = ref(''),
  language = ref(assignment?.config.language || 'typescript'),
  preview = ref(!!props.student)
const screenshot = ref('')
const resultDialog = ref<HTMLDialogElement>()
const imagePicker = ref<HTMLInputElement>()
function attachResult(event: Event) {
  const el = event.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  act(async () => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10000000)
      throw Error('請選擇 10 MB 內的 PNG、JPG 或 WebP 截圖')
    const bitmap = await createImageBitmap(file).catch(() => {
      throw Error('無法讀取圖片，請重新選擇截圖')
    })
    try {
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.9, 0.75, 0.55]) {
        const image = canvas.toDataURL('image/jpeg', quality)
        if (image.startsWith('data:image/jpeg;') && image.length <= 1000000) {
          screenshot.value = image
          return
        }
      }
      throw Error('截圖過大，請裁切至評分區域後再試')
    } finally {
      bitmap.close()
    }
  })
}
const filePicker = ref<HTMLInputElement>()
const filename = ref(''),
  input = ref(''),
  output = ref(''),
  running = ref(false)
const submittingWork = !props.student && !props.topic.owner
const missing = computed(() => {
  if (!filename.value)
    return code.value.trim() ? '請選擇最新的程式檔。線上編輯後需重新選檔。' : '請先選擇程式檔'
  if (assignment.config.required && !notes.value.trim()) return '請填寫解題思路'
  return ''
})
function detect(file: string) {
  return /\.py$/i.test(file) ? 'python' : file.endsWith('.c') ? 'c' : 'cpp'
}
async function upload(event: Event) {
  const element = event.target as HTMLInputElement
  const file = element.files?.[0]
  element.value = ''
  if (!file) return
  await act(async () => {
    if (!/^.+\.(py|c|cpp|cc|cxx)$/i.test(file.name) || file.name.length > 180 || file.size > 800000)
      throw Error('請選擇 800 KB 內的 Python、C 或 C++ 原始檔')
    const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (!source.trim() || source.includes('\0') || source.length > 200000)
      throw Error('請選擇非空白、20 萬字元內的 UTF-8 程式檔')
    if (code.value && code.value !== source && !confirm('以檔案內容取代目前程式碼？')) return
    code.value = source
    filename.value = file.name
    if (submittingWork) label.value = file.name.slice(0, 80)
    language.value = detect(file.name)
    dirty.value = true
    request = crypto.randomUUID()
    hint.value = ''
  })
}
let worker: Worker | undefined, timer: number
function stop(result = '') {
  worker?.terminate()
  worker = undefined
  clearTimeout(timer)
  running.value = false
  output.value = result
}
onUnmounted(() => stop())
watch(
  [code, input, language],
  () => {
    stop()
    scores.value = []
  },
  { flush: 'sync' },
)
function run(sample = input.value, done?: (s: string) => void) {
  const finish = (s: string) => {
    stop(s)
    done?.(s)
  }
  try {
    worker = new Worker(new URL('./runner.ts', import.meta.url), { type: 'module' })
    running.value = true
    output.value = '本機執行中，首次需下載約 26–29 MB…'
    worker.onmessage = (e) => finish(e.data)
    worker.onerror = (e) => finish(e.message || '無法載入執行環境')
    timer = window.setTimeout(() => finish('執行逾時'), 60000)
    worker.postMessage({ language: language.value, code: code.value, input: sample })
  } catch (e) {
    finish(String(e))
  }
}
const highlight = computed(() =>
  Prism.highlight(code.value, Prism.languages[language.value]!, language.value),
)
let request = crypto.randomUUID(),
  loading = false,
  lastSubmit = false
watch(
  [label, code, notes, analysis, screenshot],
  () => {
    if (!loading) {
      dirty.value = true
      request = crypto.randomUUID()
      hint.value = ''
    }
  },
  { flush: 'sync' },
)
watch(
  code,
  () => {
    if (!loading) {
      analysis.value = ''
      const hadFile = !!filename.value
      filename.value = ''
      if (hadFile) screenshot.value = ''
    }
  },
  { flush: 'sync' },
)
function leaving() {
  return busy.value || dirty.value || !!comment.value
}
function guard(e: BeforeUnloadEvent) {
  if (leaving()) e.preventDefault()
}
defineExpose({ leaving })
async function act(fn: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  warning.value = ''
  try {
    await fn()
  } catch (e) {
    message(e)
  } finally {
    busy.value = false
  }
}
async function load(id: string) {
  const v = await api('version', { ...scope, version: id })
  applyVersion(id, v)
}
function applyVersion(id: string, v: any) {
  previous.value = undefined
  const prior = history.value[history.value.findIndex((x) => x.id === id) + 1]
  if (prior)
    api('version', { ...scope, version: prior.id })
      .then((v) => {
        if (version.value === id) previous.value = v.code
      })
      .catch(() => {
        if (version.value === id) hint.value = '無法取得上一版'
      })
  loading = true
  stop()
  invalid.value = false
  scores.value = []
  version.value = id
  label.value = v.label
  code.value = v.code
  screenshot.value = v.screenshot || ''
  filename.value = v.filename || ''
  language.value = filename.value ? detect(filename.value) : assignment?.config.language || 'typescript'
  notes.value = v.notes
  analysis.value = v.analysis
  comments.value = v.comments
  comment.value = ''
  dirty.value = false
  hint.value = ''
  loading = false
  request = crypto.randomUUID()
}
function refresh() {
  act(async () => {
    const { list, latest } = await api('history', { ...scope, latest: true })
    history.value = list
    if (latest) applyVersion(latest.id, latest)
  })
}
onMounted(() => {
  window.addEventListener('beforeunload', guard)
  refresh()
})
onUnmounted(() => window.removeEventListener('beforeunload', guard))
function choose(id: string) {
  if (id !== version.value && (!leaving() || confirm('切換版本會捨棄未儲存的內容，確定切換？')))
    act(() => load(id))
}
function save(submit: boolean) {
  act(async () => {
    if (submit && assignment?.config.required && !notes.value.trim()) throw Error('請填寫解題思路')
    if (lastSubmit !== submit) {
      request = crypto.randomUUID()
      lastSubmit = submit
    }
    const { id, list } = await api('save', {
      withHistory: true,
      ...scope,
      request,
      submit,
      label: label.value,
      code: code.value,
      filename: filename.value,
      screenshot: screenshot.value || undefined,
      notes: notes.value,
      analysis: analysis.value,
    })
    history.value = list
    const sent = list.find((v: any) => v.id === id)?.sent
    if (sent && !first.value) first.value = sent
    previous.value = undefined
    compare.value = false
    if (sent || (props.topic.owner && props.classTitle)) currentStatus.value = '待審核'
    version.value = id
    comments.value = []
    dirty.value = false
    request = crypto.randomUUID()
    emit('saved')
    hint.value = sent ? '已繳交' : submittingWork ? '草稿已儲存，尚未繳交此版本。' : '已儲存新版本'
  })
}
function send() {
  act(async () => {
    const v = await api('comment', { ...scope, version: version.value, body: comment.value })
    comments.value = v.comments
    comment.value = ''
  })
}
function analyze() {
  act(async () => {
    const r = await analyzeCodeWithAI(code.value, props.topic.title)
    analysis.value = '時間 ' + r.timeComplexity + '　空間 ' + r.spaceComplexity + '\n' + r.aiSuggestion
  })
}

import StatusPill from './StatusPill.vue'
const currentStatus = ref(props.status)
const reviewable = computed(
  () =>
    currentStatus.value === '待審核' &&
    (version.value === history.value[0]?.id || (!!props.topic.owner && !history.value.length)),
)
const drawer = ref<HTMLDialogElement>(),
  invalid = ref(false)
const number = computed(() =>
  version.value ? history.value.length - history.value.findIndex((v) => v.id === version.value) : 0,
)
const actual = ref<string[]>([])
const scores = ref<boolean[]>([]),
  elapsed = ref(0)
const cases = assignment.config.cases
const supported = computed(() => ['python', 'cpp', 'c'].includes(language.value))
function suite() {
  const start = performance.now()
  scores.value = []
  function next() {
    const item = cases[scores.value.length]
    if (!item) return
    run(item.input, (result) => {
      actual.value[scores.value.length] = result.startsWith('結束代碼 0\n')
        ? result.slice(result.indexOf('\n') + 1)
        : result
      scores.value.push(
        result.startsWith('結束代碼 0\n') &&
          actual.value[scores.value.length]!.replaceAll('\r\n', '\n').trim() ===
            item.expected.replaceAll('\r\n', '\n').trim(),
      )
      elapsed.value = Math.round(performance.now() - start)
      next()
    })
  }
  next()
}
function review(approve: boolean) {
  invalid.value = !approve && !comment.value.trim()
  if (invalid.value) return
  act(async () => {
    await api('review', {
      ...scope,
      approve,
      reason: comment.value.trim(),
      version: version.value,
      revision: props.revision,
    })
    comment.value = ''
    busy.value = false
    emit('reviewed')
  })
}
</script>
<template>
  <header>
    <div class="row context">
      <button class="plain" @click="emit('back')">
        <ArrowLeft />{{ student ? '班級批改' : classTitle ? '班級教室' : '私人練習' }}
      </button>
      <strong class="spacer"
        >{{ topic.title }}{{ student ? ' · ' + student + '（座號 ' + seat + '）' : '' }}</strong
      ><StatusPill :status="currentStatus" />
      <template v-if="student"
        ><template v-if="reviewable"
          ><button class="danger" :disabled="busy" @click="review(false)">退回修正</button
          ><button class="primary" :disabled="busy" @click="review(true)">核准通過</button></template
        ></template
      >
      <template v-else
        ><small>{{ dirty ? '尚未儲存' : hint || (version ? '已儲存' : '') }}</small>
        <button v-if="!classTitle" class="plain" :disabled="busy || !label.trim()" @click="save(false)">
          儲存新版本
        </button>
        <button @click="drawer?.showModal()"><History />版本 {{ number ? 'v' + number : '' }}</button>
        <button
          v-if="classTitle && topic.owner"
          class="primary"
          :disabled="busy || !label.trim() || !code.trim()"
          @click="save(false)"
        >
          送出審核
        </button></template
      >
    </div>
  </header>
  <main class="split" :class="{ review: student }">
    <aside class="panel stack">
      <component
        :is="student ? 'details' : 'dialog'"
        ref="drawer"
        class="versions"
        @click.self="!student && drawer?.close()"
      >
        <summary v-if="student">共 {{ history.length }} 版 · 目前檢視 v{{ number }}</summary>
        <div v-else class="row">
          <h2 class="spacer">版本歷程 · 共 {{ history.length }} 版</h2>
          <button title="關閉" @click="drawer?.close()"><X /></button>
        </div>
        <button
          class="line plain"
          v-for="(v, i) in history"
          :class="{ chosen: version === v.id }"
          :disabled="busy"
          @click="
            () => {
              choose(v.id)
              !student && drawer?.close()
            }
          "
        >
          <code>v{{ history.length - i }}</code
          >{{ v.label }} {{ v.sent ? '· 已送審' : '' }} <small>{{ time(v.created) }}</small>
        </button>
      </component>
      <template v-if="!student"
        ><h2>題目說明 · {{ assignment.config.category }}</h2>
        <p class="description">{{ assignment.text || topic.title }}</p>
        <a v-if="topic.url" :href="topic.url" target="_blank" rel="noopener noreferrer"
          ><ExternalLink />開啟題目</a
        >
        <a
          v-if="assignment.config.testUrl"
          :href="assignment.config.testUrl"
          target="_blank"
          rel="noopener noreferrer"
          ><ExternalLink />開啟測資或評分網站</a
        >
        <p v-if="topic.due">{{ time(topic.due) }} 截止</p>
        <div v-if="cases.length" class="soft panel">
          <strong>範例測資</strong>
          <pre>{{ cases[0]?.input }} → {{ cases[0]?.expected }}</pre>
        </div></template
      >
      <section v-if="submittingWork" class="submission stack soft panel">
        <h2>繳交作業</h2>
        <div>
          <strong>程式檔</strong>
          <p>Python、C 或 C++ · UTF-8 · 最多 800 KB</p>
          <input
            ref="filePicker"
            type="file"
            hidden
            accept=".py,.c,.cpp,.cc,.cxx"
            :disabled="busy"
            @change="upload"
          />
          <div class="row">
            <button :disabled="busy" @click="filePicker?.click()">
              {{ filename ? '更換檔案' : '選擇程式檔' }}
            </button>
            <strong class="spacer">{{ filename }}</strong>
          </div>
        </div>
        <div v-if="cases.length" class="local-tests">
          <button v-if="!running" :disabled="busy || !filename || !supported" @click="suite">
            執行測試（{{ cases.length }} 筆）
          </button>
          <button
            v-else
            @click="
              () => {
                stop('已停止')
                scores = []
              }
            "
          >
            停止執行
          </button>
          <p role="status">
            {{
              running
                ? '本機執行中，首次需下載約 26–29 MB…'
                : scores.length
                  ? scores.filter(Boolean).length + '/' + cases.length + ' 通過'
                  : '測試只在這台裝置執行，結果不會送給老師。'
            }}
          </p>
          <details v-for="(pass, i) in scores" :key="i">
            <summary :class="{ danger: !pass }">測資 {{ i + 1 }} · {{ pass ? '通過' : '未通過' }}</summary>
            輸入
            <pre>{{ cases[i]?.input || '（空白）' }}</pre>
            預期輸出
            <pre>{{ cases[i]?.expected || '（空白）' }}</pre>
            實際輸出
            <pre>{{ actual[i] || '（空白）' }}</pre>
          </details>
        </div>
        <div>
          <strong>網站評分截圖（選填）</strong>
          <p>PNG、JPG 或 WebP，最多 10 MB。請先遮住個人資料。</p>
          <input
            hidden
            ref="imagePicker"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            :disabled="busy"
            @change="attachResult"
          />
          <button v-if="screenshot" class="result-thumb" @click="resultDialog?.showModal()">
            <img :src="screenshot" alt="放大評分截圖" />
          </button>
          <div class="row">
            <button :disabled="busy" @click="imagePicker?.click()">
              {{ screenshot ? '更換截圖' : '選擇截圖' }}
            </button>
            <button v-if="screenshot" :disabled="busy" @click="screenshot = ''">移除截圖</button>
          </div>
        </div>
        <label
          >解題思路{{ assignment.config.required ? '（必填）' : '（選填）' }}
          <textarea
            v-model="notes"
            :disabled="busy"
            rows="3"
            placeholder="你用了什麼方法？為什麼這樣做？"
            maxlength="20000"
          />
        </label>
        <p role="status">
          {{
            hint === '已繳交'
              ? '已繳交，等待老師批改。'
              : hint || missing || '已備妥，繳交後老師就能查看這個版本。'
          }}
        </p>
        <button class="primary" :disabled="busy || !!missing || hint === '已繳交'" @click="save(true)">
          {{ hint === '已繳交' ? '已繳交' : first ? '重新繳交' : '繳交作業' }}
        </button>
        <button class="plain" :disabled="busy || !code.trim()" @click="save(false)">
          儲存草稿（僅自己可見）
        </button>
      </section>
      <section v-if="student && screenshot">
        <h2>學生提供的評分截圖</h2>
        <button class="result-thumb" @click="resultDialog?.showModal()">
          <img :src="screenshot" alt="放大評分截圖" />
        </button>
      </section>
      <dialog class="result-view" ref="resultDialog" @click.self="resultDialog?.close()">
        <button @click="resultDialog?.close()">關閉截圖</button>
        <img v-if="screenshot" :src="screenshot" alt="網站評分結果" />
      </dialog>
      <label v-if="!submittingWork"
        >{{ student ? '學生' : '我的' }}解題思路 {{ assignment.config.required ? '（必填）' : ''
        }}<textarea v-model="notes" :readonly="!!student" :disabled="busy" rows="5" maxlength="20000" />
      </label>
      <details>
        <summary>複雜度分析</summary>
        <p class="description">{{ analysis || '尚無分析結果' }}</p>
        <template v-if="!student"
          ><button :disabled="busy || !code.trim()" @click="analyze"><Sparkles />Gemini 分析</button
          ><small>送出題名和程式碼，請勿包含密碼或金鑰。</small></template
        >
      </details>
      <section
        v-if="
          classTitle &&
          (student || comments.length || history.some((v) => v.id === version && v.sent) || topic.owner)
        "
        class="stack"
      >
        <h2>{{ student ? '撰寫批改回饋' : '老師批改紀錄' }}</h2>
        <p v-for="c in comments" class="description soft panel">
          {{ c.student ? '學生' : '老師' }} · {{ time(c.created) }}<br />{{ c.body }}
        </p>
        <template
          v-if="
            student ? reviewable : version && (topic.owner || history.find((v) => v.id === version)?.sent)
          "
        >
          <div v-if="student" class="row">
            <button
              v-for="tag in ['時間複雜度佳', '邊界條件清楚', '請補註解']"
              :disabled="busy"
              @click="comment = (comment + ' ' + tag).trim().slice(0, 1000)"
            >
              {{ tag }}
            </button>
          </div>
          <textarea
            v-model="comment"
            :disabled="busy"
            :maxlength="student ? 1000 : 4000"
            rows="5"
            :placeholder="student ? '填寫修改建議…' : '留言給老師…'"
          />
          <p v-if="invalid && !comment.trim()" class="danger" role="alert">
            退回修正前，請先填寫給學生的修改建議。
          </p>
          <button v-if="!student" :disabled="busy || !comment.trim() || dirty" @click="send">送出留言</button>
        </template>
      </section>
    </aside>
    <section class="console">
      <div class="row tools">
        <code class="spacer"
          >{{ filename || 'solve' }}
          {{ compare && previous !== undefined ? 'v' + (number - 1) + ' → v' + number : '' }}</code
        >
        <select v-if="!student" :disabled="!!filename" v-model="language" aria-label="語法高亮">
          <option v-for="l in ['typescript', 'javascript', 'python', 'cpp', 'c']">{{ l }}</option>
        </select>
        <button
          v-if="!student"
          @click="
            () => {
              compare = false
              preview = !preview
            }
          "
        >
          {{ preview ? '編輯' : '預覽' }}
        </button>
        <button v-if="previous !== undefined" @click="compare = !compare">
          {{ compare ? '查看原始碼' : '對照 v' + (number - 1) }}
        </button>
        <button
          title="複製"
          @click="
            act(async () => {
              await copyText(code)
              hint = '已複製'
            })
          "
        >
          <Copy />
        </button>
        <button
          v-if="!submittingWork && cases.length && supported"
          :disabled="running || !code.trim()"
          @click="suite"
        >
          執行測試
        </button>
      </div>
      <details v-if="!student && topic.owner" class="files">
        <summary>版本名稱與檔案上傳</summary>
        <div class="row">
          <label class="spacer">版本名稱<input v-model="label" :disabled="busy" maxlength="80" /></label
          ><input type="file" accept=".py,.c,.cpp,.cc,.cxx" :disabled="busy" @change="upload" />
        </div>
      </details>
      <p v-if="student && !version">尚無可審閱的版本。<button @click="refresh">重新讀取</button></p>
      <pre
        class="diff"
        v-if="compare && previous !== undefined"
      ><span v-for="r in diff" :class="{added:r.sign==='+',removed:r.sign==='-'}">{{String(r.num).padStart(4)}} {{r.sign}} {{r.line}}<br></span></pre>
      <div v-else class="source">
        <pre ref="gutter">{{
          code
            .split('\n')
            .map((_, n) => n + 1)
            .join('\n')
        }}</pre>
        <pre
          v-if="preview"
          class="editor"
          wrap="off"
          @scroll="gutter && (gutter.scrollTop = ($event.target as HTMLElement).scrollTop)"
        ><code v-html="highlight"/></pre>
        <textarea
          v-else
          class="editor"
          wrap="off"
          @scroll="gutter && (gutter.scrollTop = ($event.target as HTMLElement).scrollTop)"
          aria-label="程式碼"
          v-model="code"
          :disabled="busy"
          spellcheck="false"
          placeholder="// 從這裡開始寫程式"
          maxlength="200000"
        />
      </div>

      <details class="tests">
        <summary>
          {{
            running
              ? '執行中…'
              : scores.length && !submittingWork
                ? scores.filter(Boolean).length + '/' + cases.length + ' 通過 · ' + elapsed + 'ms'
                : '測試案例 · ' + cases.length + ' 筆'
          }}　展開測資
        </summary>
        <div class="row" v-for="(x, i) in cases">
          <button
            @click="
              () => {
                testIndex = i
                input = x.input
              }
            "
          >
            案例 {{ i + 1 }}</button
          ><code>{{ x.input }} → {{ x.expected }}</code
          >{{ scores[i] === undefined ? '' : scores[i] ? '通過' : '未通過' }}
        </div>
        <label>標準輸入<textarea v-model="input" rows="2" maxlength="32000" /></label>
        <button
          v-if="running"
          @click="
            () => {
              stop('已停止')
              scores = []
            }
          "
        >
          停止執行</button
        ><button v-else :disabled="!supported || !code.trim()" @click="run()">本機測試</button>
        <p v-if="test">預期輸出 {{ test.expected }}</p>
        <pre>{{ output }}</pre>
      </details>
    </section>
  </main>
</template>
