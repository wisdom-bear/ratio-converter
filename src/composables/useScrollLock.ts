let lockCount = 0
let savedScrollY = 0

export function lockBodyScroll(): void {
  if (typeof window === 'undefined')
    return

  lockCount += 1
  if (lockCount > 1)
    return

  savedScrollY = window.scrollY
  const body = document.body
  body.style.position = 'fixed'
  body.style.top = `-${savedScrollY}px`
  body.style.left = '0'
  body.style.right = '0'
  body.style.width = '100%'
  body.style.overflow = 'hidden'
}

export function unlockBodyScroll(): void {
  if (typeof window === 'undefined' || lockCount === 0)
    return

  lockCount -= 1

  if (lockCount > 0)
    return

  const body = document.body
  body.style.position = ''
  body.style.top = ''
  body.style.left = ''
  body.style.right = ''
  body.style.width = ''
  body.style.overflow = ''

  window.scrollTo(0, savedScrollY)
}
