# Engine patches

`engine/` is the career-ops release pinned in `engine.version`. It is never committed here
(`scripts/setup.sh` refuses to run on an engine with local edits). Changes we need that are not in a
release yet live here as `git format-patch` files. `./jobs setup` and `./jobs update <tag>` apply every
`*.patch` in the folder named like the pinned tag (`engine-patches/career-ops-v2.0.0/`), in file-name order. A tag with no folder gets no patches.

| Patch | What it adds |
|---|---|
| `0001-batch-local-jd-rows-and-prefer-working-student.patch` | `sync-batch-input.mjs` queues `local:jds/<file>` rows (batch-runner.sh reads the saved JD instead of fetching); `--prefer-working-student` queues working-student rows first (off by default; the daily run orders its queue with `scripts/prioritize-queue.mjs` instead) |
| `0002-queue-job-boards-we-use.patch` (v2.0.0 only) | v2.0.0's `sync-batch-input.mjs` drops every Pending row on an aggregator domain. This keeps `arbeitsagentur.de`, `welcometothejungle.com`, `jobicy.com` and `himalayas.app` rows queueable (we search them on purpose); LinkedIn, Indeed and the rest are still dropped. v1.41.0 never dropped them, so it has no 0002 |
| `0003-liveness-check-timeout-on-macos.patch` (v2.0.0 only) | macOS has no `timeout`, so `batch-runner.sh` ran the liveness gate with no time limit and a hung check stalled the whole run. Falls back to a `perl` alarm (120 s) |

A patch that no longer applies after `./jobs update` is skipped with a warning (it never stops setup).
Then rebuild it against the new tag: check out the tag in a scratch clone, `git am --3way` the old patch, fix the conflicts,
and save `git format-patch -1 --stdout` as `engine-patches/<new tag>/<same name>.patch`.

Patched tags: `career-ops-v1.41.0` (the current pin) and `career-ops-v2.0.0` (0001 rebased + 0002; the full `node test-all.mjs --quick` passes: 31,527 checks, 0 failed).
The same change is on the fork branch `khanshazaib380/career-ops` → `feat/batch-local-jd-entries`.
