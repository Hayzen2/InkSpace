<script setup lang="ts">
import { ref, watch, onMounted, onErrorCaptured } from 'vue'
import {
  Settings,
  UserRound,
  Sun,
  Moon,
  Monitor,
  ArrowLeft,
  House,
  Library,
  FilePlus2,
  FolderOpen,
  Save,
  Download,
  Scaling,
  Cloud,
  Keyboard,
  Tablet,
} from 'lucide-vue-next'
import Gallery from './Gallery.vue'
import Workspace from './Workspace.vue'
import Modal from './Modal.vue'
import Preferences from './Preferences.vue'
import CanvasForm from './CanvasForm.vue'
import NewCanvas from './NewCanvas.vue'
import type { CanvasSetup } from './editor/canvas'
import { blankDocument, type DrawingDocument } from './editor/model'
import { storage, packDocument, unpackDocument } from './lib/projects'
import { services, type BackendStatus, type Item } from './lib/services'
import { download } from './lib/download'
import { auto, theme, themes } from './lib/preferences'
import {
  modal,
  doc,
  engine,
  dirty,
  revision,
  status,
  cloudStatus,
  notice,
  busy,
  save,
  run,
  tell,
  snapshot,
  changed,
} from './lib/studio'
const page = ref('Home'),
  account = ref(''),
  email = ref(''),
  offline = ref(!navigator.onLine)
const items = ref<Item[]>([]),
  tabs = ref<{ id: string; title: string }[]>([]),
  selected = ref<Item>(),
  name = ref('')
const loading = ref(true),
  error = ref(''),
  workspace = ref<InstanceType<typeof Workspace>>()
