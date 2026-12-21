# ADR 013: A photo lives in its note

Accepted 2026-12-18.

A photo's bytes sit in the note's own Y.Doc, in the `photos` map, because everything we want for a photo already works for a note: it is there offline, it syncs, it follows sharing and read links, the backup holds it, and Delete forever removes it. Files beside the database would need an upload queue, their own access checks, a cache on each device and a second thing to back up.

The device shrinks a photo to 1600 px on its longest side as a JPEG, about 300 KB, since every device that has the note downloads it. A detailed picture can reach 1.2 MB. Measured on a note with ten photos of 300 KB, the server reads it in 3 ms and the client loads it in about 1 ms.

The text holds only the photo's id, so moving or undoing a photo never stores it twice. In a task list the photo is an attribute of the task, like its date, because a block of its own inside a line is something the caret and Android keyboards walk through (ADR 012), and the line moves, nests and sorts with its photo as it is. Anywhere else a photo is a block at the top level, so it can't split a list. A new photo goes below the cursor's line because inserting one above the caret's line leaves Chromium's caret stale.

An app from before photos deletes a photo block it can't read, and drops the photo from a task someone edits there. So the build that shows photos goes to every device before the build that adds them.

Known and accepted:

- A removed photo stays in the map until the note is deleted forever, since Undo and History may bring it back.
- 100 photos are about 30 MB in the database, and about 900 MB over 30 daily backups.
- A new device pulls 100 notes at a time and waits 30 seconds for them. If those hold 100 photos, it needs about 11 Mbps.
- `note.mjs show` leaves photos out.
