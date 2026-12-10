# ADR 012: Only the text in view is in the page

Accepted 2026-12-07.

A folded line, a folded heading's section and a hidden checked task render as an empty element with no `contentDOM`, because text the page holds but doesn't show still takes the caret. With CSS hiding, the arrows, Gboard's Enter and Backspace all went into lines nobody could see, and Backspace below a hidden task joined the typed text into it, so the text vanished. ProseMirror lets a node view decline to render its children, so the browser never meets those lines, and the document keeps them for every device unchanged.

A folded block is drawn by the `FoldLines` plugin's node views from decorations with `folded` in their spec. A task is drawn by our TaskItem node view, which TipTap's node views put ahead of the plugin's, so it reads the same spec itself. Our Enter, Tab, Shift+Tab and Backspace act on the lines in view, since the stock keys would act on the hidden ones.

A checked task lingers until the note has been still for five seconds, so ticking down a list never moves the next box. The `HideChecked` plugin tracks the settled lines by node identity, since an edit makes a new node and so lingers again. y-prosemirror rebuilds unchanged lines as equal copies on every remote update, so a settled line stays settled when an equal one replaces it. Lingering lines fade out for a second before they go, since an element without its text has nothing to animate, and a tap in that second keeps them.

A task's date, person and count sit outside its text, in the TaskItem node view, because anything inside a line's text is something the caret and Android keyboards walk through. CSS anchor positioning places them right after the last word, over an empty gap that the first paragraph's `::after` reserves at their width. Each line names its own anchor, since a nested line's gap would otherwise catch its parent's chips. Browsers without anchor positioning, Chrome before 125 and Safari before 26, show them at the line's right edge instead.

Removing a line from the page while the editor isn't focused leaves WebKit's page selection pointing past the end of its list. y-tiptap read that selection on Undo, threw, and dropped the Undo before the editor saw it, so we carry a patch in `client/patches` that treats a selection it can't read as out of view.