let refreshId = 0
async function refresh() {
  const id = ++refreshId
  const next: Item[] = []
  let failure = ''
  try {
    for (const item of await storage.list())
      next.push({ ...item, source: 'Local' })
    next.push(...(await services.projects.list(account.value)))
  } catch (e) {
    failure = String(e)
  }
  if (id !== refreshId) return
  items.value = next
  error.value = failure
  loading.value = false
}
onMounted(() => {
  void refresh()
  for (const event of ['online', 'offline'])
    window.addEventListener(event, () => {
      offline.value = !navigator.onLine
      void refresh()
    })
})
onErrorCaptured((err) => {
  tell(err)
  return false
})
function go(to: string) {
  // Both gallery views share data. Keep it visible during background reads.
  if (page.value !== 'Studio') {
    if (busy.value) return
    page.value = to
    modal.value = ''
    document.getElementById('app')?.scrollTo(0, 0)
    return refresh()
  }
  return run(async () => {
    workspace.value?.finish()
    await save()
    await refresh()
    page.value = to
    modal.value = ''
  })
}
async function open(data: DrawingDocument, local = false) {
  workspace.value?.finish()
  await save()
  await engine.value!.open(data)
  doc.value = data
  revision.value++
  if (!tabs.value.some((t) => t.id === data.id))
    tabs.value.push({ id: data.id, title: data.title })
  page.value = 'Studio'
  modal.value = ''
  cloudStatus.value = 'Local only'
  if (local) {
    dirty.value = false
    status.value = 'Saved locally'
  } else {
    changed()
    if (auto.value) void save().catch(tell)
  }
  await workspace.value?.fit()
}
function create(
  title = 'Untitled illustration',
  width = 1280,
  height = 800,
  setup?: CanvasSetup,
  used?: () => void,
) {
  void run(async () => {
    const base =
      modal.value === 'Resize canvas'
        ? { ...snapshot(), id: crypto.randomUUID(), cloudId: undefined }
        : blankDocument()
    await open({ ...base, ...setup, title, width, height })
    used?.()
  })
}
function load(item: Item) {
  return run(async () =>
    open(await services.projects.open(item), item.source === 'Local'),
  )
}
function switchTo(id: string) {
  if (id === doc.value?.id && page.value === 'Studio') return
  return run(async () => {
    workspace.value?.finish()
    await save()
    const local = (await storage.list()).find((i) => i.id === id)
    if (!local) throw Error('Local project no longer available')
    await open(await unpackDocument(local.file), true)
  })
}
async function close(id: string) {
  if (busy.value) return
  if (id === doc.value?.id) {
    const other = tabs.value.find((t) => t.id !== id)
    if (other) {
      await switchTo(other.id)
      if (doc.value?.id === id) return
    } else {
      await go('Library')
      if (page.value === 'Studio') return
    }
  }
  tabs.value = tabs.value.filter((t) => t.id !== id)
}
function manage(i: Item) {
  selected.value = i
  name.value = i.title
  modal.value = 'Project information'
}
function action(kind: string) {
  void run(async () => {
    const item = selected.value!
    if (kind === 'Delete') {
      if (!confirm('Delete this project from this browser?')) return
      await storage.remove(item.id)
      tabs.value = tabs.value.filter((t) => t.id !== item.id)
    } else {
      const data = await services.projects.open(item)
      if (kind === 'Export') {
        download(packDocument(data), data.title + '.inkproj')
        return
      }
      if (kind === 'Rename') {
        data.title = name.value.trim()
        const tab = tabs.value.find((t) => t.id === item.id)
        if (tab) tab.title = data.title
      } else {
        data.id = crypto.randomUUID()
        delete data.cloudId
        data.title += ' copy'
      }
      await storage.save(data, packDocument(data), item.preview)
    }
    modal.value = ''
    await refresh()
  })
}
function importFile(ev: Event) {
  const file = (ev.target as HTMLInputElement).files?.[0]
  if (!file) return
  void run(async () => {
    const data = await unpackDocument(file)
    data.id = crypto.randomUUID()
    delete data.cloudId
    await open(data)
  })
}
async function file(png = false) {
  try {
    workspace.value?.finish()
    const filename = doc.value!.title + (png ? '.png' : '.inkproj')
    download(
      png ? await engine.value!.exportPNG() : packDocument(snapshot()),
      filename,
    )
    modal.value = ''
  } catch (e) {
    tell(e)
  }
}
function login() {
  void run(async () => {
    account.value = await services.auth.login(
      email.value,
      modal.value === 'Register',
    )
    modal.value = 'Account'
    await refresh()
  })
}
function upload(replace = false) {
  void run(async () => {
    await save()
    const item = (await storage.list()).find((i) => i.id === doc.value?.id)!
    cloudStatus.value = 'Mock · ' + (await services.sync.upload(item, replace))
  })
}
const studioCommands = {
  Project: {
    'New canvas': FilePlus2,
    'Import project': FolderOpen,
    'Save locally': Save,
    'Export artwork': Download,
  },
  Workspace: {
    'Resize canvas': Scaling,
    Preferences: Settings,
    'Keyboard shortcuts': Keyboard,
    'Tablet diagnostics': Tablet,
  },
  Navigation: {
    Home: House,
    Library,
    'Mock cloud': Cloud,
    Account: UserRound,
  },
}
// Server reachability for the Mock cloud dialog: checked each time it opens, cancelled when it closes.
// Cloud saving stays simulated whatever the result.
const backendCopy = {
  checking: 'Checking the Inkspace server…',
  available:
    'Inkspace server reachable. Cloud saving in this build is still simulated.',
  degraded: 'Inkspace server reachable, but its storage or database is down.',
  unavailable: 'Inkspace server unavailable. Local work is unaffected.',
} as const
const backend = ref<BackendStatus | 'checking'>('checking')
let readinessCheck: AbortController | undefined
watch(modal, (open) => {
  readinessCheck?.abort()
  readinessCheck = undefined
  if (open !== 'Mock cloud') return
  const check = (readinessCheck = new AbortController())
  backend.value = 'checking'
  services.health.readiness(check.signal).then(
    (status) => {
      if (!check.signal.aborted) backend.value = status
    },
    () => {}, // only an abort rejects: the dialog closed
  )
})
function menu(t: string) {
  if (t === 'Library' || t === 'Home') return go(t)
  if (t === 'Save locally') {
    void save()
      .then(() => (modal.value = ''))
      .catch(tell)
    return
  }
  if (t === 'Account' && !account.value) t = 'Sign in'
  modal.value = t
}
</script>
<template>
  <template v-if="page !== 'Studio'">
    <header class="site">
      <button class="brand" @click="go('Home')">
        <img src="/ink.svg" alt="" />Inkspace
      </button>
      <nav>
        <button
          v-for="t in ['Home', 'Library']"
          :key="t"
          :aria-current="page === t ? 'page' : undefined"
          @click="go(t)"
        >
          {{ t }}
        </button>
      </nav>
      <button
        class="end"
        :title="'Theme: ' + theme"
        @click="theme = themes[(themes.indexOf(theme) + 1) % 3]"
      >
        <Monitor v-if="theme === 'system'" /><Moon
          v-else-if="theme === 'dark'"
        /><Sun v-else />
      </button>
      <button title="Preferences" @click="modal = 'Preferences'">
        <Settings /></button
      ><button
        :aria-label="account ? 'Account' : 'Sign in'"
        @click="menu('Account')"
      >
        <UserRound /><span>{{ account ? 'Account' : 'Sign in' }}</span>
      </button>
    </header>
    <Gallery
      :key="page"
      :home="page === 'Home'"
      :items="items"
      :account="account"
      :loading="loading"
      :error="error"
      @retry="refresh"
      @login="menu('Account')"
      @start="create()"
      @create="modal = 'New canvas'"
      @import="modal = 'Import project'"
      @library="go('Library')"
      @open="load"
      @manage="manage"
    />
    <footer class="site-footer">
      <p class="mark"><img src="/ink.svg" alt="" />Inkspace</p>
      <p class="note">
        Projects save in this browser. Cloud and accounts are previews.
      </p>
      <button
        class="end"
        aria-label="Keyboard shortcuts"
        @click="modal = 'Keyboard shortcuts'"
      >
        <Keyboard aria-hidden="true" /><span>Shortcuts</span>
      </button>
    </footer>
  </template>
  <Workspace
    ref="workspace"
    v-show="page === 'Studio'"
    :visible="page === 'Studio'"
    :tabs="tabs"
    @switch="switchTo"
    @close="close"
    @export="file()"
  />
  <Modal v-if="modal" :title="modal" @close="modal = ''" v-slot="{ dismiss }">
    <NewCanvas
      v-if="modal === 'New canvas'"
      @submit="create"
      @close="dismiss"
    />
    <CanvasForm
      v-else-if="modal === 'Resize canvas'"
      :doc="doc"
      @submit="create"
    />
    <template v-else-if="modal === 'Studio menu'">
      <label class="document-name">
        <span
          >Document title<small v-if="doc"
            >{{ doc.width }} × {{ doc.height }} px ·
            {{ doc.dpi ?? 96 }} DPI</small
          ></span
        >
        <input
          aria-label="Document title"
          :value="doc?.title"
          maxlength="100"
          @change="
            (e) => {
              const v = (e.target as HTMLInputElement).value.trim()
              if (v && doc) {
                doc.title = v
                tabs.find((t) => t.id === doc?.id)!.title = v
                changed()
              }
            }
          "
      /></label>
      <nav
        class="studio-commands"
        v-for="(commands, group) in studioCommands"
        :key="group"
        :aria-label="group"
      >
        <h3>{{ group }}</h3>
        <button v-for="(icon, t) in commands" :key="t" @click="menu(t)">
          <component :is="icon" aria-hidden="true" />
          {{ t }}
        </button>
      </nav></template
    >
    <template v-else-if="modal === 'Tools'"
      ><p>These tools aren’t available in the drawing engine yet.</p>
      <nav>
        <button
          disabled
          v-for="t in [
            'Fill bucket',
            'Gradient',
            'Rectangle selection',
            'Ellipse selection',
            'Lasso',
            'Magic wand',
            'Move / transform',
            'Shapes',
            'Lines',
            'Symmetry ruler',
            'Perspective guides',
          ]"
          :key="t"
        >
          {{ t }}
        </button>
      </nav></template
    >
    <template v-else-if="modal === 'Export artwork'"
      ><p>
        PNG flattens visible layers
        {{
          doc?.background && doc.background !== '#ffffff'
            ? 'with the canvas background'
            : 'onto white'
        }}. An Inkspace project keeps layers editable.
      </p>
      <button class="primary" @click="file(true)">Download PNG</button
      ><button @click="file()">Download .inkproj</button></template
    >
    <template v-else-if="modal === 'Import project'"
      ><label
        >Open an .inkproj copy (up to 25 MiB)<input
          type="file"
          accept=".inkproj,.zip"
          @change="importFile" /></label
      ><button @click="go('Library')">
        <ArrowLeft />Browse library
      </button></template
    >
    <template v-else-if="modal === 'Project information' && selected">
      <img
        class="info"
        :src="selected.preview"
        alt=""
        v-if="selected.preview"
      />
      <p>
        {{ selected.source }} · {{ selected.width || '?' }} ×
        {{ selected.height || '?' }} px
      </p>
      <label v-if="selected.source === 'Local'"
        >Project name<input v-model="name" maxlength="100"
      /></label>
      <h3 v-else>{{ name }}</h3>
      <nav>
        <button
          v-for="k in selected.source === 'Local'
            ? ['Rename', 'Duplicate', 'Export', 'Delete']
            : ['Duplicate', 'Export']"
          :key="k"
          :disabled="k === 'Rename' && !name.trim()"
          @click="action(k)"
        >
          {{ k }}
        </button>
      </nav></template
    >
    <template v-else-if="modal === 'Mock cloud'"
      ><p>
        Session preview only. Uploads disappear on sign-out or reload. No remote
        backup.
      </p>
      <p>{{ cloudStatus }} {{ offline ? '· Offline' : '' }}</p>
      <p data-backend-status style="display: grid">
        <span role="status" style="grid-area: 1 / 1">{{
          backendCopy[backend]
        }}</span>
        <!-- Invisible copies of every state reserve the tallest line, so the dialog never shifts. -->
        <span
          v-for="text in backendCopy"
          :key="text"
          aria-hidden="true"
          style="grid-area: 1 / 1; visibility: hidden"
          >{{ text }}</span
        >
      </p>
      <button v-if="!account" @click="menu('Account')">Sign in to demo</button
      ><button
        v-else-if="cloudStatus.includes('Conflict')"
        @click="upload(true)"
      >
        Replace mock copy</button
      ><button v-else @click="upload()">Simulate upload</button></template
    >
    <template v-else-if="modal === 'Account'"
      ><p>Demo account · {{ account }}</p>
      <button
        @click="
          () => {
            account = ''
            services.auth.logout()
            cloudStatus = 'Local only'
            modal = ''
            refresh()
          }
        "
      >
        Sign out
      </button></template
    >
    <form
      v-else-if="['Register', 'Sign in'].includes(modal)"
      @submit.prevent="login"
    >
      <p>
        Mock account only. Use a sample address. No password or server required.
      </p>
      <label
        >Email<input
          type="email"
          v-model="email"
          placeholder="artist@example.com"
          required
      /></label>
      <button class="primary">{{ modal }} to demo</button
      ><button
        type="button"
        @click="modal = modal === 'Register' ? 'Sign in' : 'Register'"
      >
        {{ modal === 'Register' ? 'Sign in' : 'Register' }}
      </button>
    </form>
    <Preferences v-else />
    <p role="alert" v-if="notice">{{ notice }}</p>
  </Modal>
  <div v-if="!modal && (notice || offline || busy)" class="toast" role="status">
    {{ notice || (busy ? 'Working…' : 'Offline') }}
  </div>
</template>
