import * as Dialog from '@radix-ui/react-dialog'
import type { Editor } from '@tiptap/react'
import { useEffect, useRef, useState } from 'react'
import { inAndroidApp } from '../lib/keys'
import { Button, IconButton } from './Button'
import { CloseIcon, DownloadIcon, PhotoIcon } from './icons'
import { download, fileName } from './markdown'
import { photoData, photoUrl, type Tapped } from './photos'
import { TitleStripes } from './pixels'

const MAX_ZOOM = 8
// A tap on the photo steps through these and back to the start.
const TAP_ZOOMS = [1, 2.5, 6]

// A photo of the note over the whole screen, opened by a tap on it. It is a page of its own in the browser's history,
// so Back closes the photo and not the note.
export function PhotoViewer({ id, editor }: { id: string; editor: Editor | null }) {
  const [shown, setShown] = useState<(Tapped & { title: string }) | null>(null)
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    const { dom } = editor.view
    const open = (e: Event) => {
      const tapped = (e as CustomEvent<Tapped>).detail
      const line = editor.state.doc.nodeAt(tapped.getPos()!)
      // A reload with a photo open comes back to the note on the photo's page.
      if (!history.state?.photo) history.pushState({ ...history.state, photo: true }, '')
      setShown({ ...tapped, title: line?.firstChild?.textContent || 'Photo' })
    }
    const back = () => setShown(null)
    dom.addEventListener('photo', open)
    addEventListener('popstate', back)
    return () => {
      dom.removeEventListener('photo', open)
      removeEventListener('popstate', back)
    }
  }, [editor])
  if (!shown || !editor) return null

  const close = () => history.back()
  const save = () => {
    // The Android app can only read a download that carries its bytes in its link.
    if (inAndroidApp()) Object.assign(document.createElement('a'), { href: photoData(shown.photo), download: '' }).click()
    else download(`${fileName(id)}.jpg`, shown.photo.jpeg, 'image/jpeg')
  }
  const remove = () => {
    editor.commands.command(({ tr }) => {
      const at = shown.getPos()
      const node = at == null ? null : tr.doc.nodeAt(at)
      if (at == null || node?.attrs.photo !== shown.id) return false
      if (node.type.name === 'photo') tr.delete(at, at + node.nodeSize)
      else tr.setNodeMarkup(at, undefined, { ...node.attrs, photo: null, photoWidth: null })
      return true
    })
    close()
  }

  return (
    <Dialog.Root open onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          // Focus would start on Remove photo, one Enter away from removing it.
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            ;(e.currentTarget as HTMLElement).focus()
          }}
          // Focus back in the note would raise a phone's keyboard.
          onCloseAutoFocus={(e) => matchMedia('(pointer: coarse)').matches && e.preventDefault()}
          className="fixed inset-0 z-20 flex flex-col bg-sunken outline-none print:hidden"
        >
          <header className="note-header flex shrink-0 items-center gap-2 border-b-2 border-border bg-accent px-3 py-2 text-on-accent">
            <TitleStripes icon={<PhotoIcon />}>
              <Dialog.Title data-title className="min-w-0 flex-1 truncate text-lg font-bold">
                {shown.title}
              </Dialog.Title>
            </TitleStripes>
            {editor.isEditable && (
              <div data-actions className="contents">
                <Button onClick={remove}>Remove photo</Button>
              </div>
            )}
            <IconButton label="Download" onClick={save}>
              <DownloadIcon />
            </IconButton>
            <IconButton label="Close" className="-mr-1" onClick={close}>
              <CloseIcon />
            </IconButton>
          </header>
          <Zoom src={photoUrl(shown.photo)} onTapOutside={close} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

// One finger or the mouse moves the photo, and two fingers or the wheel zoom it. A tap on the photo zooms it a step, and
// a tap beside it closes it. Ours, since the Android app's webview doesn't pinch and a browser would zoom the whole app.
function Zoom({ src, onTapOutside }: { src: string; onTapOutside: () => void }) {
  const frame = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const tap = useRef<{ x: number; y: number } | null>(null)
  // Closing waits for the tap's click, which would otherwise land on the note under the photo.
  const leaving = useRef(false)

  // Scales around `from` and moves that spot to `to`, both measured from the middle of the frame, and keeps the photo's
  // edges from coming inside the frame's.
  const zoom = (by: number, from: { x: number; y: number }, to = from) =>
    setView((was) => {
      const scale = Math.min(MAX_ZOOM, Math.max(1, was.scale * by))
      const keep = (at: number, size: number, room: number) => {
        const most = Math.max(0, (size * scale - room) / 2)
        return Math.min(most, Math.max(-most, at))
      }
      const grow = scale / was.scale
      const { clientWidth, clientHeight } = frame.current!
      const { offsetWidth, offsetHeight } = img.current!
      return {
        scale,
        x: keep(to.x - (from.x - was.x) * grow, offsetWidth, clientWidth),
        y: keep(to.y - (from.y - was.y) * grow, offsetHeight, clientHeight),
      }
    })
  const place = (e: React.PointerEvent) => {
    const box = frame.current!.getBoundingClientRect()
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 }
  }
  // Where the fingers are between them, and how far apart.
  const fingers = () => {
    const [a, b = a] = [...pointers.current.values()]
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, apart: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
  }
  const lift = (e: React.PointerEvent) => pointers.current.delete(e.pointerId)
  // A trackpad's pinch arrives as the wheel with Ctrl held, which the browser would take for zooming the whole page.
  useEffect(() => {
    const el = frame.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const box = el.getBoundingClientRect()
      const at = { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 }
      zoom(Math.exp(-e.deltaY / (e.ctrlKey ? 100 : 400)), at)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  return (
    <div
      ref={frame}
      className="flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        pointers.current.set(e.pointerId, place(e))
        tap.current = pointers.current.size === 1 ? place(e) : null
      }}
      onPointerMove={(e) => {
        if (!pointers.current.has(e.pointerId)) return
        const before = fingers()
        pointers.current.set(e.pointerId, place(e))
        const after = fingers()
        // A finger is never quite still during a tap.
        if (tap.current && Math.hypot(after.mid.x - tap.current.x, after.mid.y - tap.current.y) < 8) return
        tap.current = null
        zoom(after.apart / before.apart, before.mid, after.mid)
      }}
      onPointerUp={(e) => {
        const { left, right, top, bottom } = img.current!.getBoundingClientRect()
        const onPhoto = e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom
        leaving.current = Boolean(tap.current) && !onPhoto
        if (tap.current && onPhoto) zoom((TAP_ZOOMS.find((step) => step > view.scale + 0.01) ?? 1) / view.scale, tap.current)
        tap.current = null
        lift(e)
      }}
      onPointerCancel={lift}
      onClick={() => leaving.current && onTapOutside()}
    >
      <img
        ref={img}
        src={src}
        alt="Photo"
        draggable={false}
        className={`max-h-full max-w-full select-none ${view.scale < TAP_ZOOMS.at(-1)! ? 'cursor-zoom-in' : 'cursor-zoom-out'}`}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      />
    </div>
  )
}
