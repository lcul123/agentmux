# AGENTMUX

A terminal editor for orchestrating capable software agents. Missions own outcomes. They plan, verify, and spawn sub-agents. You see the decisions, guardrails, and progress — not a queue of diffs.

## Run

```bash
npm install
npm run dev
```

`npm test` covers the chord parser, the fleet tree, the Cloud Agents normalizer, the bot bridge, and all five drills. `npm run build` typechecks and emits a static bundle.

`?` opens the cheatsheet. `:drill` starts a scenario. `:freeplay` returns to the sandbox. `Space` jumps to the next decision anywhere in the tree. `:mode sim` is the simulator. `:mode live` is the real fleet. `R` or `:refresh` syncs live data.

## Simulator

The default world, until a `CURSOR_API_KEY` is configured, is the simulator. `:drill 1` through `:drill 5` are unchanged. `:pace slow|normal|chaos|pause` only affects simulated agents.

## Live Cloud Agents

`npm run dev` serves the UI and the API proxy together. The proxy is the only thing that talks to `https://api.cursor.com`. Copy `.env.example` to `.env.local`:

```bash
CURSOR_API_KEY=your_key
# optional fallback, not the way you pick a repo
# AGENTMUX_DEFAULT_REPO=https://github.com/you/repo
# optional, only for :repo new
# GITHUB_TOKEN=github_pat_...
```

Create the Cursor key in Cursor / Grok Dashboard → API Keys. Restart `npm run dev`. If the key is set, the app opens in `[LIVE]`. If it is not, `:mode live` shows the setup note and still loads bridged bots.

The proxy uses the Cloud Agents API v1 with Basic auth (`-u KEY:`):

| AGENTMUX | Cursor API |
| --- | --- |
| `GET /api/live/fleet` | `GET /v1/projects`, `GET /v1/projects/{id}/agents`, `GET /v1/agents` |
| `GET /api/live/agents/:id/runs` | `GET /v1/agents/{id}`, `GET /v1/agents/{id}/runs`, and `GET /v0/agents/{id}/conversation` when that history is available |
| `GET /api/live/agents/:id/stream` | `GET /v1/agents/{id}/stream` (SSE). The UI polls every 5s while something is running if the stream is unavailable |
| `GET /api/live/repos` | Cached `GET /v0/repositories`. `:repos refresh` re-pulls it, at most 5/min and 30/hr |
| `POST /api/github/repos` | `POST https://api.github.com/user/repos` with `GITHUB_TOKEN` and `auto_init: true` |
| `POST /api/live/agents` | `POST /v1/agents` with `prompt.text` and optional `repos[]` (`url`, `startingRef` or `prUrl`), `workOnCurrentBranch`, `autoCreatePR` |
| `POST /api/live/agents/:id/runs` | `POST /v1/agents/{id}/runs`. `r` sends `delivery: "steer"`. A follow-up to an active agent steers; an idle agent gets a new run |
| `POST /api/live/agents/:id/cancel` | `POST /v1/agents/{id}/runs/{runId}/cancel` |
| `POST /api/live/agents/:id/archive` | `POST /v1/agents/{id}/archive` |
| `POST /api/live/projects/:id/chat` | `POST /v1/projects/{id}/chats` with `conversationKey: "agentmux"` |

A launch picks a repository in this order: an inline target, a repo pinned with `Ctrl-r`, the focused agent's repo and branch, the last launch, then `AGENTMUX_DEFAULT_REPO` if you set one, then no repo. Omitting `repos` starts a no-repo agent.

```
:mission haul-tix@feature/login +pr add rate limiting
:mission lcul123/agentmux fix the tic tac toe AI
:mission none build a tic tac toe game
:mission haul-tix#482 +here review the failing checkout
```

`+here` sends `workOnCurrentBranch`. `+pr` sends `autoCreatePR`. `gr` cycles the fleet grouping through mission, repo › branch, and a flat list. Two running agents on the same repo and branch with `+here` show `collision`.

