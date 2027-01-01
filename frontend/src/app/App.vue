<script setup lang="ts">
import { computed, nextTick, onErrorCaptured, onMounted, ref, watch } from 'vue'
import { Keyboard } from 'lucide-vue-next'
import SignInForm from '../features/account/SignInForm.vue'
import NewCanvasDialog from '../features/canvas-creation/components/NewCanvasDialog.vue'
import MockCloud from '../features/cloud/MockCloud.vue'
import Gallery from '../features/library/components/Gallery.vue'
import { useLibrary } from '../features/library/composables/use-library'
import CanvasPropertiesForm from '../features/studio/components/CanvasPropertiesForm.vue'
import ResizeCanvasForm from '../features/studio/components/ResizeCanvasForm.vue'
import TabletDiagnostics from '../features/studio/components/TabletDiagnostics.vue'
import UnavailableTools from '../features/studio/components/UnavailableTools.vue'
import StudioWorkspace from '../features/studio/components/StudioWorkspace.vue'
import { services } from '../services'
import {
  activeDialog,
  activeDocument,
  busy,
  changeDocument,
  dialogDocument,
  notice,
  notify,
  openRequests,
  runExclusive,
  versionCheck,
  workspace,
} from '../session/studio-session'
import {
  decisionAbout,
  type LeaveChoice,
} from '../session/documents/leave-document'
import {
  LOCAL_ONLY,
  type WorkspaceDocument,
} from '../session/documents/workspace-document'
import { answerInTime } from '../session/saving/storage-answer'
import type { Properties } from '../editor/engine/edit-history'
import { CLOSED_MESSAGE } from '../editor/engine/engine-document'
import type { Rect } from '../editor/geometry'
import Modal from '../shared/Modal.vue'
import { quotedTitle } from '../shared/shown-title'
import ExportArtwork from './dialogs/ExportArtwork.vue'
import ImportProject from './dialogs/ImportProject.vue'
import LargeProject from './dialogs/LargeProject.vue'
import LeaveDocument from './dialogs/LeaveDocument.vue'
import ManageProject from './dialogs/ManageProject.vue'
import KeyboardShortcuts from './dialogs/KeyboardShortcuts.vue'
import Preferences from './dialogs/Preferences.vue'
import SaveConflict from './dialogs/SaveConflict.vue'
import StudioMenu from './dialogs/StudioMenu.vue'
import SiteHeader from './SiteHeader.vue'
import StatusMessages from './StatusMessages.vue'
import { useClosing } from './composables/use-closing'
import {
  saveAfterPaint,
  useDocuments,
  type Page,
} from './composables/use-documents'
import { useExport } from './composables/use-export'
import {
  PROJECT_INFORMATION,
  useProjectActions,
} from './composables/use-project-actions'

// The dialog about a stored project that another tab changed or deleted. Its title
// follows the project.
const CONFLICT = 'Changed in another tab'
const DELETED = 'Project deleted'

const page = ref<Page>('Home')
const studio = ref<InstanceType<typeof StudioWorkspace>>()
const newCanvasDialog = ref<InstanceType<typeof NewCanvasDialog>>()
const importDialog = ref<InstanceType<typeof ImportProject>>()
const offline = ref(!navigator.onLine)
const account = ref('')
const email = ref('')
const gallery = ref<InstanceType<typeof Gallery>>()

