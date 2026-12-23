import { Plugin } from '@tiptap/pm/state'
import { type Editor, Extension } from '@tiptap/react'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import { openDocs } from '../sync/store'
import { listPosition } from './lists'
import { isPhoto, type Photo, photosIn, photosOf } from './photos'

// The note holds its photos, and every device the note, so a photo stays near 300 KB. Drawing it anew also drops where
// it was taken.
const LONGEST_SIDE = 1600

export async function shrink(file: Blob, longest = LONGEST_SIDE): Promise<Photo> {
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, longest / Math.max(picture.width, picture.height))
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

// On a task the photo is the task's, in place of the one it had. Anywhere else it goes below the block the cursor is in
// and any photos already there, and the cursor stays, so every photo added has a line above it to write in.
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
  const { $from, to } = editor.state.selection
  const task = item === 'taskItem' ? $from.before(depth) : null
  editor.commands.command(({ tr }) => {
    if (task != null) tr.setNodeAttribute(task, 'photo', id).setNodeAttribute(task, 'photoWidth', null)
    else {
      let at = $from.depth === 0 ? to : $from.after(1)
      for (let next = tr.doc.nodeAt(at); next?.type.name === 'photo'; next = tr.doc.nodeAt(at)) at += next.nodeSize
      tr.insert(at, editor.schema.nodes.photo.create({ photo: id }))
    }
    // A camera or a file dialog often comes back with the line scrolled away.
    tr.scrollIntoView()
    return true
  })
  // A task's photo hangs below its line, so it is brought into view too.
  if (task != null) (editor.view.nodeDOM(task) as HTMLElement).querySelector('.photo')?.scrollIntoView({ block: 'nearest' })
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
              const photo = [...openDocs()].map((doc) => photosOf(doc).get(id)).find(isPhoto)
              if (photo) here.set(id, photo)
              else if (el.matches('li')) {
                el.removeAttribute('data-photo')
                el.removeAttribute('data-photo-width')
              }
              else el.remove()
            }
            return body.innerHTML
          },
        },
      }),
    ]
  },
})
