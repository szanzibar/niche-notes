import type { EditorState } from '@tiptap/pm/state'
import { type Editor, Node } from '@tiptap/react'
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { toBase64 } from '../sync/store'
import { RESIZE } from './icons'

export interface Photo {
  jpeg: Uint8Array<ArrayBuffer>
  width: number
  height: number
}

// A photo sits in its note's `photos` map, and the text holds only its id, so moving one never stores it again.
// Known and accepted: a removed photo stays there until the note is deleted forever, since Undo and History need it.
export const photosOf = (doc: Y.Doc) => doc.getMap<Photo>('photos')
export const photosIn = (state: EditorState) => photosOf(ySyncPluginKey.getState(state)!.doc)

// Whether what the map holds is a photo, since anyone who can edit the note can write anything there.
export const isPhoto = (photo: unknown): photo is Photo => (photo as Photo | null | undefined)?.jpeg instanceof Uint8Array

// One link per photo until the page closes, since a drag draws its preview from a copy of the picture.
const urls = new WeakMap<Photo, string>()
export function photoUrl(photo: Photo) {
  const url = urls.get(photo) ?? URL.createObjectURL(new Blob([photo.jpeg], { type: 'image/jpeg' }))
  urls.set(photo, url)
  return url
}
export const photoData = ({ jpeg }: Photo) => `data:image/jpeg;base64,${toBase64(jpeg)}`

export interface Tapped {
  photo: Photo
  id: string
  getPos: () => number | undefined
}

// The picture in the text. A tap opens it, and leaves the cursor and the keyboard where they were.
export function drawPhoto(editor: Editor, id: string, getPos: () => number | undefined) {
  const photo = photosIn(editor.state).get(id)
  if (!isPhoto(photo)) return null
  const img = document.createElement('img')
  img.className = 'photo'
  img.alt = 'Open photo'
  img.role = 'button'
  img.contentEditable = 'false'
  img.draggable = false
  img.src = photoUrl(photo)
  img.addEventListener('mousedown', (e) => e.preventDefault())
  img.addEventListener('click', () =>
    editor.view.dom.dispatchEvent(new CustomEvent<Tapped>('photo', { detail: { photo, id, getPos } })),
  )
  return { img, photo }
}

export const photoAttribute = {
  default: null,
  keepOnSplit: false,
  parseHTML: (el: HTMLElement) => el.getAttribute('data-photo'),
  renderHTML: ({ photo }: Record<string, string | null>) => (photo ? { 'data-photo': photo } : {}),
}

const widthAttribute = (attr: 'width' | 'photoWidth', html: string) => ({
  default: null,
  keepOnSplit: false,
  parseHTML: (el: HTMLElement) => {
    const width = Number(el.getAttribute(html))
    return Number.isFinite(width) && width > 0 ? Math.round(width) : null
  },
  renderHTML: (attrs: Record<string, number | null>) => (attrs[attr] ? { [html]: attrs[attr] } : {}),
})

export const photoWidthAttribute = widthAttribute('photoWidth', 'data-photo-width')

const MIN_HEIGHT = 48

// Keeps the top of the note still while resizing a photo near the bottom, and lets the extra room go as you scroll up.
const floors = new WeakMap<HTMLElement, { settle: () => void; clear: () => void }>()

