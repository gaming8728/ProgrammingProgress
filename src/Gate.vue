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
const canLink = ref(false),
  linking = ref(false),
  linkBox = ref<HTMLElement>()
const login = ref(''),
  password = ref(''),
  register = ref(false),
  sending = ref(false)
async function accept(u: any) {
  if (account.value && account.value !== u.id) {
    await api('logout')
    throw Error('請選擇原帳號以復原未儲存的內容。')
  }
  warning.value = password.value = ''
  account.value = u.id
  name.value = u.name
  canLink.value = u.canLink
  expired.value = linking.value = false
}
async function signIn() {
  sending.value = true
  try {
    await accept(await api(register.value ? 'register' : 'password', login.value, password.value))
  } catch (e) {
    message(e)
  } finally {
    sending.value = false
  }
}
async function bind() {
  linking.value = !linking.value
  await nextTick()
  if (linking.value && ready.value) renderButton(linkBox.value)
}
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
        if (linking.value && !expired.value && account.value) {
          await api('link', credential)
          canLink.value = linking.value = false
          warning.value = 'Google 帳號已綁定'
        } else await accept(await api('login', credential))
      } catch (e) {
        message(e)
      } finally {
        status.value = ''
      }
    },
  })
  renderButton()
}
function renderButton(box = loginBox.value) {
  if (!box) return
  box.replaceChildren()
  status.value = ''
  ;(window as any).google.accounts.id.renderButton(box, {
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
      canLink.value = user.canLink
    }
    googleId = clientId
    if (!clientId) return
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
      ><button v-if="account && !expired && canLink && ready" @click="bind">綁定 Google</button
      ><button v-if="account" class="plain" @click="logout"><LogOut />登出</button>
    </div>
  </header>
  <section v-show="linking && !expired" class="wrap panel">
    請選擇要綁定的 Google 帳號
    <div ref="linkBox"></div>
    {{ status }}
  </section>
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
      <button v-else-if="!googleId && warning" @click="start">重新連線</button>
      <form v-if="!loading" @submit.prevent="signIn" style="max-width: 340px">
        <label
          >帳號<input
            v-model.trim="login"
            required
            autocomplete="username"
            pattern="[a-zA-Z0-9_]{3,32}"
            placeholder="3–32 位英數或底線"
        /></label>
        <label
          >密碼<input
            v-model="password"
            type="password"
            required
            minlength="10"
            maxlength="128"
            :autocomplete="register ? 'new-password' : 'current-password'"
            placeholder="10–128 字元"
        /></label>
        <div class="row">
          <button class="primary" :disabled="sending">{{ register ? '建立帳號' : '登入' }}</button>
          <button v-if="!account" type="button" :disabled="sending" @click="register = !register">
            {{ register ? '已有帳號' : '註冊帳號' }}
          </button>
        </div>
      </form>
      <div ref="loginBox" class="google"></div>
      <div role="status" aria-live="polite">{{ status }}</div>
      <div v-if="!loading && googleId" class="row">
        <button v-if="!ready" class="plain" @click="start">重新載入 Google 登入</button>
        <button v-else class="plain" @click="renderButton()">重試登入</button>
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
