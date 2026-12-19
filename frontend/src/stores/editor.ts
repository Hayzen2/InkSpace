import { defineStore } from 'pinia'

export type Tool =
  | 'brush'
  | 'eraser'
  | 'hand'
  | 'picker'
  | 'zoom'
  | 'pen'
  | 'pencil'
  | 'airbrush'
export const useEditorStore = defineStore('editor', {
  state: () => ({
    tool: 'brush' as Tool,
    color: '#24343b',
    background: '#ffffff',
    curve: 1,
    pressure: true,
    flow: 100,
    hardness: 100,
    spacing: 18,
    size: 14,
    opacity: 100,
    zoom: 100,
    stabilize: 28,
  }),
})
