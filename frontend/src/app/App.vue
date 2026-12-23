<script setup lang="ts">
import { computed, onErrorCaptured, onMounted, ref } from 'vue'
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
import { services, type Item } from '../services'
import {
  activeDialog,
  binding,
  busy,
  cloudStatus,
  documentMeta,
  notice,
  notify,
  releaseDocument,
  runExclusive,
  save,
} from '../session/studio-session'
import { answerInTime } from '../session/storage-answer'
import Modal from '../shared/Modal.vue'
import { theme, themes } from '../shared/preferences'
import ExportArtwork from './dialogs/ExportArtwork.vue'
import ImportProject from './dialogs/ImportProject.vue'
import LargeProject from './dialogs/LargeProject.vue'
import LeaveDocument from './dialogs/LeaveDocument.vue'
import KeyboardShortcuts from './dialogs/KeyboardShortcuts.vue'
import Preferences from './dialogs/Preferences.vue'
import SaveConflict from './dialogs/SaveConflict.vue'
import StudioMenu from './dialogs/StudioMenu.vue'
import { useDocuments, type Page } from './use-documents'
import { useExport } from './use-export'
import { leaveAndReload, leaveOpenDocument, leaveQuestion } from './use-leaving'
import { useProjectActions } from './use-project-actions'

// Also the title of the dialog.
const CONFLICT = 'Changed in another tab'

const page = ref<Page>('Home')
const workspace = ref<InstanceType<typeof Workspace>>()
const newCanvasDialog = ref<InstanceType<typeof NewCanvasDialog>>()
const importDialog = ref<InstanceType<typeof ImportProject>>()
const offline = ref(!navigator.onLine)
const account = ref('')
const email = ref('')
const selected = ref<Item>()

const { items, wait, error, late, newer, refresh, recoverLate } = useLibrary(
  () => account.value,
)
const documents = useDocuments(page, () => workspace.value)
const { tabs, slowOpen } = documents
const exporting = useExport(() => workspace.value)
const { tooLarge } = exporting
const projectActions = useProjectActions(selected, documents, refresh)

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

const dialogOpen = computed(
  () => !!activeDialog.value || !!leaveQuestion.value || !!tooLarge.value,
)
// Only the shown dialog exists.
function cancelOpening() {
  newCanvasDialog.value?.cancel()
  importDialog.value?.cancel()
}

async function goTo(target: 'Home' | 'Library') {
  if (page.value !== 'Studio') {
    if (busy.value) return
    page.value = target
    activeDialog.value = ''
    document.getElementById('app')?.scrollTo(0, 0)
    // Both pages show the same projects, so they stay visible while refreshing.
    return refresh()
  }
  await runExclusive(async () => {
    workspace.value?.finish()
    if (!(await leaveOpenDocument())) return
    releaseDocument()
    page.value = target
    activeDialog.value = ''
    // The page says so itself while the list is not ready.
    void refresh()
  })
}

function runMenuCommand(command: string) {
  if (command === 'Library' || command === 'Home') void goTo(command)
  else if (command === 'Save locally') saveLocally()
  else if (command === 'Account') openAccount()
  else activeDialog.value = command
}

function saveLocally() {
  if (binding.value?.refused) activeDialog.value = CONFLICT
  else
    void save()
      .then(() => (activeDialog.value = ''))
      .catch(notify)
}
// Asking again is harmless: a project that was recovered is not found again.
function recoverLateProjects() {
  return runExclusive(() => answerInTime(recoverLate(), () => void refresh()))
}

function showInformation(item: Item) {
  selected.value = item
  activeDialog.value = 'Project information'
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
      :wait="wait"
      :error="error"
      @retry="refresh"
      @reload="leaveAndReload"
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
    @export="exporting.downloadProject"
    @conflict="activeDialog = CONFLICT"
  />
  <Modal
    v-if="activeDialog"
    :title="activeDialog"
    @dismiss="cancelOpening"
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
      @png="exporting.downloadPNG"
      @project="exporting.downloadProject"
    />
    <ImportProject
      v-else-if="activeDialog === 'Import project'"
      ref="importDialog"
      :open="documents.openFile"
      @browse="goTo('Library')"
    />
    <ProjectInformation
      v-else-if="activeDialog === 'Project information' && selected"
      :key="selected.id + selected.revision"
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
    <SaveConflict
      v-else-if="activeDialog === CONFLICT"
      :leaving="false"
      :copy="documents.continueAsCopy"
      @choose="activeDialog = ''"
      @export="exporting.downloadProject"
      @open-other="documents.openOtherVersion"
    />
    <Preferences v-else />
    <p
      role="alert"
      v-if="notice && !leaveQuestion && !tooLarge && activeDialog !== CONFLICT"
    >
      {{ notice }}
    </p>
  </Modal>
  <!-- These come on top of the dialog that wanted to leave or to export. -->
  <Modal
    v-if="leaveQuestion"
    :title="
      leaveQuestion.situation.kind === 'refused'
        ? CONFLICT
        : 'Changes not saved'
    "
    @close="leaveQuestion?.choose('stay')"
  >
    <SaveConflict
      v-if="leaveQuestion.situation.kind === 'refused'"
      leaving
      :copy="documents.continueAsCopy"
      @choose="leaveQuestion?.choose($event)"
      @export="exporting.downloadProject"
    />
    <LeaveDocument
      v-else
      :situation="leaveQuestion.situation"
      @choose="leaveQuestion?.choose($event)"
      @export="exporting.downloadProject"
    />
  </Modal>
  <Modal
    v-if="tooLarge"
    title="Project too large"
    @close="exporting.closeTooLarge"
  >
    <LargeProject
      @png="exporting.downloadPNG"
      @recovery="exporting.downloadRecovery"
      @close="exporting.closeTooLarge"
    />
  </Modal>
  <div class="toasts" v-if="!dialogOpen">
    <template v-if="page !== 'Studio'">
      <div v-if="wait && items.length" class="toast patient" role="status">
        <template v-if="wait === 'opening'"
          >Still loading your projects…</template
        >
        <template v-else-if="wait === 'blocked'"
          >Close other Inkspace tabs to see all projects.</template
        >
        <template v-else>
          Your browser’s storage is slow. More projects appear when it is ready.
          <button @click="leaveAndReload">Reload</button>
        </template>
      </div>
      <div v-if="newer" class="toast" role="status">
        Inkspace was updated in another tab. Reload to save projects here.
        <button @click="leaveAndReload">Reload</button>
      </div>
      <div v-if="late.length" class="toast" role="status">
        <span
          >An older Inkspace tab saved changes to
          {{ late.length === 1 ? 'a project' : `${late.length} projects` }}.
          Close or reload that tab, then recover them.</span
        >
        <button @click="recoverLateProjects">Recover as copies</button>
      </div>
    </template>
    <div v-if="slowOpen" class="toast" role="status">
      Storage is slow…
      <button @click="documents.cancelSlowOpen">Cancel</button>
    </div>
    <div v-else-if="notice || offline || busy" class="toast" role="status">
      {{ notice || (busy ? 'Working…' : 'Offline') }}
    </div>
  </div>
</template>
