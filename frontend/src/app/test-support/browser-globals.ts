// The few browser objects that modules of the app use while they load. Import it before
// them.
const browser = new EventTarget()
const page = Object.assign(new EventTarget(), {
  hidden: false,
  documentElement: { dataset: {} },
  createElement: () => ({}),
})
Object.assign(globalThis, {
  window: Object.assign(browser, {
    setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
    confirm: () => true,
  }),
  document: page,
  confirm: () => true,
  requestAnimationFrame: (paint: () => void) => setTimeout(paint, 16),
})
