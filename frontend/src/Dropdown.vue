<script setup lang="ts" generic="T extends string">
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import { Check, ChevronDown } from 'lucide-vue-next'

const props = defineProps<{
  label: string
  modelValue: T
  options: readonly T[]
  labels?: Record<string, string>
  disabled?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const text = (value: T) => props.labels?.[value] ?? value
const id = useId()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const open = ref(false)
const selected = computed(() => props.options.indexOf(props.modelValue))
const active = ref(0)
let prefix = ''
let timer: number

function reveal() {
  if (!open.value) return
  const list = menu.value!
  const row = list.children[active.value] as HTMLElement
  if (!row) return
  if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
  else if (
    row.offsetTop + row.offsetHeight >
    list.scrollTop + list.clientHeight
  )
    list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
}

// Popovers render above clipping inspectors and modal dialogs.
function position() {
  if (!open.value) return
  const rect = trigger.value!.getBoundingClientRect()
  const list = menu.value!
  const above = rect.top - 12
  const below = innerHeight - rect.bottom - 12
  const width = Math.min(innerWidth - 16, Math.max(rect.width, 156))
  list.style.width = width + 'px'
  list.style.left =
    Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + 'px'
  const up = below < Math.min(list.scrollHeight + 2, 320) && above > below
  list.style.maxHeight = Math.min(320, up ? above : below) + 'px'
  list.style.top =
    (up ? rect.top - list.offsetHeight - 4 : rect.bottom + 4) + 'px'
  reveal()
}
function close() {
  menu.value?.hidePopover()
}
function scroll(e: Event) {
  if (e.target === menu.value) return
  const rect = trigger.value!.getBoundingClientRect()
  const bounds =
    e.target instanceof Element ? e.target.getBoundingClientRect() : null
  if (
    rect.bottom <= (bounds?.top ?? 0) ||
    rect.top >= (bounds?.bottom ?? innerHeight)
  )
    close()
  else position()
}
function cleanup() {
  open.value = false
  prefix = ''
  clearTimeout(timer)
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', scroll, true)
}
onBeforeUnmount(cleanup)
function toggle(e: Event) {
  if ((e as ToggleEvent).newState === 'closed') return cleanup()
  active.value = Math.max(0, selected.value)
  trigger.value?.focus({ preventScroll: true })
  open.value = true
  window.addEventListener('resize', position)
  window.addEventListener('scroll', scroll, true)
  nextTick(position)
}
function choose(value: T) {
  close()
  trigger.value?.focus({ preventScroll: true })
  emit('update:modelValue', value)
}
function key(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey) return
  const k = e.key
  if (k === 'Tab') {
    if (open.value) close()
    return
  }
  if (k === 'Escape' && !open.value) return
  if (
    k.length !== 1 &&
    !['ArrowUp', 'ArrowDown', 'Enter', 'Home', 'End', 'Escape'].includes(k)
  )
    return
  e.preventDefault()
  e.stopPropagation()
  if (k === 'Escape') return close()
  if (k === 'Enter' || k === ' ') {
    if (open.value) choose(props.options[active.value])
    else menu.value?.showPopover()
    return
  }
  const last = props.options.length - 1
  if (!open.value) menu.value?.showPopover()
  if (k === 'Home') active.value = 0
  else if (k === 'End') active.value = last
  else if (k === 'ArrowUp') active.value = Math.max(0, active.value - 1)
  else if (k === 'ArrowDown') active.value = Math.min(last, active.value + 1)
  else {
    clearTimeout(timer)
    prefix += k.toLowerCase()
    const match = props.options.findIndex((v) =>
      text(v).toLowerCase().startsWith(prefix),
    )
    if (match >= 0) active.value = match
    timer = window.setTimeout(() => (prefix = ''), 650)
  }
  nextTick(reveal)
}
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="dropdown"
    role="combobox"
    :aria-label="label"
    :aria-expanded="open"
    :aria-controls="id"
    :aria-activedescendant="open ? id + '-' + active : undefined"
    :disabled="disabled"
    :popovertarget="id"
    @keydown="key"
  >
    <span>{{ text(modelValue) }}</span><ChevronDown aria-hidden="true" />
  </button>
  <div
    ref="menu"
    :id="id"
    popover="auto"
    class="dropdown-menu"
    role="listbox"
    :aria-label="label + ' options'"
    @beforetoggle="toggle"
    @mousedown.prevent
    @click.prevent
  >
    <div
      v-for="(value, i) in open ? options : []"
      :id="id + '-' + i"
      :key="value"
      role="option"
      :aria-selected="value === modelValue"
      :class="{ highlighted: active === i }"
      @pointermove="active = i"
      @click="choose(value)"
    >
      {{ text(value) }}<Check v-if="value === modelValue" aria-hidden="true" />
    </div>
  </div>
</template>
