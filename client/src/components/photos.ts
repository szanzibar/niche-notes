import type { EditorState } from '@tiptap/pm/state'
import { type Editor, Node } from '@tiptap/react'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { toBase64 } from '../sync/store'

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

// A photo between blocks, only at the top level. In a task list a photo is an attribute of its task instead.
export const PhotoBlock = Node.create({
  name: 'photo',
  atom: true,
  addAttributes: () => ({ photo: photoAttribute }),
  parseHTML: () => [{ tag: 'div[data-photo]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes],
  // Export puts the photo itself where the id was.
  renderMarkdown: ({ attrs }) => (attrs?.photo ? `![](${attrs.photo})` : ''),
  addNodeView:
    () =>
    ({ node, editor, getPos, decorations }) => {
      const dom = document.createElement('div')
      dom.className = 'photo-block'
      dom.hidden = decorations.some((d) => d.spec.folded)
      const drawn = !dom.hidden && drawPhoto(editor, node.attrs.photo, getPos)
      if (drawn) {
        const { width, height } = drawn.photo
        // Its place is held before the picture is decoded, so the text under it doesn't jump.
        drawn.img.style.aspectRatio = `${width} / ${height}`
        drawn.img.style.width = `min(${width}px, ${(24 * width) / height}rem)`
        dom.append(drawn.img)
      }
      return {
        dom,
        update: (next, nextDecorations) => next.sameMarkup(node) && nextDecorations.some((d) => d.spec.folded) === dom.hidden,
        ignoreMutation: () => true,
      }
    },
})
