import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Extension } from '@tiptap/react'

const gap = new PluginKey<DecorationSet>('plantGap')
const LISTS = ['taskList', 'bulletList', 'orderedList']

// Keeps one invisible float before the line beside the plant, the size of the plant's footprint, so the lines there
// wrap around it. Short lines never move. The float moves once scrolling stops, and when the note or its width
// changes, since moving it while the note scrolls would make the text jump under a thumb.
export const PlantWrap = Extension.create({
  name: 'plantWrap',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: gap,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, set) => {
            const next = tr.getMeta(gap) as { pos: number; width: number; height: number } | null | undefined
            if (next === undefined) return set.map(tr.mapping, tr.doc)
            if (!next) return DecorationSet.empty
            const el = Object.assign(document.createElement('div'), { className: 'plant-gap' })
            el.contentEditable = 'false'
            el.setAttribute('aria-hidden', 'true')
            el.style.width = `${next.width}px`
            el.style.height = `${next.height}px`
            return DecorationSet.create(tr.doc, [Decoration.widget(next.pos, el, { side: -1, key: `gap${next.pos}:${next.width}:${next.height}` })])
          },
        },
        props: { decorations: (state) => gap.getState(state) },
        view: (view) => {
          let timer = 0
          let scroller: HTMLElement | null = null
          // The scroll that holds the cursor's line in place moves nothing beside the plant.
          let held = false
          const later = () => {
            clearTimeout(timer)
            timer = window.setTimeout(place, 160)
          }
          const scrolled = () => (held ? (held = false) : later())
          const resize = new ResizeObserver(later)
          // The plant arrives or leaves beside the note, or grows.
          const arrivals = new MutationObserver(later)
          // TipTap puts the editor in its page after making the view, so the note's scroller is found on the first move.
          const bind = () => {
            if (!view.dom.parentElement || view.dom.parentElement === scroller) return
            scroller?.removeEventListener('scroll', scrolled)
            resize.disconnect()
            arrivals.disconnect()
            scroller = view.dom.parentElement
            scroller.addEventListener('scroll', scrolled)
            resize.observe(scroller)
            arrivals.observe(scroller.parentElement!, { childList: true })
          }
          const place = () => {
            bind()
            const plant = scroller?.parentElement?.querySelector<HTMLElement>('[data-plant]')
            const float = view.dom.querySelector<HTMLElement>('.plant-gap')
            if (float) float.style.display = 'none'
            let next: { pos: number; width: number; height: number } | null = null
            if (plant && plant.offsetParent) {
              const area = plant.getBoundingClientRect()
              // The text keeps a gap from the drawing itself, which is smaller than its box until it has grown.
              const svg = plant.querySelector<SVGSVGElement>('.plant-pot > svg')!
              const scale = svg.getScreenCTM()!
              const drawing = svg.getBBox()
              const drawn = { left: scale.a * drawing.x + scale.e, top: scale.d * drawing.y + scale.f }
              // It grows a step at a time after a tick, so the text moves once it has settled.
              arrivals.observe(plant, { attributeFilter: ['style'] })
              const margin = parseFloat(getComputedStyle(plant).getPropertyValue('--plant-gap'))
              const body = view.dom.getBoundingClientRect()
              const right = body.right - parseFloat(getComputedStyle(view.dom).paddingRight)
              // The first top-level block, or for a list its first item, that reaches down to the plant.
              const beside = (parent: Node, offset: number): { pos: number; top: number } | null => {
                let found: { pos: number; top: number } | null = null
                parent.forEach((node, at) => {
                  const dom = view.nodeDOM(offset + at)
                  if (found || !(dom instanceof HTMLElement) || dom.getBoundingClientRect().bottom <= drawn.top) return
                  found =
                    LISTS.includes(node.type.name) && node.childCount
                      ? (beside(node, offset + at + 1) ?? { pos: offset + at, top: dom.getBoundingClientRect().top })
                      : { pos: offset + at, top: dom.getBoundingClientRect().top }
                })
                return found
              }
              const block = beside(view.state.doc, 0)
              if (block) next = { pos: block.pos, width: Math.max(0, right - drawn.left + margin), height: Math.max(0, area.bottom - block.top) }
            }
            if (float) float.style.display = ''
            const now = gap.getState(view.state)!
            const same = next
              ? now.find().some((d) => (d.spec as { key: string }).key === `gap${next.pos}:${next.width}:${next.height}`)
              : now === DecorationSet.empty
            if (same) return
            // The line being typed stays where it was on screen while the lines around it rewrap.
            const caret = view.hasFocus() && scroller ? view.coordsAtPos(view.state.selection.head).top : null
            const seen = scroller?.getBoundingClientRect()
            view.dispatch(view.state.tr.setMeta(gap, next))
            if (caret == null || caret < seen!.top || caret > seen!.bottom) return
            const moved = view.coordsAtPos(view.state.selection.head).top - caret
            if (!moved) return
            held = true
            scroller!.scrollTop += moved
          }
          later()
          return {
            update: (next, prev) => {
              if (!next.state.doc.eq(prev.doc)) later()
            },
            destroy: () => {
              clearTimeout(timer)
              scroller?.removeEventListener('scroll', scrolled)
              resize.disconnect()
              arrivals.disconnect()
            },
          }
        },
      }),
    ]
  },
})