const library = useLibrary(
  () => account.value,
  () => page.value !== 'Studio',
)
const { items, wait, error, late, newer, refresh, recoverLate } = library
const documents = useDocuments(page, () => studio.value, library)
const { slowOpen } = documents
const closing = useClosing(() => studio.value, showAfterClosing)
const { question, waiting } = closing
const exporting = useExport(() => studio.value)
const { tooLarge } = exporting
const projectActions = useProjectActions(library, closing.remove)
const openIds = computed(() =>
  workspace.documents.value.map((document) => document.binding.projectId),
)
// The library has no card for a drawing whose first save is not confirmed, or whose
// project was deleted elsewhere.
const hasUnstoredDrawing = computed(() =>
  workspace.documents.value.some(
    ({ binding }) => !binding.seen || (binding.refused && !binding.current),
  ),
)
// Once the dialog is gone, which gives the focus back to an element that may have moved.
watch(activeDialog, async (dialog, closed) => {
  if (closed !== PROJECT_INFORMATION || dialog) return
  await nextTick()
  gallery.value?.focusManaged()
})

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
  () => !!activeDialog.value || !!question.value || !!tooLarge.value,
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
  // No document is asked about: all stay open.
  openRequests.replace()
  studio.value?.finish()
  saveAfterPaint(activeDocument.value)
  showLibrary(target)
}
function showLibrary(target: 'Home' | 'Library') {
  page.value = target
  activeDialog.value = ''
  // The page says so itself while the list is not ready.
  void refresh()
}
function showStudio() {
  if (activeDocument.value) void documents.activate(activeDocument.value)
}
async function showAfterClosing(
  active: WorkspaceDocument | null,
  changed: boolean,
) {
  // The user may have gone to another page while a save was made.
  if (page.value !== 'Studio') return
  if (!active) showLibrary('Library')
  else if (changed) versionCheck.check(active)
  await nextTick()
  // A deletion can be confirmed while the user works in a dialog.
  if (dialogOpen.value) return
  if (active) studio.value?.focusActiveTab()
  else gallery.value?.focusNewCanvas()
}

// Leaving the dialog in any way keeps the document, unless the newer one is shown.
watch(activeDialog, (_, before) => {
  if (before === CONFLICT) documents.cancelNewerVersion()
})

const conflictTitle = computed(() =>
  dialogDocument.value?.binding.current ? CONFLICT : DELETED,
)
const questionTitle = computed(() => {
  const { document, reasons } = question.value!
  if (reasons.includes('changed')) return CONFLICT
  if (reasons.includes('deleted')) return DELETED
  if (!document) return 'Changes not saved'
  const title = quotedTitle(document.meta.title)
  return reasons.includes('unsaved')
    ? `Save changes to ${title}?`
    : `Changes to ${title} are not saved`
})
// The user has read here what would be lost, so closing asks nothing again.
function chooseInConflict(choice: LeaveChoice) {
  const document = dialogDocument.value!
  activeDialog.value = ''
  if (choice === 'discard')
    void closing.close(document, decisionAbout(document))
}

function runMenuCommand(command: string) {
  if (command === 'Library' || command === 'Home') void goTo(command)
  else if (command === 'Save locally') saveLocally()
  else if (command === 'Account') openAccount()
  else if (command === 'Crop canvas') {
    // Closing the dialog first, because an opening or closing one ends cropping.
    activeDialog.value = ''
    studio.value?.startCropping()
  } else activeDialog.value = command
}

// The dialog stays after a refusal, which it shows with the values that were chosen.
function changeProperties(change: Properties) {
  if (changeDocument((engine) => engine.changeProperties(change)))
    activeDialog.value = ''
}

function resizeCanvas(bounds: Rect) {
  if (changeDocument((engine) => engine.changeBounds(bounds, 'resize')))
    activeDialog.value = ''
}

function saveLocally() {
  const document = dialogDocument.value
  if (document?.editor.closed) notify(CLOSED_MESSAGE)
  if (document?.binding.refused) activeDialog.value = CONFLICT
  else
    void document
      ?.save()
      .then(() => {
        if (dialogDocument.value === document) activeDialog.value = ''
      })
      .catch(notify)
}
// Asking again is harmless: a project that was recovered is not found again.
function recoverLateProjects() {
  return runExclusive(() => answerInTime(recoverLate(), () => void refresh()))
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
  for (const document of workspace.documents.value)
    document.cloudStatus = LOCAL_ONLY
  activeDialog.value = ''
  void refresh()
}
</script>