function holdScroll(dom: HTMLElement) {
  const body = dom.closest<HTMLElement>('.editor-body')
  const scroller = dom.closest<HTMLElement>('[data-body]')
  if (!body || !scroller) return
  const view = scroller.clientHeight
  let floor = Math.min(body.offsetHeight, Math.ceil(scroller.scrollTop + view))
  floors.get(body)?.clear()
  const naturalHeight = () => {
    const last = body.lastElementChild
    if (!last) return 0
    const bottom = last.getBoundingClientRect().bottom - body.getBoundingClientRect().top
    return Math.ceil(bottom + parseFloat(getComputedStyle(last).marginBottom) + parseFloat(getComputedStyle(body).paddingBottom))
  }
  const clear = () => {
    body.style.minHeight = ''
    scroller.style.overflowAnchor = ''
    scroller.removeEventListener('scroll', trim)
    removeEventListener('resize', trim)
    if (floors.get(body)?.clear === clear) floors.delete(body)
  }
  const trim = () => {
    const next = Math.ceil(scroller.scrollTop + scroller.clientHeight)
    if (next >= floor) return
    if (next <= scroller.clientHeight || naturalHeight() + 1 >= next) clear()
    else {
      floor = next
      body.style.minHeight = `${floor}px`
    }
  }
  const settle = () => {
    if (floor <= scroller.clientHeight || naturalHeight() + 1 >= floor) clear()
  }
  scroller.style.overflowAnchor = 'none'
  if (floor > view) {
    body.style.minHeight = `${floor}px`
    scroller.addEventListener('scroll', trim, { passive: true })
    addEventListener('resize', trim)
  }
  floors.set(body, { settle, clear })
  return floors.get(body)!
}

export interface ResizablePhoto {
  dom: HTMLDivElement
  setWidth: (width: number | null) => void
  destroy: () => void
}

interface FrameOptions {
  editor: Editor
  id: string
  getPos: () => number | undefined
  width: number | null
  attr: 'width' | 'photoWidth'
  className: string
  defaultWidth: (photo: Photo) => string
  minWidth: number
  room: (dom: HTMLElement) => number
  onResize?: () => void
}

