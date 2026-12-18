import Collaboration from '@tiptap/extension-collaboration'
import { EditorContent, useEditor } from '@tiptap/react'
import { relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as Y from 'yjs'
import { api } from '../lib/api'
import { useStore } from '../sync/hooks'
import { titleOf } from '../sync/tree'
import { Button } from './Button'
import { contentExtensions } from './content'
import { PhotoViewer } from './PhotoViewer'
import { NoteBitmap, TitleStripes } from './pixels'
import { ScrollRow } from './ScrollRow'

function label(at: string | null) {
  if (!at) return 'Earlier'
  const date = new Date(at)
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (date.toDateString() === new Date().toDateString()) return time
  return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${time}`
}

// The note at each minute the server's log still tells apart, built here so moving between versions is instant.
// Restore is an ordinary edit, so it syncs to everyone on the note and becomes a version itself.
export function History({
  id,
  doc,
  onClose,
  children,
}: {
  id: string
  doc: Y.Doc
  onClose: () => void
  children: React.ReactNode
}) {
  const online = useStore().online !== false
  const [rows, setRows] = useState<{ seq: number; at: string | null; update: Uint8Array }[]>()
  const [failed, setFailed] = useState(false)
  const [seq, setSeq] = useState<number>()

  useEffect(() => {
    if (!online) return
    let live = true
    api.history(id).then(
      ({ rows }) => {
        if (live)
          setRows(rows.map(([seq, at, update]) => ({ seq, at, update: Uint8Array.from(atob(update), (c) => c.charCodeAt(0)) })))
      },
      () => setFailed(true),
    )
    return () => {
      live = false
    }
  }, [id, online])

  // The last row of each minute whose title or content differs from the one before, newest first. Known and accepted:
  // it serializes the whole note once per minute of history, which is fine at a few thousand rows.
  const versions = useMemo(() => {
    if (!rows) return []
    const last = new Map<string, number>()
    rows.forEach((row, i) => last.set(row.at?.slice(0, 16) ?? '', i))
    const seen = new Y.Doc()
    const kept: { seq: number; at: string | null }[] = []
    let previous: string | undefined
    rows.forEach((row, i) => {
      Y.applyUpdate(seen, row.update)
      if (last.get(row.at?.slice(0, 16) ?? '') !== i) return
      const state = JSON.stringify([seen.getMap('meta').get('title') ?? '', seen.getXmlFragment('content').toString().replace(/ (?:id|assignedBy)="[^"]*"/g, '')])
      if (state === previous) return
      previous = state
      kept.push(row)
    })
    seen.destroy()
    return kept.reverse()
  }, [rows])
  const chosen = seq ?? versions[0]?.seq

  const version = useMemo(() => {
    const version = new Y.Doc()
    const upto = (rows ?? []).filter((row) => row.seq <= chosen!).map((row) => row.update)
    if (upto.length > 0) Y.applyUpdate(version, Y.mergeUpdates(upto))
    return version
  }, [rows, chosen])

  const editor = useEditor(
    {
      extensions: [...contentExtensions, Collaboration.configure({ document: version, field: 'content' })],
      editable: false,
      editorProps: { attributes: { class: 'editor-body' } },
    },
    [version],
  )

  // A version opens at this device's cursor, or at the end when the cursor was written after it. While History is open,
  // a version you go back to opens where you left it.
  const scroller = useRef<HTMLDivElement>(null)
  const scrolls = useRef(new Map<number, number>())
  useEffect(() => {
    // For one render after a version is chosen, the editor is still the last version's, already destroyed.
    if (!editor || editor.isDestroyed || chosen == null) return
    const scroll = scroller.current!
    const back = scrolls.current.get(chosen)
    if (back != null) {
      scroll.scrollTop = back
      return
    }
    const { binding } = ySyncPluginKey.getState(editor.state)!
    const saved = localStorage.getItem(`cursor:${id}`)
    const pos = saved
      ? relativePositionToAbsolutePosition(binding.doc, binding.type, Y.createRelativePositionFromJSON(JSON.parse(saved)), binding.mapping)
      : null
    if (pos == null) {
      scroll.scrollTop = scroll.scrollHeight
      return
    }
    const { node } = editor.view.domAtPos(pos)
    ;(node instanceof Element ? node : node.parentElement)?.scrollIntoView({ block: 'center' })
  }, [editor, chosen, id])

  const restore = () => {
    doc.transact(() => {
      doc.getMap('meta').set('title', version.getMap('meta').get('title') ?? '')
      const content = doc.getXmlFragment('content')
      content.delete(0, content.length)
      content.insert(
        0,
        version
          .getXmlFragment('content')
          .toArray()
          .map((child) => child.clone() as Y.XmlElement | Y.XmlText),
      )
      // The server already alerted whoever was assigned, and `assignedBy` is what alerts them.
      for (const line of content.querySelectorAll('taskItem') as Y.XmlElement[]) line.removeAttribute('assignedBy')
    })
    onClose()
  }

  return (
    <>
      <header className="note-header flex shrink-0 items-center gap-2 border-b-2 border-border bg-accent px-3 py-2 text-on-accent">
        {children}
        <TitleStripes icon={<NoteBitmap id={id} />}>
          <span data-title className="min-w-0 flex-1 truncate text-lg font-bold">
            {rows ? (version.getMap('meta').get('title') as string | undefined) || 'Untitled' : titleOf(id)}
          </span>
        </TitleStripes>
        <div data-actions className="contents">
          <Button data-default disabled={chosen == null} onClick={restore}>
            Restore
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </div>
      </header>
      {rows ? (
        <>
          <ScrollRow name="versions" data-tabs role="group" aria-label="Versions" className="shrink-0 border-b-2 border-border bg-surface">
            {versions.map((v) => (
              <Button
                key={v.seq}
                aria-pressed={v.seq === chosen}
                onClick={() => {
                  scrolls.current.set(chosen!, scroller.current!.scrollTop)
                  setSeq(v.seq)
                }}
              >
                {label(v.at)}
              </Button>
            ))}
          </ScrollRow>
          {/* Sunken and muted, as a note in the trash: readable, clearly not for writing. */}
          <EditorContent ref={scroller} editor={editor} data-body data-readonly className="flex-1 overflow-y-auto bg-sunken text-ink-muted" />
          <PhotoViewer id={id} editor={editor} />
        </>
      ) : (
        (failed || !online) && <p className="m-auto text-ink-muted">History needs a connection.</p>
      )}
    </>
  )
}
