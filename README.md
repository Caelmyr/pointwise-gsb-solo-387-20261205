# Tide Signal

An original turn-based harbor puzzle. Start `python3 -m http.server 21387 --bind 127.0.0.1` in this directory and open `http://127.0.0.1:21387/`.

Dispatch ivory, ember, mint and coral. Every beat a player can change one switch permanently or keep all switches where they are. Active pulses all follow their currently selected outgoing edge at once. More than one arrival at the same station on the same beat causes a collision. Each pulse has a destination and a deadline. Gates additionally accept only their displayed phases. A successful run delivers all four pulses. Undo and restart work on the single original puzzle. The current move sequence is saved locally and replayed on reload.

This repository contains one original level, a pure deterministic state engine, and an entirely local page. Colors, route diagram, level and code were made for this game. There are no third-party assets.

Run `node --test --test-reporter=tap` to check the harbor, switches, arrivals, receiving logic, replay and local save history.