<template>
  <template v-if="page !== 'Studio'">
    <SiteHeader
      :page="page"
      :signed-in="!!account"
      :has-document="!!activeDocument"
      @navigate="goTo"
      @studio="showStudio"
      @account="openAccount"
    />
    <Gallery
      ref="gallery"
      :key="page"
      :home="page === 'Home'"
      :items="items"
      :open-ids="openIds"
      :has-unstored-drawing="hasUnstoredDrawing"
      :account="account"
      :wait="wait"
      :error="error"
      @retry="refresh"
      @reload="closing.reload"
      @login="openAccount"
      @start="documents.startDrawing"
      @create="activeDialog = 'New canvas'"
      @import="activeDialog = 'Import project'"
      @library="goTo('Library')"
      @open="documents.openItem"
      @manage="projectActions.open"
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
  <StudioWorkspace
    ref="studio"
    v-show="page === 'Studio'"
    :visible="page === 'Studio'"
    :dialog-open="dialogOpen"
    @activate="documents.activate"
    @close="closing.close"
    @export="activeDocument && exporting.downloadProject(activeDocument)"
    @conflict="activeDialog = CONFLICT"
  />
  <Modal
    v-if="activeDialog"
    :title="activeDialog === CONFLICT ? conflictTitle : activeDialog"
    @dismiss="cancelOpening"
    @close="activeDialog = ''"
    v-slot="{ dismiss }"
  >
    <NewCanvasDialog
      v-if="activeDialog === 'New canvas'"
      ref="newCanvasDialog"
      :create="documents.create"
      @close="dismiss"
      @show-documents="showStudio"
    />
    <CanvasPropertiesForm
      v-else-if="activeDialog === 'Canvas properties' && dialogDocument"
      :meta="dialogDocument.meta"
      @submit="changeProperties"
    />
    <ResizeCanvasForm
      v-else-if="activeDialog === 'Resize canvas' && dialogDocument"
      :meta="dialogDocument.meta"
      @submit="resizeCanvas"
    />
    <StudioMenu
      v-else-if="activeDialog === 'Studio menu'"
      :meta="dialogDocument?.meta"
      @rename="
        dialogDocument && documents.renameDocument(dialogDocument, $event)
      "
      @command="runMenuCommand"
      @activate="documents.activate"
    />
    <UnavailableTools v-else-if="activeDialog === 'Tools'" />
    <ExportArtwork
      v-else-if="activeDialog === 'Export artwork' && dialogDocument"
      :meta="dialogDocument.meta"
      @png="exporting.downloadPNG(dialogDocument)"
      @project="exporting.downloadProject(dialogDocument)"
    />
    <ImportProject
      v-else-if="activeDialog === 'Import project'"
      ref="importDialog"
      :open="documents.openFile"
      @show-documents="showStudio"
      @browse="goTo('Library')"
    />
    <ManageProject
      v-else-if="activeDialog === PROJECT_INFORMATION"
      :actions="projectActions"
    />
    <MockCloud
      v-else-if="activeDialog === 'Mock cloud' && dialogDocument"
      :document="dialogDocument"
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
      v-else-if="activeDialog === CONFLICT && dialogDocument"
      :document="dialogDocument"
      :leaving="false"
      @choose="chooseInConflict"
      @export="exporting.downloadProject(dialogDocument)"
      @open-newer="documents.openNewerVersion(dialogDocument)"
    />
    <Preferences v-else />
    <p
      role="alert"
      v-if="
        notice &&
        !question &&
        !tooLarge &&
        activeDialog !== CONFLICT &&
        activeDialog !== PROJECT_INFORMATION
      "
    >
      {{ notice }}
    </p>
  </Modal>
  <!-- These come on top of the dialog that wanted to leave or to export. -->
  <Modal
    v-if="question"
    :title="questionTitle"
    @close="question?.choose('stay')"
  >
    <SaveConflict
      v-if="question.document?.binding.refused"
      :key="question.document.key"
      :document="question.document"
      leaving
      @choose="question?.choose($event)"
      @export="exporting.downloadProject(question.document)"
    />
    <LeaveDocument
      v-else
      :question="question"
      @choose="question?.choose($event)"
      @export="exporting.downloadProject(question.document!)"
    />
  </Modal>
  <Modal
    v-if="tooLarge"
    title="Project too large"
    @close="exporting.closeTooLarge"
  >
    <LargeProject
      :active="tooLarge.document === activeDocument"
      @png="exporting.downloadPNG(tooLarge.document)"
      @recovery="exporting.downloadRecovery"
      @close="exporting.closeTooLarge"
    />
  </Modal>
  <StatusMessages
    v-if="!dialogOpen"
    :in-studio="page === 'Studio'"
    :list-shown="!!items.length"
    :wait="wait"
    :newer="newer"
    :late-count="late.length"
    :slow-open="!!slowOpen"
    :saving="!!waiting"
    :offline="offline"
    @reload="closing.reload"
    @recover="recoverLateProjects"
    @cancel-opening="documents.cancelSlowOpen"
    @cancel-saving="waiting?.cancel()"
    @show-documents="showStudio"
  />
</template>
