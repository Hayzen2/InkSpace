<script setup lang="ts">
const props = defineProps<{ mode: 'Sign in' | 'Register' }>()
const emit = defineEmits<{
  submit: []
  switchMode: [mode: 'Sign in' | 'Register']
}>()
const email = defineModel<string>('email', { required: true })

const otherMode = () => (props.mode === 'Register' ? 'Sign in' : 'Register')
</script>

<template>
  <form @submit.prevent="emit('submit')">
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
    <button class="primary">{{ mode }} to demo</button
    ><button type="button" @click="emit('switchMode', otherMode())">
      {{ otherMode() }}
    </button>
  </form>
</template>
