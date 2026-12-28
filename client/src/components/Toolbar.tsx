import type { Editor } from '@tiptap/react'
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { useEffect, useReducer, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { enableAlerts } from '../lib/alerts'
import { ALT, MOD, SHIFT } from '../lib/keys'
import { notePath, sameAddress, withScheme } from '../lib/links'
import type { User } from '../lib/types'
import { settings } from '../sync/tree'
import { addPhoto } from './add-photo'
import { MenuItem } from './Button'
import { DAYS, type Day, describeRule, formatRule, inDays, onRule, parseDay, parseRule, type Rule, ruleOn, WEEK } from './dates'
import {
  AddColumnIcon,
  AddRowIcon,
  AverageIcon,
  BoldIcon,
  BulletListIcon,
  CalendarIcon,
  CameraIcon,
  CheckIcon,
  CloseIcon,
  CodeBlockIcon,
  CopyIcon,
  ChecklistIcon,
  CodeIcon,
  DeleteColumnIcon,
  DeleteRowIcon,
  DeleteTableIcon,
  DividerIcon,
  EditIcon,
  HeadingIcon,
  HighlightIcon,
  IndentIcon,
  ItalicIcon,
  LinkIcon,
  NumberedListIcon,
  OpenLinkIcon,
  OutdentIcon,
  PersonIcon,
  PhotoIcon,
  PlusIcon,
  QuoteIcon,
  RedoIcon,
  StrikeIcon,
  SumIcon,
  TableIcon,
  TrashIcon,
  UndoIcon,
  UnlinkIcon,
  ViewIcon,
} from './icons'
import { addPreview, hasCard, linkAt, linkShown, previewable, previewsOf } from './links'
import { assign, indentListItem, listPosition, outdentListItem, pickSuggestion, suggestions, toggleList, typedPerson } from './lists'
import { Popover } from './Popover'
import { ScrollRow } from './ScrollRow'
import { chosenCalculation, previewCalculation, setCalculation } from './tables'

const HINTS: [string[], string][] = [
  [[`${MOD}Z`, `${MOD}${SHIFT}Z`], 'Undo, Redo'],
  [[`${MOD}B`, `${MOD}I`], 'Bold, Italic'],
  [[`${MOD}F`], 'Find in note'],
  [[`${MOD}Enter`], 'Tick the task'],
  [[`${ALT}${SHIFT}↑`, `${ALT}${SHIFT}↓`], 'Move a line'],
  [[`${MOD}${SHIFT}[`, `${MOD}${SHIFT}]`], 'Collapse, Expand'],
  [['Tab', `${SHIFT}Tab`], 'Indent, Outdent'],
]
const ICON = 'h-5 w-5'
// How long a timed line lasts in the calendar. Half an hour unless set.
const DURATIONS = [
  ['15m', '15 minutes', 15],
  ['30m', '30 minutes', 30],
  ['1h', '1 hour', 60],
  ['2h', '2 hours', 120],
  ['3h', '3 hours', 180],
] as const
const FIELD = 'h-9 min-w-0 border-2 border-border bg-bg px-2 outline-none focus:border-accent-ink'
// A date or time input can't show words, so an empty one hides under its name until it is focused.
const UNSET = 'peer min-w-0 flex-1 bg-transparent outline-none focus:opacity-100'
// A cross keeps focus where it was, so the field it empties lets go to show its name again.
const leaveField = () => document.activeElement instanceof HTMLInputElement && document.activeElement.blur()
// Each change to these sends the menu a transaction, and the bar redraws on every transaction, so they are made once.
// The box sits under the link, or over it when the keyboard leaves no room below, or its line's card would be covered.
const LINK_BOX = { placement: 'bottom-start', offset: 6, shift: { padding: 8 } } as const
// With no room above, as on a note's first line, it goes below the line, whose box ends under the card.
const LINK_BOX_ABOVE: BubbleMenuProps['options'] = {
  ...LINK_BOX,
  placement: 'top-start',
  offset: ({ placement, elements }) => {
    const at = getSelection()?.anchorNode
    const line = (at instanceof Element ? at : at?.parentElement)?.closest('p')
    if (placement !== 'bottom-start' || !line) return 6
    return line.getBoundingClientRect().bottom - elements.reference.getBoundingClientRect().bottom + 6
  },
}
const inLink: BubbleMenuProps['shouldShow'] = ({ editor, view }) => view.hasFocus() && editor.isActive('link')
const typingPerson: BubbleMenuProps['shouldShow'] = ({ view, state }) => view.hasFocus() && Boolean(typedPerson.getState(state)?.at)
const suggesting: BubbleMenuProps['shouldShow'] = ({ view, state }) =>
  view.hasFocus() && Boolean(suggestions.getState(state)?.matches.length)

// `people` are who a task on the note can be assigned to.
export function Toolbar({ editor, people }: { editor: Editor | null; people: User[] }) {
  const [, force] = useReducer((x: number) => x + 1, 0)
  // One box opens above the bar at a time: text styles, the address of a link, a checkbox line's date or its person,
  // where a photo comes from, or what a table's cell calculates.
  const [row, setRow] = useState<'styles' | 'link' | 'due' | 'person' | 'photo' | 'photo-refused' | 'calculate' | null>(null)
  // The link form's fields, and the text it opened with.
  const [form, setForm] = useState({ href: '', text: '', was: '' })
  const linkTool = useRef<HTMLButtonElement>(null)
  const [copied, setCopied] = useState(false)
  // The address whose preview was asked for here, and whether nothing came back.
  const [asked, setAsked] = useState<{ href: string; none: boolean } | null>(null)
  // Daily is Weekly on all seven days, so the date box remembers which was tapped until it closes.
  const [weekly, setWeekly] = useState(false)
  useEffect(() => setWeekly(false), [row])
  const navigate = useNavigate()
  const dueTool = useRef<HTMLButtonElement>(null)
  const personTool = useRef<HTMLButtonElement>(null)
  const photoFile = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!editor) return
    // A tap on a line's date or person opens its box too, and brings its button back into view on a scrolled bar.
    const due = () => {
      dueTool.current?.scrollIntoView({ inline: 'center', block: 'nearest' })
      setRow('due')
    }
    const person = () => {
      personTool.current?.scrollIntoView({ inline: 'center', block: 'nearest' })
      setRow('person')
    }
    const refused = () => setRow('photo-refused')
    const dom = editor.view.dom
    editor.on('transaction', force)
    dom.addEventListener('due-date', due)
    dom.addEventListener('assign', person)
    dom.addEventListener('photo-refused', refused)
    return () => {
      editor.off('transaction', force)
      dom.removeEventListener('due-date', due)
      dom.removeEventListener('assign', person)
      dom.removeEventListener('photo-refused', refused)
    }
  }, [editor])
  // Moving into a table brings its tools into view on a narrow bar.
  const inTable = editor?.isActive('table') ?? false
  const tableTools = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (inTable) tableTools.current?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
  }, [inTable])
  const marked = editor?.getAttributes('link').href as string | undefined
  // The address it is about to get, so a tap before the cursor leaves the link already opens that one.
  const link = editor && marked ? (linkShown(editor.state) ?? marked) : marked
  const carded = Boolean(editor && marked && hasCard(editor.state))
  useEffect(() => setAsked(null), [link])
  const none = asked?.href === link && asked?.none
  const offerPreview =
    editor != null &&
    link != null &&
    editor.isEditable &&
    previewable(link) &&
    // Only a paragraph outside tables shows a card.
    editor.state.selection.$from.parent.type.name === 'paragraph' &&
    !editor.isActive('table') &&
    !previewsOf(ySyncPluginKey.getState(editor.state)!.doc).get(link)
  // The box places itself before its address is drawn in it, so it measures again once it is.
  useEffect(() => {
    if (!link) return
    // BubbleMenu drops the first change to its `options` prop, so they go to its plugin from here.
    const options = carded ? LINK_BOX_ABOVE : LINK_BOX
    editor!.view.dispatch(editor!.state.tr.setMeta('linkBox', { type: 'updateOptions', options: { options } }))
    editor!.view.dispatch(editor!.state.tr.setMeta('linkBox', 'updatePosition'))
  }, [editor, link, carded, offerPreview, none])
  if (!editor) return null
  // The link the cursor or selection is in, which the form edits.
  const { selection } = editor.state
  const linked = editor.isActive('link') ? linkAt(selection.$from, selection.to) : null

  const { item, list, depth } = listPosition(editor)
  const chain = () => editor.chain().focus()
  // The link box's input and the date box's fields hold focus, and TipTap only takes it back on the next frame, so
  // the editor takes it before the box goes.
  const close = () => {
    editor.view.focus()
    setRow(null)
  }
  const style = (apply: () => void) => {
    close()
    apply()
  }
  const openLink = (open: boolean) => {
    if (!open) return close()
    const text = linked?.text ?? ''
    setForm({ href: link ?? '', text, was: text })
    setRow('link')
  }
  // Dates belong to checkbox lines. Each change applies at once and the box stays open, so a time or a repeat
  // can follow a date. Only Remove closes it.
  const linePos = item === 'taskItem' ? editor.state.selection.$from.before(depth) : null
  const line = linePos == null ? null : editor.state.doc.nodeAt(linePos)
  const due = line?.attrs.due as string | null | undefined
  const [day = '', time = ''] = due?.split('T') ?? []
  const rule = parseRule(line?.attrs.repeat)
  const until = rule?.until ?? null
  const setLine = (attrs: Record<string, unknown>) =>
    editor
      .chain()
      .command(({ tr }) => {
        tr.setNodeMarkup(linePos!, undefined, { ...line!.attrs, ...attrs })
        return true
      })
      .run()
  const setDue = (next: string | null, repeat = next && ruleOn(line?.attrs.repeat, next)) => {
    // A line that gets a time lasts as long as the last length this person picked.
    const picked = !time && next?.includes('T') ? settings().get('duration') : null
    setLine({ due: next, repeat: next ? repeat : null, duration: next ? (line!.attrs.duration ?? picked ?? null) : null })
    if (next) void enableAlerts()
  }
  const pick = (next: string) => setDue(time ? `${next}T${time}` : next)
  // A new rule moves the date to the rule's first day.
  const setRule = (next: Rule | null) => {
    if (!next) return due && setDue(due, null)
    const repeat = formatRule(next)
    const first = onRule(due ?? inDays(0), repeat)
    setDue(first, ruleOn(repeat, first))
  }
  const start = parseDay(day || inDays(0))
  const weekday = DAYS[start.getDay()]
  const everyDay = rule?.freq === 'WEEKLY' && rule.interval === 1 && rule.days.length === 7
  const daily = everyDay && !weekly
  const assignee = people.find((u) => u.id === line?.attrs.assignee)?.id ?? null
  const calculation = chosenCalculation(selection.$from)
  const typed = typedPerson.getState(editor.state)?.at
  const suggested = suggestions.getState(editor.state)

  const pickPhoto = (camera: boolean) => {
    setRow(null)
    photoFile.current!.toggleAttribute('capture', camera)
    photoFile.current!.click()
  }

  const applyLink = () => {
    close()
    const typed = form.href.trim()
    if (!typed) return
    const url = withScheme(typed)
    if (!linked && !selection.empty) return chain().extendMarkRange('link').setLink({ href: url }).run()
    // A link that read as its address still does.
    const readdressed = linked != null && form.text === form.was && sameAddress(form.was, link!) && !sameAddress(url, link!)
    const name = readdressed ? typed : form.text.trim() || typed
    const mark = editor.schema.marks.link.create({ ...linked?.attrs, href: url })
    if (linked) {
      return chain()
        .command(({ tr }) => {
          // A text nobody edited keeps every mark it has.
          if (form.text === form.was && !readdressed) tr.addMark(linked.from, linked.to, mark)
          else tr.replaceWith(linked.from, linked.to, editor.schema.text(name, mark.addToSet(linked.marks)))
          tr.setMeta('preventAutolink', true)
          return true
        })
        .run()
    }
    chain()
      .insertContent({ type: 'text', text: name, marks: [{ type: 'link', attrs: { href: url } }] })
      .run()
  }

  return (
    <div data-toolbar className="shrink-0 border-t-2 border-border bg-surface">
      <BubbleMenu editor={editor} pluginKey="linkBox" shouldShow={inLink} options={LINK_BOX} className="z-10 w-max">
        <div data-box className="flex max-w-[min(28rem,calc(100vw-1rem))] items-center border-2 border-border bg-surface">
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            title="Open link"
            // The box shows only while the editor has focus.
            onMouseDown={(e) => e.preventDefault()}
            // A link to one of our notes opens it in place, over the list like any note.
            onClick={(e) => {
              const note = notePath(link!)
              if (!note) return
              e.preventDefault()
              navigate(note, { replace: true })
            }}
            className="flex h-9 min-w-0 items-center gap-2 px-2 font-bold"
          >
            <OpenLinkIcon className={`${ICON} shrink-0`} />
            <span className="truncate">{link?.replace(/^https?:\/\//, '')}</span>
          </a>
          <Tool
            label="Copy link"
            onClick={() =>
              void navigator.clipboard.writeText(link!).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              })
            }
          >
            {copied ? <CheckIcon className={ICON} /> : <CopyIcon className={ICON} />}
          </Tool>
          <Tool
            label="Edit link"
            onClick={() => {
              // A press in the box keeps it up through the blur the form brings.
              editor.view.dispatch(editor.state.tr.setMeta('linkBox', 'hide'))
              linkTool.current?.scrollIntoView({ inline: 'center', block: 'nearest' })
              openLink(true)
            }}
          >
            <EditIcon className={ICON} />
          </Tool>
          {offerPreview && (
            <Tool
              label="Show preview"
              disabled={asked?.href === link && !asked?.none}
              onClick={async () => {
                setAsked({ href: link, none: false })
                if (!(await addPreview(editor, link))) setAsked({ href: link, none: true })
              }}
            >
              <ViewIcon className={ICON} />
            </Tool>
          )}
          {none && <span className="shrink-0 px-2 text-sm font-bold">No preview.</span>}
        </div>
      </BubbleMenu>
      <BubbleMenu editor={editor} pluginKey="personBox" shouldShow={typingPerson} options={LINK_BOX} className="z-10 w-max">
        <div data-box className="flex flex-col border-2 border-border bg-surface p-1 [&>button]:justify-start">
          {typed?.matches.map((user, i) => (
            <Tool
              key={user.id}
              label={user.name.split(' ')[0]}
              active={i === typed.chosen}
              onClick={() => assign(editor.view, typed.line, user.id, typed)}
            >
              {user.name.split(' ')[0]}
            </Tool>
          ))}
        </div>
      </BubbleMenu>
      <BubbleMenu editor={editor} pluginKey="suggestionBox" shouldShow={suggesting} options={LINK_BOX} className="z-10 w-max">
        <div
          role="group"
          aria-label="Suggestions"
          data-box
          className="flex max-w-[min(24rem,calc(100vw-2rem))] flex-col border-2 border-border bg-surface p-1 [&>button]:justify-start"
        >
          {suggested?.matches.map((text, i) => (
            <Tool key={text} label={text} active={i === suggested.chosen} onClick={() => pickSuggestion(editor.view, text)}>
              <span className="truncate">{text}</span>
            </Tool>
          ))}
        </div>
      </BubbleMenu>
      <div className="relative m-2">
        <div aria-hidden="true" data-box className="key-box absolute bottom-full right-0 mb-3 flex-col gap-1 border-2 border-border bg-surface p-1 font-bold">
          {HINTS.map(([keys, action]) => (
            <div key={action} className="flex items-center gap-2">
              {keys.map((k) => (
                <kbd key={k} className="key-chip">{k}</kbd>
              ))}
              <span>{action}</span>
            </div>
          ))}
        </div>
        <ScrollRow name="tools" data-tools className="gap-2 [&>*+*]:border-l-2 [&>*+*]:border-border [&>*+*]:pl-2">
          <Group>
            <Tool
              label="Task list"
              disabled={inTable}
              active={list === 'taskList'}
              onClick={() => toggleList(editor, 'taskList')}
            >
              <ChecklistIcon className={ICON} />
            </Tool>
            <Tool
              label="Bullet list"
              disabled={inTable}
              active={list === 'bulletList'}
              onClick={() => toggleList(editor, 'bulletList')}
            >
              <BulletListIcon className={ICON} />
            </Tool>
            <Tool
              label="Numbered list"
              disabled={inTable}
              active={list === 'orderedList'}
              onClick={() => toggleList(editor, 'orderedList')}
            >
              <NumberedListIcon className={ICON} />
            </Tool>
          </Group>
          <Group>
            <Popover
              side="top"
              open={row === 'due'}
              onOpenChange={(open) => (open ? setRow('due') : close())}
              sticky
              className="w-[min(calc(100vw-1rem),24rem)]"
              trigger={
                <Tool ref={dueTool} label="Date" disabled={!line} active={row === 'due' || Boolean(due)}>
                  <CalendarIcon className={ICON} />
                </Tool>
              }
            >
              <div className="flex min-w-0 flex-1 flex-col gap-2 p-1">
                <Group className="[&>*]:flex-1">
                  {(
                    [
                      ['Today', 0],
                      ['Tomorrow', 1],
                      ['Next week', 7],
                    ] as const
                  ).map(([label, days]) => (
                    <Tool key={label} label={label} active={day === inDays(days)} onClick={() => pick(inDays(days))}>
                      {label}
                    </Tool>
                  ))}
                </Group>
                {/* An empty Day holds today in grey, so a change to one part of it saves the whole. */}
                <div className="flex gap-1">
                  <label data-field className={`${FIELD} flex flex-1 items-center gap-1 focus-within:border-accent-ink`}>
                    {day && <span className="shrink-0">{start.toLocaleDateString(undefined, { weekday: 'short' })}</span>}
                    <input
                      type="date"
                      aria-label="Day"
                      value={day || inDays(0)}
                      onChange={(e) => setDue(e.target.value ? (time ? `${e.target.value}T${time}` : e.target.value) : null)}
                      className={`min-w-0 flex-1 bg-transparent outline-none ${day ? '' : 'text-ink-muted'}`}
                    />
                  </label>
                  <label data-field className={`${FIELD} relative flex shrink-0 items-center focus-within:border-accent-ink`}>
                    <input
                      type="time"
                      aria-label="Time"
                      value={time}
                      onChange={(e) => setDue(e.target.value ? `${day || inDays(0)}T${e.target.value}` : day || null)}
                      // A real time to edit, so changing only the hour saves the whole.
                      onFocus={() => time || setDue(`${day || inDays(0)}T12:30`)}
                      className={`${UNSET} ${time ? '' : 'opacity-0'}`}
                    />
                    {!time && <AddField>Time</AddField>}
                  </label>
                  {time && (
                    <Tool
                      label="Remove time"
                      onClick={() => {
                        leaveField()
                        setDue(day)
                      }}
                    >
                      <CloseIcon className={ICON} />
                    </Tool>
                  )}
                </div>
                {time && (
                  <Group className="[&>*]:flex-1">
                    {DURATIONS.map(([text, label, minutes]) => (
                      <Tool
                        key={minutes}
                        label={label}
                        active={(line!.attrs.duration ?? 30) === minutes}
                        onClick={() => {
                          setLine({ duration: minutes })
                          settings().set('duration', minutes)
                        }}
                      >
                        {text}
                      </Tool>
                    ))}
                  </Group>
                )}
                <Group className="[&>*]:flex-1">
                  {(
                    [
                      ['Once', null],
                      ['Daily', { freq: 'WEEKLY', interval: 1, days: WEEK, weeks: [], monthDay: null, until }],
                      ['Weekly', { freq: 'WEEKLY', interval: 1, days: [weekday], weeks: [], monthDay: null, until }],
                      ['Monthly', { freq: 'MONTHLY', interval: 1, days: [], weeks: [], monthDay: start.getDate(), until }],
                      ['Yearly', { freq: 'YEARLY', interval: 1, days: [], weeks: [], monthDay: null, until }],
                    ] satisfies [string, Rule | null][]
                  ).map(([label, fresh]) => {
                    const active = label === 'Daily' ? daily : !daily && (rule?.freq ?? null) === (fresh?.freq ?? null)
                    return (
                      <Tool
                        key={label}
                        label={label}
                        active={active}
                        onClick={() => {
                          if (active) return
                          setWeekly(label === 'Weekly')
                          // Weekly from Daily starts with all seven days, for the person to untick some.
                          if (!everyDay || fresh?.freq !== 'WEEKLY') setRule(fresh)
                        }}
                      >
                        {label}
                      </Tool>
                    )
                  })}
                </Group>
                {rule?.freq === 'MONTHLY' && (
                  <Group className="[&>*]:flex-1">
                    <Tool
                      label={`On the ${start.getDate()}`}
                      active={!rule.weeks.length}
                      onClick={() => setRule({ ...rule, weeks: [], days: [], monthDay: start.getDate() })}
                    >
                      {start.getDate()}
                    </Tool>
                    {[1, 2, 3, 4, -1].map((week) => (
                      <Tool
                        key={week}
                        label={week < 0 ? 'Last' : ['1st', '2nd', '3rd', '4th'][week - 1]}
                        active={rule.weeks.includes(week)}
                        onClick={() => {
                          const weeks = rule.weeks.includes(week) ? rule.weeks.filter((w) => w !== week) : [...rule.weeks, week]
                          setRule(
                            weeks.length
                              ? { ...rule, weeks, days: rule.days.length ? rule.days : [weekday], monthDay: null }
                              : { ...rule, weeks, days: [], monthDay: start.getDate() },
                          )
                        }}
                      >
                        {week < 0 ? 'Last' : ['1st', '2nd', '3rd', '4th'][week - 1]}
                      </Tool>
                    ))}
                  </Group>
                )}
                {((rule?.freq === 'WEEKLY' && !daily) || (rule?.freq === 'MONTHLY' && rule.weeks.length > 0)) && (
                  <Group className="[&>*]:flex-1">
                    {WEEK.map((d: Day) => (
                      <Tool
                        key={d}
                        label={new Date(2026, 10, 1 + DAYS.indexOf(d)).toLocaleDateString('en', { weekday: 'long' })}
                        active={rule.days.includes(d)}
                        // A rule keeps at least one day.
                        onClick={() =>
                          (rule.days.length > 1 || !rule.days.includes(d)) &&
                          setRule({ ...rule, days: WEEK.filter((x) => (x === d) !== rule.days.includes(x)) })
                        }
                      >
                        {'SMTWTFS'[DAYS.indexOf(d)]}
                      </Tool>
                    ))}
                  </Group>
                )}
                {rule && (
                  <>
                    <div className="flex items-center gap-2">
                      {!daily && (
                        <Group>
                          <Tool
                            label="Repeat more often"
                            disabled={rule.interval === 1}
                            onClick={() => setRule({ ...rule, interval: rule.interval - 1 })}
                          >
                            <span className="text-xl leading-none">−</span>
                          </Tool>
                          <Tool label="Repeat less often" onClick={() => setRule({ ...rule, interval: rule.interval + 1 })}>
                            <span className="text-xl leading-none">+</span>
                          </Tool>
                        </Group>
                      )}
                      <span className="min-w-0 flex-1 text-sm font-bold">{describeRule(rule, start)}</span>
                    </div>
                    <div className="flex gap-1">
                      <label data-field className={`${FIELD} relative flex flex-1 items-center gap-1 focus-within:border-accent-ink`}>
                        {until && (
                          <span className="shrink-0">Until {parseDay(until).toLocaleDateString(undefined, { weekday: 'short' })}</span>
                        )}
                        <input
                          type="date"
                          aria-label="End date"
                          min={day || inDays(0)}
                          value={until ?? ''}
                          onChange={(e) => setRule({ ...rule, until: e.target.value || null })}
                          className={`${UNSET} ${until ? '' : 'opacity-0'}`}
                        />
                        {!until && <AddField>Until</AddField>}
                      </label>
                      {until && (
                        <Tool
                          label="Remove end date"
                          onClick={() => {
                            leaveField()
                            setRule({ ...rule, until: null })
                          }}
                        >
                          <CloseIcon className={ICON} />
                        </Tool>
                      )}
                    </div>
                  </>
                )}
                {due && (
                  <Tool
                    label="Remove date"
                    onClick={() => {
                      setRow(null)
                      setDue(null)
                    }}
                  >
                    <TrashIcon className={ICON} />
                    <span className="ml-1">Remove date</span>
                  </Tool>
                )}
              </div>
            </Popover>
            {people.length > 1 && (
              <Popover
                side="top"
                open={row === 'person'}
                onOpenChange={(open) => setRow(open ? 'person' : null)}
                sticky
                trigger={
                  <Tool ref={personTool} label="Assign" disabled={!line} active={row === 'person' || assignee != null}>
                    <PersonIcon className={ICON} />
                  </Tool>
                }
              >
                {[null, ...people].map((user) => (
                  <Tool
                    key={user?.id ?? ''}
                    label={user ? user.name.split(' ')[0] : 'Nobody'}
                    active={assignee === (user?.id ?? null)}
                    onClick={() => {
                      setRow(null)
                      assign(editor.view, linePos!, user?.id ?? null)
                    }}
                  >
                    {user ? user.name.split(' ')[0] : 'Nobody'}
                  </Tool>
                ))}
              </Popover>
            )}
            <Popover
              side="top"
              open={row === 'photo' || row === 'photo-refused'}
              // A computer has no camera to choose, so its button opens the files at once.
              onOpenChange={(open) => (!open ? setRow(null) : matchMedia('(pointer: coarse)').matches ? setRow('photo') : pickPhoto(false))}
              sticky
              trigger={
                <Tool label="Photo" active={row === 'photo' || Boolean(line?.attrs.photo)}>
                  <PhotoIcon className={ICON} />
                </Tool>
              }
            >
              {row === 'photo-refused' ? (
                <p className="px-2 py-1 font-bold">This photo can't be opened.</p>
              ) : (
                // Presses leave the cursor in the note, so typing goes on once the photo is in.
                <div className="flex w-48 flex-col" onMouseDown={(e) => e.preventDefault()}>
                  <MenuItem icon={<CameraIcon />} onClick={() => pickPhoto(true)}>
                    Take photo
                  </MenuItem>
                  <MenuItem icon={<PhotoIcon />} onClick={() => pickPhoto(false)}>
                    Choose photo
                  </MenuItem>
                </div>
              )}
            </Popover>
            <input
              ref={photoFile}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const [file] = e.target.files!
                e.target.value = ''
                if (file) void addPhoto(editor, file)
              }}
            />
          </Group>
          <Group>
            <Tool
              label="Outdent"
              disabled={inTable}
              onClick={() => {
                editor.view.focus()
                outdentListItem(editor)
              }}
            >
              <OutdentIcon className={ICON} />
            </Tool>
            <Tool label="Indent" disabled={inTable} onClick={() => {
                editor.view.focus()
                indentListItem(editor)
              }}
            >
              <IndentIcon className={ICON} />
            </Tool>
          </Group>
          <Group>
            <Tool label="Undo" onClick={() => chain().undo().run()}>
              <UndoIcon className={ICON} />
            </Tool>
            <Tool label="Redo" onClick={() => chain().redo().run()}>
              <RedoIcon className={ICON} />
            </Tool>
          </Group>
          <Group>
            <Popover
              side="top"
              open={row === 'styles'}
              onOpenChange={(open) => setRow(open ? 'styles' : null)}
              trigger={
                <Tool label="Text style" disabled={inTable} active={row === 'styles' || editor.isActive('heading')}>
                  <HeadingIcon className={ICON} />
                </Tool>
              }
            >
              <Tool label="Text" active={editor.isActive('paragraph')} onClick={() => style(() => chain().setParagraph().run())}>
                Text
              </Tool>
              {([1, 2, 3] as const).map((level) => (
                <Tool
                  key={level}
                  label={`Heading ${level}`}
                  active={editor.isActive('heading', { level })}
                  onClick={() => style(() => chain().setHeading({ level }).run())}
                >
                  H{level}
                </Tool>
              ))}
            </Popover>
            <Tool label="Quote" disabled={inTable} active={editor.isActive('blockquote')} onClick={() => chain().toggleBlockquote().run()}>
              <QuoteIcon className={ICON} />
            </Tool>
            <Tool label="Code block" disabled={inTable} active={editor.isActive('codeBlock')} onClick={() => chain().toggleCodeBlock().run()}>
              <CodeBlockIcon className={ICON} />
            </Tool>
            <Tool label="Divider" disabled={inTable} onClick={() => chain().setHorizontalRule().run()}>
              <DividerIcon className={ICON} />
            </Tool>
            <Tool
              label="Table"
              disabled={inTable}
              onClick={() => chain().insertTable({ rows: 2, cols: 3, withHeaderRow: true }).run()}
            >
              <TableIcon className={ICON} />
            </Tool>
          </Group>
          {inTable && (
            <Group ref={tableTools}>
              <Tool label="Add row" onClick={() => chain().addRowAfter().run()}>
                <AddRowIcon className={ICON} />
              </Tool>
              <Tool label="Add column" onClick={() => chain().addColumnAfter().run()}>
                <AddColumnIcon className={ICON} />
              </Tool>
              <Popover
                side="top"
                open={row === 'calculate'}
                onOpenChange={(open) => setRow(open ? 'calculate' : null)}
                trigger={
                  <Tool label="Calculate" active={row === 'calculate' || calculation != null}>
                    <SumIcon className={ICON} />
                  </Tool>
                }
              >
                <div className="flex min-w-48 flex-col" onMouseDown={(e) => e.preventDefault()}>
                  {(
                    [
                      ['sum', 'Sum', SumIcon],
                      ['average', 'Average', AverageIcon],
                    ] as const
                  ).map(([kind, name, Icon]) => {
                    const chosen = calculation === kind
                    return (
                      <MenuItem
                        key={kind}
                        icon={<Icon />}
                        aria-pressed={chosen}
                        onClick={() => style(() => chain().command(setCalculation(chosen ? null : kind)).run())}
                      >
                        {name}
                        <span className="ml-auto pl-4 font-normal">{row === 'calculate' && previewCalculation(selection.$from, kind)}</span>
                      </MenuItem>
                    )
                  })}
                </div>
              </Popover>
              <Tool label="Delete row" onClick={() => chain().deleteRow().run()}>
                <DeleteRowIcon className={ICON} />
              </Tool>
              <Tool label="Delete column" onClick={() => chain().deleteColumn().run()}>
                <DeleteColumnIcon className={ICON} />
              </Tool>
              <Tool label="Delete table" onClick={() => chain().deleteTable().run()}>
                <DeleteTableIcon className={ICON} />
              </Tool>
            </Group>
          )}
          <Group>
            <Tool label="Bold" active={editor.isActive('bold')} onClick={() => chain().toggleBold().run()}>
              <BoldIcon className={ICON} />
            </Tool>
            <Tool label="Italic" active={editor.isActive('italic')} onClick={() => chain().toggleItalic().run()}>
              <ItalicIcon className={ICON} />
            </Tool>
            <Tool label="Strikethrough" active={editor.isActive('strike')} onClick={() => chain().toggleStrike().run()}>
              <StrikeIcon className={ICON} />
            </Tool>
            <Tool label="Code" active={editor.isActive('code')} onClick={() => chain().toggleCode().run()}>
              <CodeIcon className={ICON} />
            </Tool>
            <Popover
              side="top"
              open={row === 'link'}
              onOpenChange={openLink}
              className="w-[min(calc(100vw-1rem),28rem)]"
              trigger={
                <Tool ref={linkTool} label="Link" active={row === 'link' || editor.isActive('link')}>
                  <LinkIcon className={ICON} />
                </Tool>
              }
            >
              <form
                className="flex min-w-0 flex-1 items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault()
                  applyLink()
                }}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  {(linked || selection.empty) && (
                    <label data-field className={`${FIELD} flex focus-within:border-accent-ink`}>
                      <input
                        aria-label="Link text"
                        placeholder="Link text"
                        value={form.text}
                        onChange={(e) => setForm({ ...form, text: e.target.value })}
                        className="min-w-0 flex-1 bg-transparent outline-none"
                      />
                    </label>
                  )}
                  <label data-field className={`${FIELD} flex focus-within:border-accent-ink`}>
                    <input
                      aria-label="Link address"
                      inputMode="url"
                      placeholder="Paste or type a link"
                      autoFocus
                      value={form.href}
                      onChange={(e) => setForm({ ...form, href: e.target.value })}
                      className="min-w-0 flex-1 bg-transparent outline-none"
                    />
                  </label>
                </div>
                {/* A form with two fields takes Enter only when it has a submit button. */}
                <Tool label="Apply link" type="submit">
                  <CheckIcon className={ICON} />
                </Tool>
                {editor.isActive('link') && (
                  <Tool
                    label="Remove link"
                    onClick={() => style(() => chain().extendMarkRange('link').unsetLink().run())}
                  >
                    <UnlinkIcon className={ICON} />
                  </Tool>
                )}
              </form>
            </Popover>
            <Tool label="Highlight" active={editor.isActive('highlight')} onClick={() => chain().toggleHighlight().run()}>
              <HighlightIcon className={ICON} />
            </Tool>
          </Group>
        </ScrollRow>
      </div>
    </div>
  )
}

function Group({
  className = '',
  children,
  ref,
}: {
  className?: string
  children: React.ReactNode
  ref?: React.Ref<HTMLDivElement>
}) {
  return <div ref={ref} className={`flex shrink-0 ${className}`}>{children}</div>
}

function AddField({ children }: { children: string }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-y-0 flex items-center gap-1 text-sm font-bold peer-focus:hidden">
      <PlusIcon className="h-4 w-4" />
      {children}
    </span>
  )
}

function Tool({ label, active, ...props }: React.ComponentProps<'button'> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      data-tool
      title={label}
      // Keep the editor focused and the keyboard open while tapping the bar.
      onMouseDown={(e) => e.preventDefault()}
      className={`flex h-9 min-w-9 shrink-0 items-center justify-center px-1.5 text-sm font-bold disabled:text-ink-muted ${active ? 'bg-accent text-on-accent' : 'bg-surface'}`}
      {...props}
    />
  )
}