// A photo in a frame whose bottom-right corner drags to resize it, and double-clicks to reset its size.
export function photoFrame({ editor, id, getPos, width: initial, attr, className, defaultWidth, minWidth, room, onResize }: FrameOptions): ResizablePhoto | null {
  const drawn = drawPhoto(editor, id, getPos)
  if (!drawn) return null
  const { width, height } = drawn.photo
  let saved = initial

  const dom = document.createElement('div')
  dom.className = `photo-frame ${className}`
  dom.contentEditable = 'false'
  const size = (wide: number | null) => (wide ? `${wide}px` : defaultWidth(drawn.photo))
  // Its place is held before the picture is decoded, so the text under it doesn't jump.
  drawn.img.style.aspectRatio = `${width} / ${height}`
  dom.style.width = size(saved)

  const handle = document.createElement('span')
  handle.className = 'photo-resize'
  handle.contentEditable = 'false'
  handle.role = 'button'
  handle.ariaLabel = handle.title = 'Resize photo'
  handle.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="${RESIZE}"/></svg>`

  const commit = (wide: number | null) => {
    const at = getPos()
    if (at == null) return
    // A step of its own, so Undo takes back the resize and not the typing before it.
    yUndoPluginKey.getState(editor.state)?.undoManager.stopCapturing()
    editor.commands.command(({ tr }) => {
      const latest = tr.doc.nodeAt(at)
      if (!latest || latest.attrs.photo !== id) return false
      tr.setNodeAttribute(at, attr, wide)
      return true
    })
  }

  let drag: { id: number; x: number; y: number; w: number; h: number; min: number; max: number; moved: boolean; next: number } | null = null
  let lastTap: { at: number; x: number; y: number } | null = null
  const finish = (save: boolean, tap?: { x: number; y: number }) => {
    if (!drag) return
    const { id: pointerId, moved, next, w } = drag
    drag = null
    delete dom.dataset.resizing
    removeEventListener('keydown', cancel)
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
    if (save && moved) {
      lastTap = null
      if (next !== Math.round(w) && next !== saved) commit(next)
      else {
        dom.style.width = size(saved)
        onResize?.()
      }
    } else if (save && tap) {
      const now = Date.now()
      if (lastTap && now - lastTap.at < 350 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 24) {
        lastTap = null
        if (saved != null) {
          commit(null)
          onResize?.()
        }
      } else {
        lastTap = { at: now, x: tap.x, y: tap.y }
      }
    } else {
      lastTap = null
      dom.style.width = size(saved)
      onResize?.()
    }
    const body = dom.closest<HTMLElement>('.editor-body')
    if (body) floors.get(body)?.settle()
  }
  const cancel = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    finish(false)
  }

  // Keep touch and mouse taps on the handle out of the editable text, so mobile double-tap never moves the caret.
  const keepOut = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }
  handle.addEventListener('touchstart', (e) => editor.isEditable && keepOut(e), { passive: false })
  handle.addEventListener('touchend', keepOut)
  handle.addEventListener('mousedown', keepOut)
  handle.addEventListener('mouseup', keepOut)
  handle.addEventListener('click', keepOut)
  handle.addEventListener('dblclick', keepOut)
  handle.addEventListener('pointerdown', (e) => {
    if (!editor.isEditable || e.button > 0) return
    e.preventDefault()
    e.stopPropagation()
    handle.setPointerCapture(e.pointerId)
    holdScroll(dom)
    const { width: w, height: h } = dom.getBoundingClientRect()
    const max = Math.max(w, room(dom))
    const min = Math.min(max, width, Math.max(minWidth, Math.ceil((MIN_HEIGHT * width) / height)))
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, w, h, min, max, moved: false, next: Math.round(w) }
    dom.dataset.resizing = ''
    addEventListener('keydown', cancel)
  })
  handle.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    // A finger is never quite still during a tap.
    if (!drag.moved && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 3)) return
    drag.moved = true
    const u = dx / drag.w
    const v = dy / drag.h
    const raw = drag.w * (1 + Math.max(u, v, 0) + Math.min(u, v, 0))
    drag.next = Math.round(Math.min(drag.max, Math.max(drag.min, raw)))
    dom.style.width = `${drag.next}px`
    onResize?.()
  })
  handle.addEventListener('pointerup', (e) => {
    if (drag?.id === e.pointerId) finish(true, { x: e.clientX, y: e.clientY })
  })
  handle.addEventListener('pointercancel', (e) => {
    if (drag?.id === e.pointerId) finish(false)
  })
  handle.addEventListener('lostpointercapture', (e) => {
    if (drag?.id === e.pointerId) finish(true)
  })

  dom.append(drawn.img, handle)
  return {
    dom,
    setWidth: (wide) => {
      saved = wide
      if (!drag) {
        dom.style.width = size(wide)
        onResize?.()
      }
    },
    destroy: () => {
      const body = dom.closest<HTMLElement>('.editor-body')
      finish(false)
      if (body && !body.isConnected) floors.get(body)?.clear()
    },
  }
}

// A photo between blocks, only at the top level. In a task list a photo is an attribute of its task instead.
export const PhotoBlock = Node.create({
  name: 'photo',
  atom: true,
  addAttributes: () => ({
    photo: photoAttribute,
    width: widthAttribute('width', 'data-width'),
  }),
  parseHTML: () => [{ tag: 'div[data-photo]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes],
  // Export puts the photo itself where the id was.
  renderMarkdown: ({ attrs }) => (attrs?.photo ? `![](${attrs.photo})` : ''),
  addNodeView:
    () =>
    ({ node, editor, getPos, decorations }) => {
      let current = node
      const folded = decorations.some((d) => d.spec.folded)
      const frame = folded
        ? null
        : photoFrame({
          editor,
          id: node.attrs.photo,
          getPos,
          width: node.attrs.width,
          attr: 'width',
          className: 'photo-block',
          defaultWidth: ({ width, height }) => `min(${width}px, ${(24 * width) / height}rem)`,
          minWidth: 96,
          room: (dom) => {
            const parent = dom.parentElement!
            const style = getComputedStyle(parent)
            return parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          },
        })
      const dom = frame ? frame.dom : Object.assign(document.createElement('div'), { className: 'photo-block', hidden: folded })
      return {
        dom,
        update: (next, nextDecorations) => {
          if (
            next.type !== current.type ||
            next.attrs.photo !== current.attrs.photo ||
            nextDecorations.some((d) => d.spec.folded) !== dom.hidden
          ) {
            return false
          }
          current = next
          frame?.setWidth(next.attrs.width)
          return true
        },
        destroy: () => frame?.destroy(),
        stopEvent: (e) => !(e instanceof DragEvent),
        ignoreMutation: () => true,
      }
    },
})
