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
const p = defineProps<{
  home: boolean
  items: Item[]
  account: string
  loading: boolean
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
}>()
const query = ref(''),
  tab = ref('Recent'),
  order = ref('Newest'),
  list = ref(false)
const visible = computed(() => {
  if (p.home) return p.items.length ? p.items.slice(0, 4) : samples
  const data = tab.value === 'Samples' ? samples : p.items
  return data
    .filter(
      (i) =>
        (['Samples', 'Recent'].includes(tab.value) || i.source === tab.value) &&
        i.title.toLowerCase().includes(query.value.toLowerCase()),
    )
    .sort((a, b) =>
      order.value === 'Name'
        ? a.title.localeCompare(b.title)
        : (b.updatedAt - a.updatedAt) * (order.value === 'Newest' ? 1 : -1),
    )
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
          v-for="t in ['Recent', 'Local', 'Mock cloud', 'Samples']"
          :key="t"
          :aria-pressed="tab === t"
          @click="tab = t"
        >
          {{ t }}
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
        /><button title="Grid view" :aria-pressed="!list" @click="list = false">
          <LayoutGrid /></button
        ><button title="List view" :aria-pressed="list" @click="list = true">
          <List />
        </button></header
    ></template>
    <p v-if="error" role="alert">
      {{ error }} <button @click="$emit('retry')">Retry</button>
    </p>
    <p v-if="loading" role="status">Opening library…</p>
    <section
      v-else-if="!home && tab === 'Mock cloud' && !account"
      class="empty"
    >
      <Cloud />
      <h2>Preview cloud projects</h2>
      <p>Simulated for this session only.</p>
      <button @click="$emit('login')">Sign in to demo</button>
    </section>
    <section v-else-if="!visible.length" class="empty">
      <Images />
      <h2>{{ query ? 'No matches' : 'Your first canvas awaits' }}</h2>
      <button v-if="query" @click="query = ''">Clear search</button
      ><button v-else @click="$emit('create')">New canvas</button>
    </section>
    <section v-else class="works" :class="{ rows: list && !home }">
      <article v-for="i in visible" :key="i.source + i.id">
        <button class="work" @click="$emit('open', i)">
          <img v-if="i.preview" :src="i.preview" alt="" /><span
            v-else
            class="placeholder"
            ><Images /></span
          ><span
            ><strong>{{ i.title }}</strong
            ><small
              ><Cloud v-if="i.source === 'Mock cloud'" /><HardDrive
                v-if="i.source === 'Local'"
              />{{ i.source === 'Sample' ? i.author : i.source }}
              {{
                i.source === 'Local'
                  ? '· ' + new Date(i.updatedAt).toLocaleDateString()
                  : ''
              }}</small
            ></span
          >
        </button>
        <button
          class="more"
          :aria-label="'Options for ' + i.title"
          @click="$emit('manage', i)"
        >
          <Ellipsis />
        </button>
      </article>
    </section>
  </main>
</template>
