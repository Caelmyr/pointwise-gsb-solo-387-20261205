# Tide Signal

An original turn-based harbor puzzle. Start `python3 -m http.server 21387 --bind 127.0.0.1` in this directory and open `http://127.0.0.1:21387/`.

Dispatch ivory, ember, mint and coral. Every beat a player can change one switch permanently or keep all switches where they are. Active pulses all follow their currently selected outgoing edge at once. More than one arrival at the same station on the same beat causes a collision. Each pulse has a destination and a deadline. Gates additionally accept only their displayed phases. A successful run delivers all four pulses. Undo and restart work on the single original puzzle. The current move sequence is saved locally and replayed on reload.

All four pulses share one junction set, so the schedule planner searches whole-harbor beats from the exact live position — it never solves a pulse route on its own. It offers two shifts:

- **Daily shift** — deliver everything with as few switch flips as possible, then the earliest finish.
- **Combined shift** — ivory and ember must actually be received on the same beat; only then are switch count and finish beat compared. If they were already delivered on separate beats, the planner says this run cannot be combined.

Each plan shows the full beat-by-beat preview: which switch (if any) is flipped, where every pulse stands, which gate would really receive it and which tide phases that gate needs. Previewing never writes to the game. **Adopt** commits the schedule's moves to the same live history as manual flips; a partial adoption keeps only the previewed beats that were actually committed, and a reload replays just those. Any manual flip, undo or restart recomputes and invalidates older plans. When no legal continuation exists, the planner reports the actual beat and cause (collision, wrong gate, closed phase, missed deadline) and leaves the current harbor untouched.

This repository contains one original level, a pure deterministic state engine, and an entirely local page. Colors, route diagram, level and code were made for this game. There are no third-party assets.

Run `node --test --test-reporter=tap` to check the harbor, switches, arrivals, receiving logic, replay, local save history and the daily/combined schedule planner.
