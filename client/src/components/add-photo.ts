import { Plugin } from '@tiptap/pm/state'
import { type Editor, Extension } from '@tiptap/react'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import { openDocs } from '../sync/store'
import { listPosition } from './lists'
import { type Photo, photosIn, photosOf } from './photos'

// The note holds its photos, and every device the note, so a photo stays near 300 KB. Drawing it anew also drops where
// it was taken.
const LONGEST_SIDE = 1600

async function shrink(file: Blob): Promise<Photo> {
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  const width = (canvas.width = Math.round(picture.width * scale))
  const height = (canvas.height = Math.round(picture.height * scale))
  const paper = canvas.getContext('2d')!
  paper.imageSmoothingQuality = 'high'
  // A JPEG shows see-through parts black.
  paper.fillStyle = '#fff'
  paper.fillRect(0, 0, width, height)
  paper.drawImage(picture, 0, 0, width, height)
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
  return { jpeg: new Uint8Array(await jpeg!.arrayBuffer()), width, height }
}

// On a task the photo is the task's, in place of the one it had. Anywhere else it goes below the block the cursor is in,
// or above an empty line, which leaves the cursor under the photo.
export async function addPhoto(editor: Editor, file: Blob) {
  const photo = await shrink(file).catch(() => null)
  if (editor.isDestroyed) return
  if (!photo) return void editor.view.dom.dispatchEvent(new Event('photo-refused'))
  const id = crypto.randomUUID()
  // Before the text names it, so no device sees the one without the other.
  photosIn(editor.state).set(id, photo)
  // A step of its own, so Undo takes back the photo and not the typing before it.
  yUndoPluginKey.getState(editor.state)?.undoManager.stopCapturing()
  const { item, depth } = listPosition(editor)
  editor.commands.command(({ tr }) => {
    const { $from, to } = tr.selection
    if (item === 'taskItem') tr.setNodeAttribute($from.before(depth), 'photo', id)
    else {
      const emptyLine = $from.depth === 1 && $from.parent.content.size === 0
      tr.insert($from.depth === 0 ? to : emptyLine ? $from.before(1) : $from.after(1), editor.schema.nodes.photo.create({ photo: id }))
    }
    return true
  })
}

const picture = (data: DataTransfer | null) => [...(data?.files ?? [])].find((file) => file.type.startsWith('image/'))

export const PhotoPaste = Extension.create({
  name: 'photoPaste',
  addProseMirrorPlugins() {
    const { editor } = this
    return [
      new Plugin({
        props: {
          handlePaste(_view, e) {
            const file = picture(e.clipboardData)
            if (!file) return false
            // Text copied from an office app brings a picture of itself along.
            const html = new DOMParser().parseFromString(e.clipboardData!.getData('text/html'), 'text/html')
            if (html.body.textContent.trim()) return false
            void addPhoto(editor, file)
            return true
          },
          handleDrop(view, e) {
            const file = picture(e.dataTransfer)
            if (!file || view.dragging) return false
            const at = view.posAtCoords({ left: e.clientX, top: e.clientY })
            if (at) editor.commands.setTextSelection(at.pos)
            void addPhoto(editor, file)
            return true
          },
          // A photo copied in another note comes along into this one. Known and accepted: it stays behind when this app
          // hasn't opened that note since it started.
          transformPastedHTML(html, view) {
            if (!html.includes('data-photo')) return html
            const { body } = new DOMParser().parseFromString(html, 'text/html')
            const here = photosIn(view.state)
            for (const el of body.querySelectorAll<HTMLElement>('[data-photo]')) {
              const id = el.dataset.photo!
              if (here.has(id)) continue
              const photo = [...openDocs()].map((doc) => photosOf(doc).get(id)).find(Boolean)
              if (photo) here.set(id, photo)
              else if (el.matches('li')) el.removeAttribute('data-photo')
              else el.remove()
            }
            return body.innerHTML
          },
        },
      }),
    ]
  },
})
