import { type Editor, useEditorState } from '@tiptap/react'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { sameAddress } from '../lib/links'
import { IconButton } from './Button'
import { CloseIcon } from './icons'
import { linkCards, previewsOf, readAsked } from './links'
import { type Photo, photoUrl } from './photos'

// A site's icon, which would blur when stretched over the card.
const small = ({ width, height }: Photo) => Math.max(width, height) < 200

// A line's cards sit in the note's scroller, on the room the line makes for them.
export function LinkCards({ editor, locked }: { editor: Editor | null; locked: boolean }) {
  const cards = useEditorState({
    editor,
    selector: ({ editor }) => (editor && !editor.isDestroyed ? linkCards(editor.view) : []),
  })
  // A box of our own in the note's scroller, since TipTap moves all the scroller holds when the text leaves the page.
  const [box] = useState(() => document.createElement('div'))
  useEffect(() => {
    const body = editor && !editor.isDestroyed ? editor.view.dom.closest('[data-body]') : null
    if (body && box.parentElement !== body) body.append(box)
  })
  useEffect(() => () => box.remove(), [box])
  useEffect(() => (editor && !locked ? readAsked(ySyncPluginKey.getState(editor.state)!.doc) : undefined), [editor, locked])
  if (!editor || !cards) return null
  return createPortal(
    cards.map(({ anchor, faded, links }) => (
      <div key={anchor} className="link-cards" style={{ positionAnchor: anchor, '--cards': links.length } as React.CSSProperties}>
        {links.map(({ href, text, preview }) => {
          const { title, about, site, image } = preview
          // A line that already reads as the title shows what the page is about instead.
          const second = text === title || sameAddress(text, title) ? about : null
          const first = text === title && !about ? site : title
          return (
            <div
              key={href}
              data-box
              data-link-card
              className={`link-card border-2 border-border bg-surface ${faded ? 'opacity-50' : ''}`}
            >
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                // The cursor and the keyboard stay where they are.
                onMouseDown={(e) => e.preventDefault()}
                className="flex min-w-0 flex-1 text-ink"
              >
                {image && <img src={photoUrl(image)} alt="" className={`aspect-square h-full shrink-0 ${small(image) ? 'object-scale-down p-3' : 'object-cover'}`} />}
                <span className="flex min-w-0 flex-1 flex-col justify-center px-2 leading-snug">
                  <span className={`line-clamp-2 break-words ${second ? '' : 'font-bold'}`}>{second ?? first}</span>
                  {first !== site && <span className="truncate text-sm text-ink-muted">{site}</span>}
                </span>
              </a>
              {!locked && (
                <IconButton
                  label="Remove preview"
                  className="self-center text-ink-muted"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => previewsOf(ySyncPluginKey.getState(editor.state)!.doc).delete(href)}
                >
                  <CloseIcon />
                </IconButton>
              )}
            </div>
          )
        })}
      </div>
    )),
    box,
  )
}