`:repos refresh` loads the GitHub repos the Cursor connection can reach and caches them in `.agentmux/`. If that list is loaded and the target is missing, the launch stops before the API call. A 400 that says the SCM integration cannot access the repo points at [GitHub installation settings](https://github.com/settings/installations). Setting the Cursor app to All repositories makes new repos work without another grant.

`:repo new <name> [--private|--public] [--launch <prompt>]` creates the repo with a README so `main` exists. Without `GITHUB_TOKEN` it shows the setup guide. A token you can create cannot add the repo to the Cursor GitHub App: `GET /user/installations` only accepts a GitHub App user-access token, which only that app can issue, so the grant stays a manual step.

The focused agent's output stays in the center pane. Assistant text streams in as markdown. Tool calls stay on one line until `za` or Enter expands them. `j`/`k` move a line, `Ctrl-d`/`Ctrl-u` page, and `gg`/`G` jump to the top or the live tail. The tail follows new text until you scroll up. `[r` and `]r` move between runs. When a run finishes, the pane shows the final summary, duration, pushed branch, pull request, and artifacts. Images preview inline. `go` opens the focused artifact or pull request. `gO` opens the agent on cursor.com. `yb` copies `git fetch && git checkout <branch>`. The stream resumes after a reload with `Last-Event-ID`. If Cursor's stream retention has expired, the pane falls back to the run's `result` text. Only the focused agent keeps a stream open.

`fm` opens `:spawn` with the same syntax. A failed launch stays on the statusline as `live <status> <code> <message>` and does not add a local placeholder. If a placeholder is already focused, `i` and Enter launch it with that text as the first prompt and bind the returned agent id. `i`, `a`, `o`, `r`, `pp`, `ba`, and `bs` send real follow-ups, steers, or project chats. `x` cancels the latest run. `X` archives the agent. `z1` / `z2` / `z3` are the latest summary, run history plus conversation, and the raw API record. Failures show the HTTP status and the API `error.code` / `error.message` on the statusline.

## Grok Bot Webhook Bridge

Register a bot, then post events. If `AGENTMUX_BRIDGE_SECRET` is set, those two calls need `Authorization: Bearer <secret>`.

```bash
curl -X POST http://127.0.0.1:5173/api/bridge/bots \
  -H 'Content-Type: application/json' \
  -d '{"id":"review-bot","name":"review-bot","webhookUrl":"https://example.com/grok-bot","secret":"bot-secret"}'

curl -X POST http://127.0.0.1:5173/api/bridge/events \
  -H 'Content-Type: application/json' \
  -d '{
    "botId": "review-bot",
    "botName": "review-bot",
    "phase": "DECISION",
    "progress": 40,
    "summary": "Need a call on the rollout",
    "signal": "Two release paths",
    "decision": {
      "prompt": "Which rollout?",
      "options": [
        { "key": "1", "title": "Flag", "detail": "Ship behind a flag", "recommended": true },
        { "key": "2", "title": "Direct", "detail": "Ship to everyone" }
      ]
    },
    "subAgents": [
      { "botId": "style", "botName": "style", "phase": "EXECUTING", "summary": "Reading the change" }
    ]
  }'
```

`:mode live` then `R`. The bot appears in the fleet. `i`, `r`, and `1`/`2`/`3` POST this JSON to `webhookUrl`:

```json
{ "botId": "review-bot", "action": "steer", "text": "narrow the rollout" }
```

`action` is `direct`, `steer`, `broadcast`, or `decide` (`decide` also sends `option`). If the bot was registered with `secret`, the proxy sends `Authorization: Bearer <secret>`. State is stored in `.agentmux/bridge-state.json`.

## Layout

- **Fleet** — a tree of missions and the sub-agents they spawn. `├─` / `└─` mark children. `zo` / `zc` / `za` fold a mission. A `◆` means a human decision is open.
- **Stream** — the focused node at the current zoom, under a mission header: breadcrumb, goal, progress, autonomy, and live guardrails. Parents also show a one-line strip for each child.
- **Drawer** — Fleet Pulse, registers, and telemetry. `z` (pause) or `gt` cycles it.
- **Which-key** — follow-ups for `g`, `m`, `z`, `y`, `p`, `f`, `b`, `[`, and `]`.

Zoom is vim-shaped: `z1` signal, `z2` reasoning, `z3` trace. `zr` zooms in. `zm` zooms out.

## Language

| Keys | Action |
| --- | --- |
| `J` `K`, `H` `L` | Move through the visible fleet tree |
| `j` `k` | Next / previous line of the output |
| `Ctrl-d` `Ctrl-u` | Page the output |
| `gg` `G` | Top of the output / live tail |
| `[r` `]r` | Previous / next run |
| `za` `Enter` | Expand or fold the focused tool call. Otherwise `za` folds sub-agents and Enter takes the recommended decision |
| `go` | Open the focused artifact, or the pull request / branch |
| `gO` | Open the agent on cursor.com |
| `yb` | Copy `git fetch && git checkout <branch>` |
| `1`–`9` | Jump to that top-level mission, unless a decision card is focused |
| `gp` `gc` | Parent / first child |
| `zo` `zc` | Expand or collapse sub-agents |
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
| `gr` | Cycle fleet grouping: mission, repo, flat |
| `Ctrl-r` | Repo picker. In the command line it inserts the target |
| `ba` `bs` | Broadcast to every mission, or to this mission and its sub-agents |
| `c` | Quote a signal and challenge it |
| `x` `X` | Pause, or archive. In live mode, cancel the latest run, or archive the agent |
| `R` | Refresh the live fleet |
| `.` `u` | Repeat, undo |
| `]`e `[`e | Step through the fleet pulse and land on that agent |

In compose, `Tab` completes `@agent`, `#mission`, and `^constraint`.

## Commands

`:mission [repo[@branch|#pr]] [+here] [+pr] <prompt>` · `:spawn` uses the same target syntax · `:group repo|mission|none` · `:repos [refresh]` · `:repo new <name> [--private|--public] [--launch <prompt>]` · `:mode live|sim` · `:refresh` · `:broadcast <msg>` · `:pause` · `:pace slow|normal|chaos|pause` · `:zoom 1|2|3` · `:drill [1-5]` · `:freeplay` · `:reset` · `:help` · `:notes` · `:summary`

## Drills

1. **Decision Triage** — `Space` across open calls. Pick with `1`/`2`/`3` or `yd`. Reject one with `n`.
2. **Tree and zoom** — `zo`, `gc`, `zr` on the drifting sub-agent, `r`, `gp`.
3. **Guardrails** — `ga` propagates to children, `ma` changes autonomy, `mp` pauses a background branch.
4. **Routing** — `Y` a contract, jump missions, `pp`, `bs`.
5. **Fleet flow** — a timed pass while agents spawn and a live escalation arrives.

## Code

`src/keymap/bindings.ts` is the keymap. `src/keymap/engine.ts` parses chords. `src/state/reduce.ts` applies them. `src/sim/` is the fleet. `src/drills/logic.ts` scores the drills.
