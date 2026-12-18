import { useLayoutEffect, useRef } from 'react'

export function useModal(open = true) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    const opener = document.activeElement
    const wrap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return
      const controls = dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled])',
      )
      const first = controls[0], last = controls[controls.length - 1]
      if (!first || event.target === dialog || event.target === (event.shiftKey ? first : last)) {
        event.preventDefault()
        if (first) (event.shiftKey ? last : first).focus()
      }
    }
    dialog.addEventListener('keydown', wrap)
    dialog.showModal()
    return () => {
      dialog.removeEventListener('keydown', wrap)
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [open])
  return ref
}
