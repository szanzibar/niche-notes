import * as Dialog from '@radix-ui/react-dialog'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { Link, User } from '../lib/types'
import { useStore } from '../sync/hooks'
import { refreshSharing } from '../sync/store'
import { isMine, ownerName, ownerOf, people as onNote, readOnly } from '../sync/tree'
import { Button, IconButton, MenuItem } from './Button'
import { CheckIcon, CloseIcon, EditIcon, LinkIcon, ShareIcon, UsersIcon, ViewIcon } from './icons'
import { TitleStripes } from './pixels'
import { Info } from './Popover'

const day = (at: string) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export function ShareDialog({ id }: { id: string }) {
  const s = useStore()
  const [open, setOpen] = useState(false)
  const [users, setUsers] = useState<User[]>([])
  const [links, setLinks] = useState<Link[]>([])
  const [copied, setCopied] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const mine = isMine(id)

  const reload = useCallback(
    () =>
      api
        .links(id)
        .then(({ links }) => setLinks(links))
        .catch(() => setLinks([])),
    [id],
  )
  useEffect(() => {
    if (!open || !mine) return
    api
      .users()
      .then(({ users }) => setUsers(users.filter((u) => u.id !== s.me!.id)))
      .catch(() => setUsers([]))
    void reload()
  }, [open, mine, s.me, reload])

  const shares = s.shares.filter((x) => x.doc_id === id)
  const sharedWith = new Set(shares.map((x) => x.user_id))
  const viewers = new Set(shares.filter((x) => x.read_only).map((x) => x.user_id))
  const toggle = (user: User) =>
    (sharedWith.has(user.id) ? api.unshare(id, user.id) : api.share(id, user.id)).then(refreshSharing)
  // Whoever shares the most notes with us comes first, so the usual person is one tap away and a field finds the rest.
  const together = new Map<string, number>()
  for (const x of s.shares) {
    if (x.owner_id !== s.me!.id && x.user_id !== s.me!.id) continue
    const other = x.owner_id === s.me!.id ? x.user_id : x.owner_id
    together.set(other, (together.get(other) ?? 0) + 1)
  }
  const people = users
    .filter((u) => !u.guest)
    .sort((a, b) => (together.get(b.id) ?? 0) - (together.get(a.id) ?? 0) || a.name.localeCompare(b.name))
  const term = query.trim().toLowerCase()
  // Someone else's note shows who else is on it, since only its owner can change that.
  const shown = !mine
    ? onNote(id).filter((u) => u.id !== s.me!.id && u.id !== ownerOf(id))
    : term
      ? people.filter((u) => u.name.toLowerCase().includes(term))
      : people.filter((u, i) => i < 3 || sharedWith.has(u.id))
  // A phone hands the link to its share sheet, to send in a message. Elsewhere it goes to the clipboard.
  const sheet = 'share' in navigator
  const send = (path: string) => {
    const url = location.origin + path
    return sheet
      ? navigator.share({ url }).catch(() => {})
      : navigator.clipboard.writeText(url).then(() => setCopied(path))
  }
  // The token is made here, so the share sheet opens in the tap while the server stores the link.
  const create = (readOnly: boolean) => {
    const bytes = crypto.getRandomValues(new Uint8Array(12))
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_')
    void send(`/s/${token}`)
    void api.createLink(id, token, readOnly).then(reload)
  }
  const turnOff = (token: string) =>
    api
      .deleteLink(id, token)
      .then(() => setLinks((links) => links.filter((link) => link.token !== token)))
      .then(refreshSharing)

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setCopied(null)
        setQuery('')
      }}
    >
      <Dialog.Trigger asChild>
        {!mine ? (
          <IconButton
            label={`Shared by ${ownerName(id)}${readOnly(id) ? ', view only' : ''}`}
            className="px-1 font-bold"
          >
            {readOnly(id) ? <ViewIcon /> : <UsersIcon filled />}
            {ownerName(id)}
          </IconButton>
        ) : sharedWith.size > 0 ? (
          <IconButton label={`Shared with ${sharedWith.size}`} className="px-1 text-accent-ink">
            <UsersIcon filled />
            <span className="font-bold">{sharedWith.size}</span>
          </IconButton>
        ) : (
          <IconButton label="Share">
            <UsersIcon />
          </IconButton>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay data-overlay className="fixed inset-0 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          data-window
          className="fixed left-1/2 top-1/2 max-h-[calc(100dvh-2rem)] w-[min(92vw,24rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto border-2 border-border bg-surface p-5"
        >
          <div data-titlebar className="mb-3 flex items-center justify-between">
            <TitleStripes icon={<UsersIcon />}>
              <Dialog.Title className="text-lg font-bold">
                {mine ? 'Share this note' : `Shared by ${ownerName(id)}`}
              </Dialog.Title>
            </TitleStripes>
            <IconButton label="Share private link" className="ml-auto" onClick={() => void send(`/n/${id}`)}>
              {copied === `/n/${id}` ? <CheckIcon /> : <LinkIcon />}
            </IconButton>
            <Dialog.Close asChild>
              <IconButton label="Close" className="-mr-2.5">
                <CloseIcon />
              </IconButton>
            </Dialog.Close>
          </div>
          {mine && people.length === 0 && (
            <p className="text-ink-muted">
              {s.online ? 'Nobody else has signed in yet.' : 'Sharing needs a connection.'}
            </p>
          )}
          {!mine && shown.length === 0 && <p className="text-ink-muted">Nobody else is on this note.</p>}
          <ul className="-mx-3 flex flex-col">
            {shown.map((user) => (
              <li key={user.id}>
                {!mine ? (
                  <span className="flex h-10 items-center justify-between gap-3 px-3 font-bold">
                    <span className="truncate">{user.name}</span>
                    {viewers.has(user.id) ? <ViewIcon /> : <UsersIcon filled />}
                  </span>
                ) : (
                  <Button
                    aria-pressed={sharedWith.has(user.id)}
                    data-spread
                    className="w-full justify-between gap-3"
                    onClick={() => void toggle(user)}
                  >
                    <span className="truncate">{user.name}</span>
                    {viewers.has(user.id) ? <ViewIcon /> : <UsersIcon filled={sharedWith.has(user.id)} />}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {term && shown.length === 0 && <p className="py-2 text-ink-muted">Nobody by that name.</p>}
          {mine && people.length > 3 && (
            <form
              className="mt-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (!shown[0]) return
                void toggle(shown[0])
                setQuery('')
              }}
            >
              <input
                type="search"
                aria-label="Search people"
                placeholder="Search people"
                enterKeyHint="done"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-field
                className="h-10 w-full border-2 border-border bg-bg px-2 outline-none focus:border-accent-ink"
              />
            </form>
          )}
          {mine && (
            <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
              <div className="flex items-center">
                <p data-section-label className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                  Links
                </p>
                <Info label="About links">
                  Anyone with an edit link can change this note without an account, and anyone with a read link can read
                  it. Turning a link off takes the note away from the guests who came by it.
                </Info>
              </div>
              <ul className="flex flex-col">
                {links.map((link) => (
                  <li key={link.token} className="pb-2">
                    <div className="flex items-center gap-2.5">
                      {link.read_only ? <ViewIcon /> : <EditIcon />}
                      <span className="flex-1 font-bold">
                        {link.read_only ? 'Can read' : 'Can edit'}{' '}
                        <span className="font-normal text-ink-muted">· {day(link.at)}</span>
                      </span>
                      <IconButton label="Share this link" onClick={() => void send(`/s/${link.token}`)}>
                        {copied === `/s/${link.token}` ? <CheckIcon /> : <ShareIcon />}
                      </IconButton>
                      <Button disabled={!s.online} onClick={() => void turnOff(link.token)}>
                        Turn off
                      </Button>
                    </div>
                    <ul className="ml-8 flex flex-col text-sm text-ink-muted">
                      {link.visitors.length === 0 && <li>Nobody yet</li>}
                      {link.visitors.map((visitor) => (
                        <li key={visitor.name + visitor.at} className="flex justify-between gap-3">
                          <span className="truncate">{visitor.name}</span>
                          <span>{day(visitor.at)}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
              <div className="-mx-2">
                <MenuItem icon={<EditIcon />} disabled={!s.online} onClick={() => create(false)}>
                  New edit link
                </MenuItem>
                <MenuItem icon={<ViewIcon />} disabled={!s.online} onClick={() => create(true)}>
                  New read link
                </MenuItem>
              </div>
            </section>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
