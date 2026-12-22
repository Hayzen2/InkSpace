<script setup lang="ts">
import Dropdown from '../../shared/Dropdown.vue'
import { computed, ref } from 'vue'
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
import { samples } from '../../services/sample-artworks'
import type { Item } from '../../services'
import type { LibraryWait } from './use-library'
const props = defineProps<{
  home: boolean
  items: Item[]
  account: string
  // Why the local projects are not shown yet.
  wait: LibraryWait | null
  error: string
}>()
defineEmits<{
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

const query = ref('')
const tab = ref('Recent')
const order = ref('Newest')
const listView = ref(false)
const visible = computed(() => {
  if (props.home) return props.items.length ? props.items.slice(0, 4) : samples
  const data = tab.value === 'Samples' ? samples : props.items
  return data
    .filter(
      (item) =>
        (['Samples', 'Recent'].includes(tab.value) ||
          item.source === tab.value) &&
        item.title.toLowerCase().includes(query.value.toLowerCase()),
    )
    .sort((a, b) =>
      order.value === 'Name'
        ? a.title.localeCompare(b.title)
        : (b.updatedAt - a.updatedAt) * (order.value === 'Newest' ? 1 : -1),
    )
})
// In place of an empty list. Beside a list, the app shows a notice instead, so the
// projects do not move.
const showsWait = computed(() => {
  if (!props.wait) return false
  if (props.home) return !props.items.length
  return ['Recent', 'Local'].includes(tab.value) && !visible.value.length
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
          <button @click="$emit('create')"><Plus />New canvas</button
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
      ><button class="primary" @click="$emit('create')">
        <Plus />New canvas
      </button>
    </header>
    <header v-if="home" class="section-title">
      <h2>{{ items.length ? 'Recent projects' : 'Sample artworks' }}</h2>
      <button @click="$emit('library')">View library <ArrowRight /></button>
    </header>
    <template v-else
      ><nav class="filters">
        <button
          v-for="name in ['Recent', 'Local', 'Mock cloud', 'Samples']"
          :key="name"
          :aria-pressed="tab === name"
          @click="tab = name"
        >
          {{ name }}
        </button>
      </nav>
      <header class="search">
        <Search /><input
          type="search"
          v-model="query"
          placeholder="Search projects"
          aria-label="Search projects"
        /><Dropdown
          label="Sort projects"
          v-model="order"
          :options="['Newest', 'Oldest', 'Name']"
        /><button
          title="Grid view"
          :aria-pressed="!listView"
          @click="listView = false"
        >
          <LayoutGrid /></button
        ><button
          title="List view"
          :aria-pressed="listView"
          @click="listView = true"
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
      v-else-if="!home && tab === 'Mock cloud' && !account"
      class="empty"
    >
      <Cloud />
      <h2>Preview cloud projects</h2>
      <p>Simulated for this session only.</p>
      <button @click="$emit('login')">Sign in to demo</button>
    </section>
    <section v-else-if="!visible.length && (!error || query)" class="empty">
      <Images />
      <h2>{{ query ? 'No matches' : 'Your first canvas awaits' }}</h2>
      <button v-if="query" @click="query = ''">Clear search</button
      ><button v-else @click="$emit('create')">New canvas</button>
    </section>
    <section v-else class="works" :class="{ rows: listView && !home }">
      <article v-for="item in visible" :key="item.source + item.id">
        <button class="work" @click="$emit('open', item)">
          <img v-if="item.preview" :src="item.preview" alt="" /><span
            v-else
            class="placeholder"
            ><Images /></span
          ><span
            ><strong>{{ item.title }}</strong
            ><small
              ><Cloud v-if="item.source === 'Mock cloud'" /><HardDrive
                v-if="item.source === 'Local'"
              />{{ item.source === 'Sample' ? item.author : item.source }}
              {{
                item.source === 'Local'
                  ? '· ' + new Date(item.updatedAt).toLocaleDateString()
                  : ''
              }}</small
            ></span
          >
        </button>
        <button
          class="more"
          :aria-label="'Options for ' + item.title"
          @click="$emit('manage', item)"
        >
          <Ellipsis />
        </button>
      </article>
    </section>
  </main>
</template>
