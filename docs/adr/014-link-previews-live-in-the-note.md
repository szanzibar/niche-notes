# ADR 014: A link's preview lives in its note

Accepted 2026-12-22.

A preview sits in the note's own Y.Doc, in the `previews` map keyed by the link's address, because it then works offline, syncs and follows sharing like the rest of the note. Only the device that adds a link reads the page. `note.mjs` can't, since it comes in as a guest, so it leaves an empty preview that the first member to open the note fills.

The card is drawn outside the text, over padding the line makes for it, because nothing that isn't text goes inside a line (ADR 012). The schema doesn't change, so an older app keeps the link and shows no card.

The server fetches the page, since a browser can't read another site. A page's address can come from anyone, so:

- Only a member's app can ask, and only our own pages. A guest who can edit can leave an empty preview for it, so it reads at most 20 of those each time the note opens.
- It reaches only public addresses on the default ports, checked on each redirect, and connects to the very address it checked. Our own public address is refused, since our proxy shows some sites to the home network alone.
- One name gets six seconds and 10 MB, redirects included.
- The server never parses the page. The device does, without running it, and draws its picture anew.

A site lets in the preview readers it knows, so the server asks as WhatsApp, then iMessage, then Slack, until the page describes itself. A site that turns all three away gets a card with its name, its icon and the words in its address.

Known and accepted:

- A guest who can edit can have our server visit a public address of their choice and see its title and picture in the note, which a pasted link shows them too.
- Anyone who can edit can write a card that names another site, as they can with a link's text. The link's box shows where it really goes.
- Those names aren't ours. Galaxus, Booking and Reddit refuse a name they don't know.
- ✕ removes the preview of that address from the whole note, and two copies of a link share one.
- A browser without CSS anchor positioning shows no cards, and neither does print.
