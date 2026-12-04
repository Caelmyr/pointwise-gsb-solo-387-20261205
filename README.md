# Tide Signal

An original turn-based harbor puzzle. Start `python3 -m http.server 21387 --bind 127.0.0.1 --directory .` in this directory and open `http://127.0.0.1:21387/`.

Dispatch ivory, ember, mint and coral across the harbor. Colors, route diagram, level and code were made for this game. There are no third-party assets; the page is entirely local.

Run `node --test --test-reporter=tap` to check the harbor, switches, arrivals, receiving logic, both class engines, schedule parsing, preview reports, adoption/replay restoration and local save history (46 tests).

## 普通班 (Normal class)

The original puzzle, unchanged: every beat a player can flip one switch immediately (or keep all switches), then all active pulses follow their currently selected outgoing edge at once. More than one arrival at the same station on the same beat causes a collision. Each pulse has a destination gate and a deadline; gates accept only their displayed tide phases (`G`/Nacre on phases 1–2, `S`/Sable on phases 0–2, each cycle three beats). Deliver all four pulses to win. Undo and restart replay the saved move list (`localStorage` key `tide-signal:v1`).

## 电锁练习班 (Electric-lock practice class)

A slower variant built on the **same harbor map, pulse routes, collision rules, receiving gates, tide phases and deadlines**. The only schedule difference: **coral departs at beat 6** (normal class still departs at beat 5). ivory/ember depart beat 1, mint beat 4; deadlines stay ivory/ember beat 8 and mint/coral beat 10.

### The single request lock

- There is **one request lock**, holding at most one lever request (`请求 J/K/L/M/N`). A command issued on beat *n* can first act on beat *n+1*.
- Each beat starts by servicing the previous unfinished request:
  - If a pulse is **already standing at the requested junction at beat start**, the lock waits. The pulse still travels along the switch's current branch (the lever is not thrown), and the beat records the wait reason and which cargo is at the junction. The request stays in the lock and is checked again next beat; a later new request never replaces it.
  - If the junction is empty at beat start, the **physical lever is thrown first**, and only then do all pulses move. A car arriving at the junction at the end of that beat cannot retroactively block the throw.
- After the old request is handled, the freed lock may accept this beat's new command. A new request while the lock is occupied is **refused for that beat** with a recorded reason; refused commands are never queued or executed later.
- `取消` (cancel) removes the old request **before** the beat's start check; that beat cannot also issue another instruction.
- Every beat the harbor still runs: pulses move, collide and are received exactly as in the normal engine.

### Manual beats and the instruction table

- **手动跑一拍**: pick `等` / `请求 <switch>` / `取消` in the practice panel and advance one beat. The lock card shows the stored request's original issue beat and every occupancy wait (tick + cargo); the beat report shows the four columns for the latest beat.
- **指令表逐拍预演**: paste or load a same-class instruction table — one instruction per line, or separated by `、 , ， ; ；` / newlines; leading `第 n 拍` labels are ignored. Vocabulary: `等` (wait), `请求 J` … `请求 N` (also `请求J`, `request J`, stored tokens `r:J`), `取消` (cancel). A JSON array of the same tokens is accepted too.
- The preview table has the four required columns per beat: **开头有车** (junction occupancy at the start of the lock check), **请求留存** (request retained / completed / accepted / rejected / canceled), **实际拨动** (the actual lever throw or why none happened), **接货** (gate receipts, collisions, closed phases, lateness).
- Preview is a draft. Select a row (or its radio) as the cutoff and press **采用到第 N 拍**; only adoption writes the prefix into the formal practice run.
- Editing the table after a preview invalidates it: the old preview cannot be adopted until a fresh preview is run.
- Undo and restart (and reopening the page) restore the electric lock and every switch position by **replaying the actually adopted command list** (`localStorage` key `tide-signal:practice:v1`), never by reverse-guessing history from the drawn branches. The active class is remembered under `tide-signal:class-mode`.

### Built-in acceptance tables

The three example buttons load the exact sequences from the task:

1. `等、请求 J、请求 L、等` — beat 3 ivory crosses J→L while J's request waits on ivory and L is refused busy; J is actually thrown on beat 4. Replacing beat 4 with `取消` leaves J untouched.
2. `等、请求 L、等、请求 J、等、等、请求 N、等、等、等` — beat 8 mint passes N on the original branch and is received at Sable while N's request (issued beat 7) waits on mint; N throws on beat 9; coral enters Nacre (G) on beat 10 and all four are delivered.
3. The same table with `请求 N` moved from beat 7 to beat 8 — N still throws on beat 9, but that request never passes through an occupancy wait. Adopting tables 2 and 3 through beat 8 and reopening shows the N request's different original issue beats (7 vs 8) in the lock card.

## Code layout

- `src/harbor.mjs` — the original map, switches, pulse specs and tide windows (unchanged).
- `engine.mjs`, `src/switches.mjs`, `src/arrivals.mjs`, `src/receiving.mjs`, `src/store.mjs` — the original normal-class engine and storage (unchanged behavior/key).
- `src/practice.mjs` — practice pulse schedule (coral beat 6), the single-request-lock beat semantics, replay and Chinese report labels.
- `src/schedule.mjs` — instruction-table parser and the canonical acceptance tables.
- `src/practice-store.mjs` — adopted-command persistence and class-mode memory.
- `src/preview-view.mjs` — the four-column preview table and column text builders.
- `app.mjs`, `index.html`, `style.css` — the local page with the 普通班 / 电锁练习班 tabs.
- `test/tide.test.mjs` — original puzzle tests; `test/practice.test.mjs` — practice lock, parser, adoption/reopen and the two acceptance scenarios.
