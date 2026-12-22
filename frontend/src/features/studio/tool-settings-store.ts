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

// Applied when the tool is chosen. The other tools keep the current settings.
const brushDefaults: Partial<
  Record<Tool, { size: number; hardness: number; flow: number }>
> = {
  brush: { size: 14, hardness: 100, flow: 100 },
  pen: { size: 4, hardness: 100, flow: 100 },
  pencil: { size: 8, hardness: 84, flow: 36 },
  airbrush: { size: 96, hardness: 0, flow: 9 },
}

export const useToolSettings = defineStore('editor', {
  state: () => ({
    tool: 'brush' as Tool,
    color: '#24343b',
    background: '#ffffff',
    // Exponent applied to pen pressure.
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
  actions: {
    chooseTool(tool: Tool) {
      this.$patch({ tool, ...brushDefaults[tool] })
    },
  },
})
