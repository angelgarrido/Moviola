# Sound recordings

The game's sounds are synthesised in the browser (`web/src/sound.ts`). A few moments sound better with a real recording, so the TV plays one under the synthesised sound **when the file exists**. Without the files, everything still works, with the synthesised sounds only.

## The files

Put them in `web/public/sounds/`, as MP3 (every browser, Safari included, plays it). Each plays for at most 3.5 seconds and fades out, so trim long recordings to the best part.

| File | Moment | What to look for |
| --- | --- | --- |
| `applause.mp3` | A right answer | A short burst of applause from a small group, 2–3 s |
| `cheer.mp3` | End of the game | A crowd cheering and clapping, 3 s |
| `aww.mp3` | A wrong answer | A crowd's disappointed «aww» / «ohh», 1–2 s |
| `ooh.mp3` | A steal | A crowd's surprised «oooh!», 1–2 s |
| `projector.mp3` | The 3-2-1 countdown | A film projector starting and running, 2 s |

## License rule

**Only CC0 or public domain.** The files ship in a public repository and website, so no attribution, share-alike or personal-use-only licences. Check the licence on each file's own page, not on the collection.

Where to look: Freesound with its CC0 licence filter (needs a free account to download), and the Internet Archive's public domain collections. Kenney's packs are CC0 but have no crowd sounds.

## What is in the repository

Record each file here when it's added, so its licence can always be checked, and add a line for it to `SOUND_CREDITS` in `web/src/credits.ts`, which the end screen shows. CC0 needs no credit, but the game gives one anyway.

| File | Source (URL) | Author | Licence |
| --- | --- | --- | --- |
| — | — | — | — |
