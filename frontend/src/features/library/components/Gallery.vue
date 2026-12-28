<script setup lang="ts">
import Dropdown from '../../../shared/Dropdown.vue'
import { computed, onBeforeUpdate, onUpdated, useTemplateRef, watch } from 'vue'
import {
  ArrowRight,
  Brush,
  Plus,
  FolderOpen,
  Search,
  LayoutGrid,
  List,
  Ellipsis,
  Cloud,
  HardDrive,
  Images,
} from 'lucide-vue-next'
import { samples } from '../../../services/sample-artworks'
import type { Item } from '../../../services'
import { FILTERS, findProjects, ORDERS } from '../domain/library-view'
import { libraryView } from '../stores/library-view-state'
import { shownTitle } from '../../../shared/shown-title'
import ProjectThumbnail from './ProjectThumbnail.vue'
import type { LibraryWait } from '../composables/use-library'
const props = defineProps<{
  home: boolean
  items: Item[]
  // Local projects with a document tab.
  openIds: string[]
  // Whether a drawing is open that is not known to be stored.
  hasUnstoredDrawing: boolean
  account: string
  // Why the local projects are not shown yet.
  wait: LibraryWait | null
  error: string
}>()
const emit = defineEmits<{
  open: [item: Item]
  manage: [item: Item]
  create: []
  start: []
  import: []
  library: []
  login: []
  retry: []
  reload: []
}>()

const ORDER_NAMES = {
  newest: 'Last modified — newest first',
  oldest: 'Last modified — oldest first',
  'a-z': 'Name — A to Z',
  'z-a': 'Name — Z to A',
}
const SHORT_ORDER_NAMES = {
  newest: 'Newest',
  oldest: 'Oldest',
  'a-z': 'A to Z',
  'z-a': 'Z to A',
}

const visible = computed(() =>
  props.home
    ? props.items.length
      ? props.items.slice(0, 4)
      : samples
    : findProjects(
        libraryView.filter === 'Samples' ? samples : props.items,
        libraryView,
      ),
)
const searching = computed(() => !!libraryView.query.trim())
// In place of an empty list. Beside a list, the app shows a notice instead, so the
// projects do not move.
const showsWait = computed(() => {
  if (!props.wait) return false
  if (props.home) return !props.items.length
  return (
    ['Recent', 'Local'].includes(libraryView.filter) && !visible.value.length
  )
})

// Said instead of calling the library empty.
const showsUnstored = computed(
  () =>
    props.hasUnstoredDrawing &&
    !searching.value &&
    libraryView.filter !== 'Mock cloud',
)

// The focus follows the project, because its card moves when the order changes and
// disappears when it is deleted.
type CardButton = '.work' | '.more'
const works = useTemplateRef('works')
const newCanvas = useTemplateRef('newCanvas')
const keyOf = (item: Item) => item.source + item.id
const cards = () => [...(works.value?.querySelectorAll('article') ?? [])]

// Uses the card that took the place of a missing one, else the one before it.
function focusCard(
  key: string,
  place: number,
  target: CardButton,
  options?: FocusOptions,
) {
  const all = cards()
  const at = visible.value.findIndex((item) => keyOf(item) === key)
  const card = all[at < 0 ? Math.min(place, all.length - 1) : at]
  const button = card?.querySelector<HTMLElement>(target) ?? newCanvas.value
  button?.focus(options)
}

// The project whose dialog is open.
let managed = { key: '', place: 0 }
function manage(item: Item) {
  managed = { key: keyOf(item), place: visible.value.indexOf(item) }
  emit('manage', item)
}
watch(visible, (_, before) => {
  const place = before.findIndex((item) => keyOf(item) === managed.key)
  if (place >= 0) managed.place = place
})
defineExpose({
  focusNewCanvas: () => newCanvas.value?.focus(),
  focusManaged: () => focusCard(managed.key, managed.place, '.more'),
})

