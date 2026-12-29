# dsh-memory-tide

> A two-tier memory plugin for DeepSeek Harness: **recent memories stay in context, old ones sink, frequently-used ones float back up.**

Context is scarce. Diaries pile up day after day until they blow the window — yet what you actually reuse is always the last few days, plus a handful of old entries.

Tide memory splits your memory into a **hot tier** and a **cold tier**, and rebalances once a day.

```
        new day → hot tier (read every time)
                    │ 7 days pass, nobody reads it
                    ▼
                  cold tier (read on demand)
                    │ read often enough
                    └──────────→ back to hot, pinned
```

---

## Layout

```
memory/
├── MEMORY.md             long-term essentials (never sinks)
├── TODO.md               open tasks
├── archive/
│   ├── hot/
│   │   ├── INDEX.md      hot index — short, always in context
│   │   └── 2026-10-29.md
│   └── cold/
│       ├── INDEX.md      cold index — only read when digging
│       └── 2026-09-30.md
├── .tide.json            config (everything is tunable)
└── .usage.json           how many times each day was read
```

**The indexes are split too.** The hot index is always in context, so it must stay short; the cold index costs nothing until you open it. `MEMORY.md` carries only one line pointing at the cold tier.

---

## Rebalance rules

| Situation | Result |
| --- | --- |
| Within `hotKeepDays` (default 7) days | always hot |
| Older, read ≥ `promoteHits` (default 3) times, and last read within `pinMaxDays` (default 90) days | stays hot on earned heat |
| Older, with too few reads or last read more than `pinMaxDays` ago | sinks to cold; old read counts no longer keep it hot |
| In cold, read ≥ `coldPromoteHits` (default 5) times, and last read within `pinMaxDays` days | back to hot, pinned |
| Pinned and unread for more than `pinMaxDays` days | unpinned and sinks back to cold, unless still within the recent hot window |
| Cold tier exceeds `coldMaxFiles` (default 120) | oldest deleted first |
| Hot tier exceeds `hotMaxFiles` (default 0 = unlimited) | oldest sinks (pinned untouched) |

"Read" is counted **per day**, not per hit — five matches in one day count once. The days you actually revisit float up on their own.

`pinMaxDays` is the heat expiry window, measured from the last read (`lastHit`), not from the day a day was pinned. Lifetime counts never keep a memory hot forever: after the window expires it has to be read again to regain heat. Only pinned entries with no recorded read time fall back to their pinned timestamp.

**Moving between tiers is a move, never a delete.** Content is untouched; only the directory changes.

---

## Install

```bash
dsh plugin --profile desktop add dsh-memory-tide
dsh plugin --profile desktop add github:XHszDHM/dsh-memory-tide
dsh plugin --profile desktop add link:D:/path/to/dsh-memory-tide
```

Restart DSH afterwards.

---

## Sharing the same memory with Coopanion

Tide memory can also be used by a **Coopanion** desktop companion through its [`cortico-world-tide`](https://github.com/XHszDHM/cortico-world-tide) world extension. The extension bundles the same plain-file engine, so both programs use **one format**. Point them at the same `memory` folder and DSH and Coopanion share one memory store: the same `MEMORY.md`, `TODO.md`, diary days and indexes, with no import, export or sync copy.

1. On the DSH side, use your workspace's usual `<workspace>/memory/` (or any existing tide memory folder).
2. Install `cortico-world-tide` in Coopanion and open Settings → Tide Memory → Memory folder. Pick that `memory` folder. Picking the workspace root above it also works when it already contains a tide memory `memory` folder; the extension enters it automatically.
3. Changes take effect on the next tool call. A diary entry written by Coopanion's `memory_add` is visible to DSH's next `memory_search` or `memory_read`, and updates to long-term notes made on the DSH side are visible to the companion. Both always see **the same files**.

Keep in mind:

- Each program serializes its own writes, but the two processes do **not** share a cross-process file lock. Ordinary reads and writes can be interleaved; do not run `memory_tend` or rebuild the indexes in both programs at the same moment.
- DSH keeps its built-in daily rebalance. The Coopanion extension has no timer and only runs `memory_tend` when the companion calls it.
- Neither extension ships an extra server or cloud sync. Once memory is read through a tool, that content is handled by the active model service like any other conversation content.

Want the companion to have its own separate memories instead? Pick a new empty folder in Coopanion; this workspace's `memory/` stays untouched.

---

## Seven tools

| Tool | Purpose |
| --- | --- |
| `memory_search` | find things; hot tier by default, `scope: "all"` includes cold |
| `memory_read` | read a whole day (defaults to today) |
| `memory_add` | append a section to a day |
| `memory_index` | rebuild both indexes |
| `memory_lint` | check for untimed sections, duplicates, empty sections, dead pointers, stale indexes |
| `memory_tend` | rebalance tiers (`dryRun: true` to preview) |
| `memory_stats` | see current shape |

---

## Run the rebalance daily

Hand it to a scheduled task:

```
Run memory_tend once a day. If anything moved, note it in today's diary.
```

---

## Config

Defaults are written to `memory/.tide.json` on first use:

```json
{
  "hotKeepDays": 7,
  "promoteHits": 3,
  "coldPromoteHits": 5,
  "pinMaxDays": 90,
  "coldMaxFiles": 120,
  "hotMaxFiles": 0,
  "sectionWarn": 30,
  "searchLimit": 8,
  "searchContext": 3
}
```

---

## For the agent

The package ships [`SKILL.md`](./SKILL.md) — when to use which tool, the three steps for digging up an old memory, and which tier each kind of note belongs in. Paste it into `AGENTS.md` or your system prompt.

---

## Existing flat memory

If `memory/` still holds bare `YYYY-MM-DD.md` files, the first `memory_tend` moves them into `archive/hot/` untouched.

---

## License

MIT
