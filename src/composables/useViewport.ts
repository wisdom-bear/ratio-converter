export function setupViewportHeight(): void {
  if (typeof window === 'undefined')
    return

  const apply = (): void => {
    const viewport = window.visualViewport
    const height = viewport?.height ?? window.innerHeight
    const root = document.documentElement.style
    root.setProperty('--vv-height', `${Math.round(height)}px`)
  }

  apply()

  window.visualViewport?.addEventListener('resize', apply)
  window.visualViewport?.addEventListener('scroll', apply)
  window.addEventListener('resize', apply)
  window.addEventListener('orientationchange', apply)
}