// The projects as the cards still show them while an update is prepared.
let visibleBefore = visible.value
let focused: { key: string; place: number; target: CardButton } | null = null
onBeforeUpdate(() => {
  const place = cards().findIndex((card) =>
    card.contains(document.activeElement),
  )
  const item = visibleBefore[place]
  focused = item
    ? {
        key: keyOf(item),
        place,
        target: document.activeElement!.matches('.more') ? '.more' : '.work',
      }
    : null
})
onUpdated(() => {
  visibleBefore = visible.value
  if (focused && document.activeElement === document.body)
    focusCard(focused.key, focused.place, focused.target, {
      preventScroll: true,
    })
})
</script>
<template>
  <main class="gallery">
    <section v-if="home" class="hero">
      <div>
        <h1>Welcome to <br />Inkspace<span>.</span></h1>
        <p>A drawing studio in your browser.</p>
        <button class="primary big" @click="$emit('start')">
          <Brush />Start drawing<ArrowRight />
        </button>
        <footer>
          <button ref="newCanvas" @click="$emit('create')">
            <Plus />New canvas</button
          ><button @click="$emit('import')"><FolderOpen />Open file</button>
        </footer>
      </div>
      <button class="print" @click="$emit('open', samples[2])">
        <img src="/wave.jpg" alt="Open The Great Wave sample" /><small
          >The Great Wave · K. Hokusai <ArrowRight
        /></small>
      </button>
    </section>
    <header v-else class="library-title">
      <h1>Library</h1>
      <button @click="$emit('import')"><FolderOpen />Import</button
      ><button ref="newCanvas" class="primary" @click="$emit('create')">
        <Plus />New canvas
      </button>
    </header>
    <header v-if="home" class="section-title">
      <h2>{{ items.length ? 'Recent projects' : 'Sample artworks' }}</h2>
      <button @click="$emit('library')">View library <ArrowRight /></button>
    </header>
    <template v-else
      ><nav class="filters" aria-label="Library filters">
        <button
          v-for="name in FILTERS"
          :key="name"
          :aria-pressed="libraryView.filter === name"
          @click="libraryView.filter = name"
        >
          {{ name }}
        </button>
      </nav>
      <header class="search">
        <Search /><input
          type="search"
          v-model="libraryView.query"
          placeholder="Search projects"
          aria-label="Search projects"
        /><Dropdown
          label="Sort projects"
          v-model="libraryView.order"
          :options="ORDERS"
          :labels="ORDER_NAMES"
          :short-labels="SHORT_ORDER_NAMES"
        /><button
          title="Grid view"
          :aria-pressed="!libraryView.list"
          @click="libraryView.list = false"
        >
          <LayoutGrid /></button
        ><button
          title="List view"
          :aria-pressed="libraryView.list"
          @click="libraryView.list = true"
        >
          <List />
        </button></header
    ></template>
    <p v-if="error" role="alert">
      {{ error }} <button @click="$emit('retry')">Retry</button>
    </p>
    <p v-if="showsWait" role="status" class="wait">
      <template v-if="wait === 'opening'">Opening library…</template>
      <template v-else-if="wait === 'blocked'"
        >Close other Inkspace tabs to open your library.</template
      >
      <template v-else
        >Your browser is slow to open its storage. You can start drawing; your
        projects appear when it is ready.
        <button @click="$emit('reload')">Reload</button></template
      >
    </p>
    <section
      v-else-if="!home && libraryView.filter === 'Mock cloud' && !account"
      class="empty"
    >
      <Cloud />
      <h2>Preview cloud projects</h2>
      <p>Simulated for this session only.</p>
      <button @click="$emit('login')">Sign in to demo</button>
    </section>
    <section v-else-if="!visible.length && (!error || searching)" class="empty">
      <Images />
      <h2 v-if="showsUnstored">Your drawing is not saved</h2>
      <h2 v-else>
        {{ searching ? 'No matches' : 'Your first canvas awaits' }}
      </h2>
      <p v-if="showsUnstored">It is still open in the studio.</p>
      <button v-if="searching" @click="libraryView.query = ''">
        Clear search</button
      ><button v-else @click="$emit('create')">New canvas</button>
    </section>
    <section
      v-else
      ref="works"
      class="works"
      :class="{ rows: libraryView.list && !home }"
    >
      <article v-for="item in visible" :key="keyOf(item)">
        <button class="work" @click="$emit('open', item)">
          <ProjectThumbnail :item="item" /><span
            ><strong
              :title="item.source === 'Local' ? item.title : undefined"
              >{{ shownTitle(item.title) }}</strong
            ><small
              ><Cloud v-if="item.source === 'Mock cloud'" /><HardDrive
                v-if="item.source === 'Local'"
              />{{ item.source === 'Sample' ? item.author : item.source }}
              {{
                item.source === 'Local' && openIds.includes(item.id)
                  ? '· Open'
                  : ''
              }}</small
            ><small v-if="item.source === 'Local'"
              >Modified
              {{ new Date(item.updatedAt).toLocaleDateString() }}</small
            ></span
          >
        </button>
        <button
          class="more"
          :aria-label="'Options for ' + shownTitle(item.title)"
          @click="manage(item)"
        >
          <Ellipsis />
        </button>
      </article>
    </section>
  </main>
</template>
