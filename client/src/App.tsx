import { useContext, useEffect, useLayoutEffect, useState } from 'react'
import { BrowserRouter, useMatch, useNavigate } from 'react-router-dom'
import { Look } from './components/look'
import { TitleStripes, TreeBitmap } from './components/pixels'
import { appTheme } from './components/themes'
import { drawBorders } from './organic/borders'
import { Tree } from './components/Tree'
import { registerAlerts } from './lib/alerts'
import { api } from './lib/api'
import { useKeyHints } from './lib/keys'
import { notePath } from './lib/links'
import type { User } from './lib/types'

interface Session {
  user: User
  token: string
}

declare global {
  interface Window {
    launchQueue?: { setConsumer(consumer: (params: { targetURL?: string }) => void): void }
  }
}
import { useStore, useY } from './sync/hooks'
import { start, synced, wipeLocal } from './sync/store'
import { blankNote, nodes, purgeExpired, recents, settings } from './sync/tree'

export default function App() {
  const [me, setMe] = useState<User | null>(null)

  useEffect(() => {
    document.documentElement.dataset.density = localStorage.getItem('density') ?? ''
    const cached = localStorage.getItem('session')
    const draw = ({ user, token }: Session) =>
      start(user, token).then(() => {
        setMe(user)
        // The sweep trusts each note's copy only once this launch has caught up with the server.
        void synced.then(purgeExpired)
      })
    // Draw the last signed-in user's local data first, so a launch never waits on the network.
    if (cached) void draw(JSON.parse(cached) as Session)
    api
      .me()
      .then(async (session) => {
        // Someone else signed in on this browser.
        if (cached && session.user.id !== (JSON.parse(cached) as Session).user.id) {
          await wipeLocal()
          localStorage.setItem('session', JSON.stringify(session))
          window.location.reload()
          return
        }
        localStorage.setItem('session', JSON.stringify(session))
        registerAlerts().catch(() => {})
        if (!cached) return draw(session)
        void start(session.user, session.token)
      })
      .catch(() => {})
  }, [])

  if (!me) return null
  return (
    <BrowserRouter>
      <Looked>
        <Shell />
      </Looked>
    </BrowserRouter>
  )
}

// The look and theme follow the person to every device.
function Looked({ children }: { children: React.ReactNode }) {
  const prefs = settings()
  useY(prefs)
  const look = prefs.get('look') as string | undefined
  const theme = prefs.get('theme') as string | undefined
  useLayoutEffect(() => {
    if (look) document.documentElement.dataset.look = look
    else delete document.documentElement.dataset.look
    if (theme) document.documentElement.dataset.theme = theme
    else delete document.documentElement.dataset.theme
  }, [look, theme])
  useEffect(() => (look === 'organic' ? drawBorders() : undefined), [look])
  return <Look value={look}>{children}</Look>
}

function Shell() {
  useKeyHints()
  const s = useStore()
  const noteId = useMatch('/n/:id')?.params.id
  const navigate = useNavigate()
  // A link from a widget, a calendar event or an alert, arriving while the app runs, opens like a tap in the app
  // instead of loading a page over it. So a note always sits right over the list, and back from the list leaves.
  useEffect(() => {
    const open = (link: string) => {
      const onNote = location.pathname.startsWith('/n/')
      const { pathname, search, searchParams } = new URL(link, location.origin)
      const note = searchParams.has('new') ? `/n/${blankNote()}` : notePath(link)
      if (note) return navigate(note, { replace: onNote })
      // A note's share link signs in on the server.
      if (pathname.startsWith('/s/')) return location.assign(link)
      // Anything else, such as the widget picker, takes the list's place, so an open note closes first.
      if (!onNote) return navigate(pathname + search, { replace: true })
      addEventListener('popstate', () => navigate(pathname + search, { replace: true }), { once: true })
      navigate(-1)
    }
    // A page loaded on a new-note link puts the list under the note, as for a widget's link.
    if (new URLSearchParams(location.search).has('new')) {
      navigate('/', { replace: true })
      open('/?new')
    }
    window.launchQueue?.setConsumer(({ targetURL }) => targetURL && open(targetURL))
    const message = ({ data }: MessageEvent<{ open?: string }>) => data.open && open(data.open)
    navigator.serviceWorker?.addEventListener('message', message)
    return () => navigator.serviceWorker?.removeEventListener('message', message)
  }, [navigate])
  useY(nodes())
  const look = useContext(Look)
  const { color, text } = appTheme(noteId)
  // The app's color and a phone's selected row follow the notes opened on this device alone.
  useEffect(() => {
    if (!noteId) return
    const recent = JSON.parse(localStorage.getItem('recent') ?? '[]') as string[]
    localStorage.setItem('recent', JSON.stringify([noteId, ...recent.filter((id) => id !== noteId)].slice(0, 50)))
    if (!s.me!.guest) recents().set(noteId, Date.now())
  }, [noteId, s.me])
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', color)
    document.documentElement.style.setProperty('--on-accent', text)
  }, [color, text])
  // A guest has only the notes that links let them into, each opened by its link, and none of the app around them.
  if (s.me!.guest) {
    const guestNote = noteId ?? s.shares.find((share) => share.user_id === s.me!.id)?.doc_id
    return (
      <main className="flex h-dvh min-h-0 min-w-0 flex-col overflow-clip">
        {guestNote ? (
          <Note id={guestNote} />
        ) : (
          <p className="m-auto text-ink-muted">This note is no longer shared with you.</p>
        )}
      </main>
    )
  }
  return (
    <div className="h-dvh md:grid md:grid-cols-[320px_1fr]" data-shell>
      <aside
        data-win="tree"
        data-idle={noteId ? '' : undefined}
        className={`${noteId ? 'hidden md:flex' : 'flex'} h-full min-h-0 min-w-0 flex-col overflow-clip border-border bg-tint md:border-r-2`}
      >
        {look === 'retro' && (
          <div data-titlebar>
            <TitleStripes icon={<TreeBitmap />}>
              <span data-name>Notes</span>
            </TitleStripes>
          </div>
        )}
        <Tree open={noteId} />
      </aside>
      <main data-win="note" data-empty={!noteId || undefined} className={`${noteId ? 'flex' : 'hidden md:flex'} h-full min-h-0 min-w-0 flex-col overflow-clip`}>
        <Note id={noteId} />
      </main>
    </div>
  )
}

// The editor is half the app's code, so it loads once the tree is up, or straight away when the app opens on a note.
// Its arrival redraws this side, not the tree.
const loadEditor = () => import('./components/NoteView')
if (/^\/n\/|[?&](n=|new\b)/.test(location.pathname + location.search)) void loadEditor()

function Note({ id }: { id?: string }) {
  const [editor, setEditor] = useState<Awaited<ReturnType<typeof loadEditor>>>()
  useEffect(() => void loadEditor().then(setEditor), [])
  if (!id) return null
  return editor && <editor.NoteView key={id} id={id} />
}
