# AGENTMUX

A terminal editor for orchestrating capable software agents. Missions own outcomes. They plan, verify, and spawn sub-agents. You see the decisions, guardrails, and progress — not a queue of diffs.

## Run

```bash
npm install
npm run dev
```

`npm test` covers the chord parser, the fleet tree, constraint inheritance, and all five drills. `npm run build` typechecks and emits a static bundle.

`?` opens the cheatsheet. `:drill` starts a scenario. `:freeplay` returns to the sandbox. `Space` jumps to the next decision anywhere in the tree.

## Layout

- **Fleet** — a tree of missions and the sub-agents they spawn. `├─` / `└─` mark children. `zo` / `zc` / `za` fold a mission. A `◆` means a human decision is open.
- **Stream** — the focused node at the current zoom, under a mission header: breadcrumb, goal, progress, autonomy, and live guardrails. Parents also show a one-line strip for each child.
- **Drawer** — Fleet Pulse, registers, and telemetry. `z` (pause) or `gt` cycles it.
- **Which-key** — follow-ups for `g`, `m`, `z`, `y`, `p`, `f`, `b`, `[`, and `]`.

Zoom is vim-shaped: `z1` signal, `z2` reasoning, `z3` trace. `zr` zooms in. `zm` zooms out.

## Language

| Keys | Action |
| --- | --- |
| `j` `k` | Move through the stream at this zoom |
| `J` `K`, `H` `L` | Move through the visible fleet tree |
| `gg` `G` | Top / latest signal |
| `1`–`9` | Jump to that top-level mission, unless a decision card is focused |
| `gp` `gc` | Parent / first child |
| `zo` `zc` `za` | Expand, collapse, toggle sub-agents |
| `Space` `Tab` `]n` | Next decision, expanding a folded parent |
| `i` `a` `o` | Direct, respond to the card, or respond and jump to the next decision |
| `1` `2` `3` | Choose that option on the focused decision |
| `yd` `Enter` | Take the recommended option |
| `n` | Reject the menu and write your own direction |
| `r` | Steer work already in flight |
| `ga` | Add a guardrail. Sub-agents inherit it |
| `ma` `mp` `mP` `mh` | Cycle autonomy, pause, pause the subtree, cycle priority |
| `Y` `pp` `pi` | Yank a signal, pipe it, or paste it into compose |
| `ff` `fm` | Delegate a sub-agent, or open a new mission |
| `ba` `bs` | Broadcast to every mission, or to this mission and its sub-agents |
| `c` | Quote a signal and challenge it |
| `x` `X` | Pause, or archive |
| `.` `u` | Repeat, undo |
| `]`e `[`e | Step through the fleet pulse and land on that agent |

In compose, `Tab` completes `@agent`, `#mission`, and `^constraint`.

## Commands

`:mission <name>` · `:broadcast <msg>` · `:pause` · `:pace slow|normal|chaos|pause` · `:zoom 1|2|3` · `:drill [1-5]` · `:freeplay` · `:reset` · `:help` · `:notes` · `:summary`

## Drills

1. **Decision Triage** — `Space` across open calls. Pick with `1`/`2`/`3` or `yd`. Reject one with `n`.
2. **Tree and zoom** — `zo`, `gc`, `zr` on the drifting sub-agent, `r`, `gp`.
3. **Guardrails** — `ga` propagates to children, `ma` changes autonomy, `mp` pauses a background branch.
4. **Routing** — `Y` a contract, jump missions, `pp`, `bs`.
5. **Fleet flow** — a timed pass while agents spawn and a live escalation arrives.

## Code

`src/keymap/bindings.ts` is the keymap. `src/keymap/engine.ts` parses chords. `src/state/reduce.ts` applies them. `src/sim/` is the fleet. `src/drills/logic.ts` scores the drills.
