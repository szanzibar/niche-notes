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
  if (!photo) return null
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

const MIN_WIDTH = 96
const MIN_HEIGHT = 48

// A photo between blocks, only at the top level. In a task list a photo is an attribute of its task instead.
export const PhotoBlock = Node.create({
  name: 'photo',
  atom: true,
  addAttributes: () => ({
    photo: photoAttribute,
    width: {
      default: null,
      parseHTML: (el) => {
        const width = Number(el.getAttribute('data-width'))
        return Number.isFinite(width) && width > 0 ? Math.round(width) : null
      },
      renderHTML: ({ width }) => (width ? { 'data-width': width } : {}),
    },
  }),
  parseHTML: () => [{ tag: 'div[data-photo]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes],
  // Export puts the photo itself where the id was.
  renderMarkdown: ({ attrs }) => (attrs?.photo ? `![](${attrs.photo})` : ''),
  addNodeView:
    () =>
    ({ node, editor, getPos, decorations }) => {
      let current = node
      const dom = document.createElement('div')
      dom.className = 'photo-block'
      dom.hidden = decorations.some((d) => d.spec.folded)
      const drawn = !dom.hidden && drawPhoto(editor, node.attrs.photo, getPos)
      let drag: { id: number; x: number; y: number; w: number; h: number; min: number; max: number; moved: boolean; next: number } | null = null
      let stop: (() => void) | undefined
      const size = (wide: number | null) => {
        if (!drawn) return ''
        const { width, height } = drawn.photo
        return wide ? `${wide}px` : `min(${width}px, ${(24 * width) / height}rem)`
      }
      if (drawn) {
        const { width, height } = drawn.photo
        // Its place is held before the picture is decoded, so the text under it doesn't jump.
        drawn.img.style.aspectRatio = `${width} / ${height}`
        dom.style.width = size(current.attrs.width)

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
            if (!latest || latest.type !== current.type) return false
            tr.setNodeAttribute(at, 'width', wide)
            return true
          })
        }

        const finish = (save: boolean) => {
          if (!drag) return
          const { id, moved, next, w } = drag
          drag = null
          delete dom.dataset.resizing
          removeEventListener('keydown', cancel)
          if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id)
          if (save && moved && next !== Math.round(w) && next !== current.attrs.width) commit(next)
          else dom.style.width = size(current.attrs.width)
        }
        const cancel = (e: KeyboardEvent) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          finish(false)
        }
        stop = () => finish(false)

        handle.addEventListener('mousedown', (e) => {
          e.preventDefault()
          e.stopPropagation()
        })
        handle.addEventListener('click', (e) => e.stopPropagation())
        handle.addEventListener('dblclick', (e) => {
          if (!editor.isEditable) return
          e.preventDefault()
          e.stopPropagation()
          if (current.attrs.width != null) commit(null)
        })
        handle.addEventListener('pointerdown', (e) => {
          if (!editor.isEditable || e.button > 0) return
          e.preventDefault()
          e.stopPropagation()
          handle.setPointerCapture(e.pointerId)
          const { width: w, height: h } = dom.getBoundingClientRect()
          const parent = dom.parentElement!
          const style = getComputedStyle(parent)
          const room = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          const max = Math.max(w, room)
          const min = Math.min(max, width, Math.max(MIN_WIDTH, Math.ceil((MIN_HEIGHT * width) / height)))
          drag = { id: e.pointerId, x: e.clientX, y: e.clientY, w, h, min, max, moved: false, next: Math.round(w) }
          dom.dataset.resizing = ''
          addEventListener('keydown', cancel)
        })
        handle.addEventListener('pointermove', (e) => {
          if (!drag || e.pointerId !== drag.id) return
          const dx = e.clientX - drag.x
          const dy = e.clientY - drag.y
          if (!drag.moved && Math.hypot(dx, dy) < 3) return
          drag.moved = true
          const raw = Math.abs(dx) * drag.h >= Math.abs(dy) * drag.w ? drag.w + dx : (drag.h + dy) * (drag.w / drag.h)
          drag.next = Math.round(Math.min(drag.max, Math.max(drag.min, raw)))
          dom.style.width = `${drag.next}px`
        })
        handle.addEventListener('pointerup', (e) => {
          if (drag?.id === e.pointerId) finish(true)
        })
        handle.addEventListener('pointercancel', (e) => {
          if (drag?.id === e.pointerId) finish(false)
        })
        handle.addEventListener('lostpointercapture', (e) => {
          if (drag?.id === e.pointerId) finish(true)
        })

        dom.append(drawn.img, handle)
      }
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
          if (drawn && !drag) dom.style.width = size(next.attrs.width)
          return true
        },
        destroy: () => stop?.(),
        ignoreMutation: () => true,
      }
    },
})
