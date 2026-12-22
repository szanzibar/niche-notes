# ADR 014: A link's preview lives in its note

Accepted 2026-12-22.

A preview sits in the note's own Y.Doc, in the `previews` map keyed by the link's address, because it then works offline, syncs and follows sharing like the rest of the note. Only the device that adds a link reads the page.

The card is drawn outside the text, over padding the line makes for it, because nothing that isn't text goes inside a line (ADR 012). The schema doesn't change, so an older app keeps the link and shows no card.

The server fetches the page, since a browser can't read another site. It reaches only public addresses on the default ports, checked again on each redirect.

Known and accepted:

- We read pages under the name iMessage uses, which claims to be Facebook's and Twitter's crawlers, because Galaxus, Amazon and Reddit refuse a name they don't know.
- A site that refuses that name too, like Etsy, gets no card.
- A line shows one card.
- ✕ removes the preview of that address from the whole note, and two copies of a link share one.
- A host could change its address between the server's check and its request.
- A browser without CSS anchor positioning shows no cards, and neither does print.
