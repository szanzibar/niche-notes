// The app's own path for a link to one of our notes, or nothing for any other link.
// A widget names its note as /?n=<id>, so Chrome hands it to this page instead of loading a new one.
export function notePath(link: string) {
  const url = new URL(link, location.origin)
  const n = url.searchParams.get('n')
  url.searchParams.delete('n')
  const pathname = n ? `/n/${n}` : url.pathname
  if (url.origin === location.origin && pathname.startsWith('/n/')) return pathname + url.search
}

// A bare address like example.com would otherwise link to a page on this site.
export const withScheme = (text: string) => (/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`)

// The address some text is, a bare host with a dot included, or null.
export const asAddress = (text: string) =>
  /^(https?:\/\/\S+|[^\s/:@?#]+\.\p{L}{2,}(:\d+)?([/?#]\S*)?)$/iu.test(text) ? withScheme(text) : null

const bare = (address: string) => address.replace(/^https?:\/\//i, '').replace(/\/$/, '')
export const sameAddress = (a: string, b: string) => bare(a) === bare(b)
