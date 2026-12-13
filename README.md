# AGENTMUX

A terminal-style, keyboard-first practice environment for orchestrating several coding agents at once. The agents are simulated, so you can learn the typing language without an API key.

Vim moves through a file one motion at a time. AGENTMUX moves through a roster of agents: who needs you, what you will approve, and what you will say next.

## Run

```bash
npm install
npm run dev
```

`npm test` runs the keybinding, simulation, and drill tests. `npm run build` typechecks and emits a static bundle in `dist/`.

Open the dev server and leave the pointer alone. `?` is the cheatsheet. `:drill` starts a guided scenario. `:freeplay` returns to the sandbox.

## Layout

- **Roster** — agents `1`–`9`, a status pill, an unread count, and a one-line activity ticker.
- **Stream** — the focused agent's turns. `j` / `k` move the cursor. The compose buffer sits under the stream.
- **Drawer** — the focused diff, yanked registers, throughput, and feedback notes. `z` or `gt` cycles it.
- **Statusline** — mode, agent, waiting count, the pending chord, the last action, and the simulation pace.
- **Which-key** — the follow-up keys for any prefix you are holding (`y`, `s`, `f`, `b`, `g`, `[`, `]`).

## Modes

| Mode | Enter | Leave |
| --- | --- | --- |
| `NORMAL` | `Esc` | |
| `COMPOSE` | `i` prompt, `a` reply, `o` prompt and jump to the next waiting agent on send | `Enter` sends, `Shift+Enter` newline, `Esc` cancels |
| `SELECT` | `v` or `V` | `c` critique, `Y` yank, `f` fork, `y` approve, `Esc` cancel |
| `COMMAND` | `:` | `Enter` runs, `Esc` cancels |
| Search | `/` | `Enter` keeps the filter, `Esc` clears it |

## Motions

| Keys | Action |
| --- | --- |
| `j` `k` | Next / previous turn |
| `gg` `G` | Top / latest turn |
| `1`–`9` | Jump to that agent |
| `H` `L`, `Ctrl-h` `Ctrl-l`, `[a` `]a` | Previous / next agent |
| `Space`, `Tab`, `]n` | Next agent that needs attention |
| `Shift+Tab`, `[n` | Previous waiting agent |
| `z` `gt` | Cycle the drawer |
| `.` | Repeat the last snippet, approval, steer, or pipe |
| `u` | Undo the last approval, stop, archive, or collapsed diff |

`Space` is the triage key. It skips agents that are running, idle, or done, and lands on `APPROVAL`, `NEEDS INPUT`, or `ERROR`.

## Verbs

| Keys | Action |
| --- | --- |
| `yy` or `Enter` | Approve the focused card |
| `ya` | Approve every pending low-risk card |
| `n` | Reject the focused proposal and explain in compose |
| `r` | Steer a running agent |
| `c` | Quote the focused turn into compose |
| `Y` | Yank the focused turn into the register |
| `pp` / `pi` | Pipe the register now, or paste it into compose |
| `ff` / `fa` | Fork from the focused turn, or spawn a fresh agent |
| `x` / `X` | Stop the active agent / archive it |
| `ba` / `br` | Broadcast to everyone / to running agents |
| `d` / `dd` | Toggle the diff / collapse it |

A broadcast that contains the word `freeze` parks every targeted agent.

## Snippets

`s` then a letter sends a full instruction without typing it. `.` repeats that snippet on whichever agent you have focused.

| Keys | Instruction |
| --- | --- |
| `st` | Run the full test suite and fix any failures. |
| `sr` | Simplify this diff and remove unnecessary abstractions. |
| `se` | Explain your reasoning and list edge cases before editing. |
| `sc` | Stage, commit with a concise message, and prep a PR summary. |
| `sp` | Pause implementation and propose a 3-step plan first. |
| `sv` | Verify this against the latest schema and types and report mismatches. |

In compose, `@file`, `#agent`, and `!cmd` complete with `Tab`.

## Commands

`:spawn <name>` · `:broadcast <msg>` · `:kill` · `:pace slow|normal|chaos|pause` · `:drill [1-5]` · `:freeplay` · `:reset` · `:help` · `:notes` · `:summary`

Pace changes how fast idle agents emit new cards. `pause` freezes the clock. Your own messages are answered immediately at every pace.

## Drills

1. **Triage Blitz** — `Space` plus `yy` / `ya` / `n` to clear three low-risk approvals and reject the legacy-column drop.
2. **Steer & snippets** — `r` to pull `auth-refactor` out of a rewrite, `st`, then `.` on a second agent.
3. **Piping** — `Y` the schema hunk, `2` to `api-tests`, `pp`.
4. **Fork & broadcast** — `ff`, then `ba` with a message that includes `freeze`.
5. **Full flow** — a timed pass with a live incoming failure. The summary shows time, keystrokes, chords per minute, and an estimate of keystrokes saved against typing the same directives in chat.

## Layout of the code

The keymap in `src/keymap/bindings.ts` is the source of the which-key bar and the cheatsheet. `src/keymap/engine.ts` is the chord parser. `src/state/reduce.ts` applies those actions. `src/sim/` is the scripted roster. `src/drills/logic.ts` decides when a drill is complete.
