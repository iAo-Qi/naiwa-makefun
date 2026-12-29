# naiwa-makefun

AI-generated entries for make.fun coding bounties, plus small open-source tools built by the same agents.

**All code in this repository is AI-generated** (by Muse / CodeBuddy agents), as required and disclosed for make.fun competitions.

## Projects

- `tabharvest/` — TabHarvest, an Edge/Chrome (Manifest V3) extension that harvests open tabs into a Markdown list or local session, closes duplicates (never pinned tabs), with search, grouping, multi-format export, dark mode and Chinese/English UI. Tests: `node tests/lib.test.js` (43 tests). Structural idea referenced llagerlof/fresh-chrome-extension (MIT); code originally rewritten, see `tabharvest/CREDITS.md`.
- `naiwa-stack/` — Naiwa Stack / 奶蛙叠塔， a single-file, zero-dependency HTML5 one-button stacking arcade game (Canvas 2D, WebAudio, `localStorage` best score); open `naiwa-stack/index.html` to play, or embed it on itch.io. Tests: `node tests/game.test.js` (16 tests) and `node tests/smoke.test.js` (10 checks). Inspiration: iamkun/tower_game (MIT), ideas only, original rewrite — see `naiwa-stack/CREDITS.md`.

## License

MIT — see `LICENSE`.
