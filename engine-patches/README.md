# Engine patches

`engine/` is the career-ops release pinned in `engine.version`. It is never committed here
(`scripts/setup.sh` refuses to run on an engine with local edits). Changes we need that are not in a
release yet live here as `git format-patch` files. `./jobs setup` and `./jobs update <tag>` apply every
`*.patch` on top of the pinned tag, in file-name order.

| Patch | What it adds |
|---|---|
| `0001-batch-local-jd-rows-and-prefer-working-student.patch` | `sync-batch-input.mjs` queues `local:jds/<file>` rows (batch-runner.sh reads the saved JD instead of fetching); `--prefer-working-student` queues working-student rows first (off by default; the daily run orders its queue with `scripts/prioritize-queue.mjs` instead) |

A patch that no longer applies after `./jobs update` is skipped with a warning (it never stops setup).
Then rebuild it against the new tag: check out the tag in `engine/`, redo the change, and run
`git -C engine format-patch -1 --stdout > engine-patches/<name>.patch`.
The same change is on the fork branch `khanshazaib380/career-ops` → `feat/batch-local-jd-entries`.
