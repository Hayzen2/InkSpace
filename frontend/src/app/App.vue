<script setup lang="ts">
import { onErrorCaptured, onMounted, ref } from 'vue'
import {
  Keyboard,
  Monitor,
  Moon,
  Settings,
  Sun,
  UserRound,
} from 'lucide-vue-next'
import SignInForm from '../features/account/SignInForm.vue'
import NewCanvasDialog from '../features/canvas-creation/NewCanvasDialog.vue'
import MockCloud from '../features/cloud/MockCloud.vue'
import Gallery from '../features/library/Gallery.vue'
import ProjectInformation from '../features/library/ProjectInformation.vue'
import { useLibrary } from '../features/library/use-library'
import ResizeCanvasForm from '../features/studio/ResizeCanvasForm.vue'
import TabletDiagnostics from '../features/studio/TabletDiagnostics.vue'
import UnavailableTools from '../features/studio/UnavailableTools.vue'
import Workspace from '../features/studio/Workspace.vue'
import { packDocument } from '../persistence/project-archive'
import { services, type Item } from '../services'
import {
  activeDialog,
  busy,
  cloudStatus,
  documentMeta,
  engine,
  notice,
  notify,
  runExclusive,
  save,
} from '../session/studio-session'
import Modal from '../shared/Modal.vue'
import { download } from '../shared/download'
import { theme, themes } from '../shared/preferences'
import ExportArtwork from './dialogs/ExportArtwork.vue'
import ImportProject from './dialogs/ImportProject.vue'
import KeyboardShortcuts from './dialogs/KeyboardShortcuts.vue'
import Preferences from './dialogs/Preferences.vue'
import StudioMenu from './dialogs/StudioMenu.vue'
import { useDocuments, type Page } from './use-documents'
import { useProjectActions } from './use-project-actions'

const page = ref<Page>('Home')
const workspace = ref<InstanceType<typeof Workspace>>()
const newCanvasDialog = ref<InstanceType<typeof NewCanvasDialog>>()
const offline = ref(!navigator.onLine)
const account = ref('')
const email = ref('')
const selected = ref<Item>()

const { items, loading, error, refresh } = useLibrary(() => account.value)
const documents = useDocuments(page, () => workspace.value)
const { tabs } = documents
const projectActions = useProjectActions(documents, refresh)

onMounted(() => {
  void refresh()
  for (const event of ['online', 'offline'])
    window.addEventListener(event, () => {
      offline.value = !navigator.onLine
      void refresh()
    })
})
onErrorCaptured((error) => {
  notify(error)
  return false
})

async function goTo(target: 'Home' | 'Library') {
  if (page.value !== 'Studio') {
    if (busy.value) return
    page.value = target
    activeDialog.value = ''
    document.getElementById('app')?.scrollTo(0, 0)
    // Both pages show the same projects, so they stay visible while refreshing.
    return refresh()
  }
  return runExclusive(async () => {
    workspace.value?.finish()
    await save()
    await refresh()
    page.value = target
    activeDialog.value = ''
  })
}

function runMenuCommand(command: string) {
  if (command === 'Library' || command === 'Home') void goTo(command)
  else if (command === 'Save locally')
    void save()
      .then(() => (activeDialog.value = ''))
      .catch(notify)
  else if (command === 'Account') openAccount()
  else activeDialog.value = command
}

function showInformation(item: Item) {
  selected.value = item
  activeDialog.value = 'Project information'
}

async function downloadOpenDocument(kind: 'png' | 'inkproj') {
  try {
    workspace.value?.finish()
    const filename = `${documentMeta.value!.title}.${kind}`
    download(
      kind === 'png'
        ? await engine.value!.exportPNG()
        : packDocument(engine.value!.serialize()),
      filename,
    )
    activeDialog.value = ''
  } catch (error) {
    notify(error)
  }
}

function openAccount() {
  activeDialog.value = account.value ? 'Account' : 'Sign in'
}
function signIn() {
  void runExclusive(async () => {
    account.value = await services.auth.login(
      email.value,
      activeDialog.value === 'Register',
    )
    activeDialog.value = 'Account'
    await refresh()
  })
}
function signOut() {
  account.value = ''
  services.auth.logout()
  cloudStatus.value = 'Local only'
  activeDialog.value = ''
  void refresh()
}

