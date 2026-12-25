<script setup lang="ts">
import { onMounted, ref, nextTick } from 'vue'
import { CodeXml, LogOut, Moon, Sun } from '@lucide/vue'
import Classroom from './Classroom.vue'
import { account, expired, api, message, warning } from './lib/client'
const name = ref(''),
  loginBox = ref<HTMLElement>(),
  loading = ref(true),
  dark = ref(localStorage.theme === 'dark')
function theme() {
  document.documentElement.classList.toggle('dark', dark.value)
  localStorage.theme = dark.value ? 'dark' : 'light'
}
theme()
function toggleTheme() {
  dark.value = !dark.value
  theme()
}
let googleId = ''
const popup = new URLSearchParams(window.location.search).get('signin') === 'popup'
const status = ref('')
const ready = ref(false)
function switchLogin() {
  if (account.value) return
  const url = new URL(window.location.href)
  if (popup) url.searchParams.delete('signin')
  else url.searchParams.set('signin', 'popup')
  window.location.replace(url.href)
}
function showButton() {
  const google = (window as any).google
  if (!google?.accounts?.id || !loginBox.value) throw Error('Google 登入元件無法使用。')
  google.accounts.id.initialize({
    client_id: googleId,
    use_fedcm_for_button: !popup,
    callback: async ({ credential }: { credential: string }) => {
      status.value = '正在驗證 Google 帳號…'
      try {
        const u = await api('login', credential)
        if (account.value && account.value !== u.id) {
          await api('logout')
          warning.value = '請選擇原帳號以復原未儲存的內容。'
          return
        }
        warning.value = ''
        account.value = u.id
        name.value = u.name
        expired.value = false
      } catch (e) {
        message(e)
      } finally {
        status.value = ''
      }
    },
  })
  renderButton()
}
function renderButton() {
  if (!loginBox.value) return
  loginBox.value.replaceChildren()
  status.value = ''
  ;(window as any).google.accounts.id.renderButton(loginBox.value, {
    click_listener: () => {
      warning.value = ''
      status.value = '等待 Google 確認… 若未出現帳號選單，請允許彈出式視窗後再試。'
    },
    theme: 'outline',
    size: 'large',
    width: 260,
    locale: 'zh_TW',
  })
  ready.value = true
}
async function start() {
  loading.value = true
  warning.value = ''
  try {
    const { user, clientId } = await api('session')
    if (user) {
      account.value = user.id
      name.value = user.name
    }
    googleId = clientId
    if (!clientId) throw Error('尚未設定 Google 登入，請聯絡管理員。')
    await nextTick()
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = () => {
      try {
        showButton()
      } catch (e) {
        message(e)
      }
    }
    s.onerror = () => {
      if (!account.value || expired.value)
        warning.value = '無法載入 Google 登入，請檢查網路或內容封鎖設定後重試。'
    }
    document.head.appendChild(s)
  } catch (e) {
    message(e)
  } finally {
    loading.value = false
  }
}
async function logout() {
  if (!confirm('確定登出？尚未儲存的內容將會捨棄。')) return
  try {
    await api('logout')
    location.replace(location.pathname)
  } catch (e) {
    message(e)
  }
}
onMounted(start)
</script>
<template>
  <header>
    <div class="wrap row">
      <strong class="logo"><CodeXml />CodeMentor</strong><span class="spacer"></span
      ><span v-if="!expired" class="muted">{{ name }}</span
      ><button class="icon" title="切換明暗" aria-label="切換明暗" @click="toggleTheme">
        <Sun v-if="dark" /><Moon v-else /></button
      ><button v-if="account" class="plain" @click="logout"><LogOut />登出</button>
    </div>
  </header>
  <div v-if="warning" class="alert" role="alert" @click="warning = ''">{{ warning }}　×</div>
  <main v-show="!account || expired" class="landing wrap">
    <section>
      <small>CODEMENTOR　/　程式學習教室</small>
      <h1>{{ expired ? '重新登入，繼續編輯' : '每一版，都是進步。' }}</h1>
      <p>
        {{
          expired
            ? '請使用原帳號登入。未儲存的內容仍在此分頁，請勿重新整理。'
            : '管理班級作業、記錄解題思路，和老師一起回顧每一次修改。'
        }}
      </p>
      <div v-if="loading" class="skeleton" aria-label="正在確認登入狀態"></div>
      <button v-else-if="!googleId" @click="start">重新連線</button>
      <div ref="loginBox" class="google"></div>
      <div role="status" aria-live="polite">{{ status }}</div>
      <div v-if="!loading && googleId" class="row">
        <button v-if="!ready" class="plain" @click="start">重新載入 Google 登入</button>
        <button v-else class="plain" @click="renderButton">重試登入</button>
        <button v-if="!account" class="plain" @click="switchLogin">
          {{ popup ? '改用瀏覽器登入' : '改用彈出式視窗' }}
        </button>
      </div>
    </section>
    <div class="art" aria-hidden="true">
      <div>
        <i></i><i></i><i></i>
        <pre><b>function</b> solve(input) {
  <b>const</b> steps = []
  <em>// 找到自己的解法</em>
  <b>return</b> steps
}</pre>
        <span>✓　已儲存新版本</span>
      </div>
    </div>
  </main>
  <div v-if="account" v-show="!expired" id="classroom"><Classroom /></div>
</template>
