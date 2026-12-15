import { defineStore } from 'pinia'

export type Tool = 'brush' | 'eraser'
export const useEditorStore = defineStore('editor', {
  state: () => ({
    tool: 'brush' as Tool,
    color: '#e9c4ae',
    size: 14,
    opacity: 100,
    zoom: 100,
    stabilize: 28,
  }),
})
