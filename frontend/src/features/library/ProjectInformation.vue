<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Item } from '../../services'

const props = defineProps<{ item: Item }>()
const emit = defineEmits<{
  rename: [title: string]
  duplicate: []
  export: []
  delete: []
}>()

const isLocal = computed(() => props.item.source === 'Local')
const name = ref(props.item.title)
</script>

<template>
  <img class="info" :src="item.preview" alt="" v-if="item.preview" />
  <p>
    {{ item.source }} · {{ item.width || '?' }} × {{ item.height || '?' }} px
  </p>
  <label v-if="isLocal"
    >Project name<input v-model="name" maxlength="100"
  /></label>
  <h3 v-else>{{ name }}</h3>
  <nav>
    <button
      v-if="isLocal"
      :disabled="!name.trim()"
      @click="emit('rename', name.trim())"
    >
      Rename
    </button>
    <button @click="emit('duplicate')">Duplicate</button>
    <button @click="emit('export')">Export</button>
    <button v-if="isLocal" @click="emit('delete')">Delete</button>
  </nav>
</template>
