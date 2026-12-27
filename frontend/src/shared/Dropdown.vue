<script setup lang="ts" generic="T extends string">
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import { Check, ChevronDown } from 'lucide-vue-next'

const props = defineProps<{
  label: string
  modelValue: T
  options: readonly T[]
  labels?: Record<string, string>
  // For the closed control, where the full label does not fit.
  shortLabels?: Record<string, string>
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
// Typing jumps to the option that starts with the typed letters.
let typed = ''
let typedTimer: number

function revealActive() {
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

// A popover is never clipped by the inspector or a dialog, but it has to be placed
// by hand.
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
  revealActive()
}
function close() {
  menu.value?.hidePopover()
}
// Follows the trigger while the page scrolls, until the trigger is out of view.
function onScroll(e: Event) {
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
  typed = ''
  clearTimeout(typedTimer)
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', onScroll, true)
}
onBeforeUnmount(cleanup)
function onToggle(e: Event) {
  if ((e as ToggleEvent).newState === 'closed') return cleanup()
  active.value = Math.max(0, selected.value)
  trigger.value?.focus({ preventScroll: true })
  open.value = true
  window.addEventListener('resize', position)
  window.addEventListener('scroll', onScroll, true)
  nextTick(position)
}
function choose(value: T) {
  close()
  trigger.value?.focus({ preventScroll: true })
  emit('update:modelValue', value)
}
function onKeydown(e: KeyboardEvent) {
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
    clearTimeout(typedTimer)
    typed += k.toLowerCase()
    const match = props.options.findIndex((v) =>
      text(v).toLowerCase().startsWith(typed),
    )
    if (match >= 0) active.value = match
    typedTimer = window.setTimeout(() => (typed = ''), 650)
  }
  nextTick(revealActive)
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
    @keydown="onKeydown"
  >
    <!-- The short text is for the eye only; the picture-less image names the choice. -->
    <span v-if="shortLabels" aria-hidden="true">{{
      shortLabels[modelValue]
    }}</span><span
      v-if="shortLabels"
      role="img"
      class="sr-only"
      :aria-label="text(modelValue)"
    ></span
    ><span v-else>{{ text(modelValue) }}</span
    ><ChevronDown aria-hidden="true" />
  </button>
  <div
    ref="menu"
    :id="id"
    popover="auto"
    class="dropdown-menu"
    role="listbox"
    :aria-label="label + ' options'"
    @beforetoggle="onToggle"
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