function nextTheme() {
  theme.value = themes[(themes.indexOf(theme.value) + 1) % themes.length]
}
</script>

<template>
  <template v-if="page !== 'Studio'">
    <header class="site">
      <button class="brand" @click="goTo('Home')">
        <img src="/ink.svg" alt="" />Inkspace
      </button>
      <nav>
        <button
          v-for="name in ['Home', 'Library'] as const"
          :key="name"
          :aria-current="page === name ? 'page' : undefined"
          @click="goTo(name)"
        >
          {{ name }}
        </button>
      </nav>
      <button class="end" :title="'Theme: ' + theme" @click="nextTheme">
        <Monitor v-if="theme === 'system'" /><Moon
          v-else-if="theme === 'dark'"
        /><Sun v-else />
      </button>
      <button title="Preferences" @click="activeDialog = 'Preferences'">
        <Settings /></button
      ><button
        :aria-label="account ? 'Account' : 'Sign in'"
        @click="openAccount"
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
      @login="openAccount"
      @start="documents.startDrawing"
      @create="activeDialog = 'New canvas'"
      @import="activeDialog = 'Import project'"
      @library="goTo('Library')"
      @open="documents.openItem"
      @manage="showInformation"
    />
    <footer class="site-footer">
      <p class="mark"><img src="/ink.svg" alt="" />Inkspace</p>
      <p class="note">
        Projects save in this browser. Cloud and accounts are previews.
      </p>
      <button
        class="end"
        aria-label="Keyboard shortcuts"
        @click="activeDialog = 'Keyboard shortcuts'"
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
    @switch="documents.switchTo"
    @close="documents.closeTab($event, () => goTo('Library'))"
    @export="downloadOpenDocument('inkproj')"
  />
  <Modal
    v-if="activeDialog"
    :title="activeDialog"
    @dismiss="newCanvasDialog?.cancel()"
    @close="activeDialog = ''"
    v-slot="{ dismiss }"
  >
    <NewCanvasDialog
      v-if="activeDialog === 'New canvas'"
      ref="newCanvasDialog"
      :create="documents.create"
      @close="dismiss"
    />
    <ResizeCanvasForm
      v-else-if="activeDialog === 'Resize canvas' && documentMeta"
      :meta="documentMeta"
      @submit="documents.openResizedCopy"
    />
    <StudioMenu
      v-else-if="activeDialog === 'Studio menu'"
      @rename="documents.renameOpenDocument"
      @command="runMenuCommand"
    />
    <UnavailableTools v-else-if="activeDialog === 'Tools'" />
    <ExportArtwork
      v-else-if="activeDialog === 'Export artwork'"
      @png="downloadOpenDocument('png')"
      @project="downloadOpenDocument('inkproj')"
    />
    <ImportProject
      v-else-if="activeDialog === 'Import project'"
      @open="documents.openFile"
      @browse="goTo('Library')"
    />
    <ProjectInformation
      v-else-if="activeDialog === 'Project information' && selected"
      :item="selected"
      @rename="projectActions.rename(selected, $event)"
      @duplicate="projectActions.duplicate(selected)"
      @export="projectActions.exportProject(selected)"
      @delete="projectActions.remove(selected)"
    />
    <MockCloud
      v-else-if="activeDialog === 'Mock cloud'"
      :account="account"
      :offline="offline"
      @sign-in="openAccount"
    />
    <template v-else-if="activeDialog === 'Account'"
      ><p>Demo account · {{ account }}</p>
      <button @click="signOut">Sign out</button></template
    >
    <SignInForm
      v-else-if="activeDialog === 'Register' || activeDialog === 'Sign in'"
      :mode="activeDialog"
      v-model:email="email"
      @submit="signIn"
      @switch-mode="activeDialog = $event"
    />
    <TabletDiagnostics v-else-if="activeDialog === 'Tablet diagnostics'" />
    <KeyboardShortcuts v-else-if="activeDialog === 'Keyboard shortcuts'" />
    <Preferences v-else />
    <p role="alert" v-if="notice">{{ notice }}</p>
  </Modal>
  <div
    v-if="!activeDialog && (notice || offline || busy)"
    class="toast"
    role="status"
  >
    {{ notice || (busy ? 'Working…' : 'Offline') }}
  </div>
</template>
