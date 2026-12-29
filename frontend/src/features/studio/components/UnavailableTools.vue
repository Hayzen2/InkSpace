<script setup lang="ts">
const tools = [
  'Fill bucket',
  'Gradient',
  'Rectangle selection',
  'Ellipse selection',
  'Lasso',
  'Magic wand',
  'Move / transform',
  'Shapes',
  'Lines',
  'Symmetry ruler',
  'Perspective guides',
]
</script>

<template>
  <p>These tools aren’t available in the drawing engine yet.</p>
  <nav>
    <button disabled v-for="tool in tools" :key="tool">{{ tool }}</button>
  </nav>
</template>
