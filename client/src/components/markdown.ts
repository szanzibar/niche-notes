import { Node } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import { getSchema, type JSONContent } from '@tiptap/react'
import { yDocToProsemirrorJSON } from '@tiptap/y-tiptap'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { readDoc } from '../sync/store'
import { children, people, titleOf } from '../sync/tree'
import { contentExtensions, markdown } from './content'
import { isPhoto, photoData, photosOf } from './photos'
import { results } from './tables'

const schema = getSchema(contentExtensions)

// A note ends in an empty line the editor keeps for the cursor. Tasks assigned to someone no longer on the note
// export as unassigned, matching how the app shows them. A photo goes into the Markdown whole, so a note stays one file,
// and a cell that calculates exports its result.
const markdownOf = async (id: string) => {
  const doc = await readDoc(id)
  const on = new Set(people(id).map((u) => u.id))
  const clean = (node: JSONContent): JSONContent => {
    const attrs = { ...node.attrs }
    if (!on.has(attrs.assignee)) attrs.assignee = null
    const photo = photosOf(doc).get(attrs.photo)
    attrs.photo = isPhoto(photo) ? photoData(photo) : undefined
    return { ...node, attrs, content: node.content?.map(clean) }
  }
  const filled = new Transform(Node.fromJSON(schema, yDocToProsemirrorJSON(doc, 'content')))
  for (const { line, text } of results(filled.doc).reverse()) filled.insert(line + 1, schema.text(text))
  return markdown.serialize(clean(filled.doc.toJSON())).trimEnd()
}

// Windows refuses these characters in a file name, and dots or spaces at its end. A cut title stays under every
// system's length limit.
export const fileName = (id: string) =>
  titleOf(id).replace(/[\\/:*?"<>|\p{Cc}]/gu, '-').slice(0, 100).replace(/[. ]+$/, '') || 'Untitled'

export function download(name: string, data: string | Uint8Array<ArrayBuffer>, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

export async function exportNote(id: string) {
  download(`${fileName(id)}.md`, await markdownOf(id), 'text/markdown')
}

// A note is its .md file, and the notes under it sit in a folder of the same name. A Mac or Windows ignores case,
// so siblings stay apart without it.
export async function exportAll() {
  const folder = async (parent: string | null) => {
    const files: Zippable = {}
    const taken = new Set<string>()
    for (const id of children(parent)) {
      let name = fileName(id)
      for (let n = 2; taken.has(name.toLowerCase()) || taken.has(`${name}.md`.toLowerCase()); n++) {
        name = `${fileName(id)} (${n})`
      }
      taken.add(name.toLowerCase()).add(`${name}.md`.toLowerCase())
      files[`${name}.md`] = strToU8(await markdownOf(id))
      if (children(id).length > 0) files[name] = await folder(id)
    }
    return files
  }
  download('Niche Notes.zip', zipSync(await folder(null)), 'application/zip')
}
