---
name: projet3-voting-dapp
description: "Alyra Projet 3, clone-factory voting dApp, build + design + README DONE, live on Vercel; remaining: Départage live-verify, demo video, course-repo resync. Submitted with the project alongside [[projet3-journal]]."
metadata:
  node_type: memory
  type: project
  originSessionId: TBD
---

Course framing: Projet 3 is meant to be built WITH AI: the graded point is
mastery of coding agents, not solo hand-coding. sunnywlad frames it as « un
exercice d'orchestration » ; delegated concepts are logged as to-review in
[[solidity-syntax-seen]], never as learned. Don't default to teaching mode on
this project.

## Repo
Public portfolio repo github.com/sunnywlad/the-voting-dapp, working copy
`~/code/sunnywlad/the-voting-dapp` (extracted by `git subtree split`; Vercel
rejects serverless paths containing spaces). The course repo keeps a snapshot;
resync it before the Alyra submission.

## Status (2026-07-16)
DONE: hardened contracts + factory (Sepolia, verified), event-DB front, log
pagination, full design pass, production live at
https://the-voting-dapp.vercel.app (commit `9dbcda8`), README rewritten
(concise, parts 1-3 + config, journal and memory content folded in).

## Grading grid (6 points, per-student row: Prénom/Nom/GitHub)
- /1 : au moins une transaction possible
- /1 : toutes les transactions possibles
- /1 : affichage conditionnel (role/phase)
- /1 : affichage travaillé
- /1 : modification du smart contract (sécu et natspec)
- /1 : usage de l'IA (présentation dans le README)

## Architecture (current state; details live in the README and the code)
- Contracts: `Voting` hardened (incremental winner, tie-break rounds
  MAX_ROUNDS=3 then owner `resolveTie`, custom errors, packed slots,
  `requestRegistration` ≤140 bytes, enriched events, hand-rolled immutable
  ownership, clone-safe `initialize`) + `VotingFactory` (permissionless,
  EIP-1167 clones, atomic clone+initialize, `isFromFactory` phishing guard).
- Front: pure event-DB (no backend, no localStorage); `getLogsChunked`
  (≤10k-block chunks, strictly sequential; Infura <2 getLogs/s); « Mes
  votes » by topic scan + mandatory `isFromFactory` sieve; date search via
  `/api/block-by-date` (server-side Etherscan key); no keyword search
  (subject not indexed).
- Env (declared in Vercel): `NEXT_PUBLIC_RPC_URL` (Infura, origin allowlist),
  `ETHERSCAN_API_KEY` (server-side only), `NEXT_PUBLIC_PROJECT_ID`.

## Locked design conventions (load-bearing only)
- Two type roles, never crossed: `SectionLabel` small caps for labels, Kanit
  for information; a label never changes appearance. Libre Baskerville carries
  everything; Ethereal only in the wordmark (demo cut, 56 glyphs, no
  accents/digits → hero in English). Light theme only.
- Scene colors live in `src/lib/palette.ts`, NEVER a CSS variable: Lightning
  CSS prunes custom properties no CSS rule uses, and JSX/SVG attributes are
  invisible to it.
- Menu grammar: horizontal `SectionMenu` under the bandeau + single-section
  right column; action entry leads (Déposer/Voter); active entry = cyan
  underline, never a changed label; `panel` prop strips card headers.
- Action idiom: Baskerville text + right triangle, never a filled `<Button>`;
  triangle BEFORE the text for a phase transition, AFTER for data entry.
- Globe: motion constants verbatim, never re-tuned; the winner is READ
  (`winningProposalID`), never computed from max votes (`resolveTie`);
  decorative Home mode strictly guarded, deterministic synthetic data (a
  `Math.random()` in render breaks hydration).
- Scroll: a vertical scroll container must be BLOCK flow, not a flex column
  (flex hides children overflow from `scrollHeight`); `main`'s height stays
  accorded to the body's fixed-footer padding (`pb-24` ↔ `6rem`).
- Site rule (his): little information by default, animation up front.

## Orchestration model
Fable 5 orchestrates (writes no code except trivial inline fixes it takes
responsibility for), one Sonnet dispatch per phase, re-reads the diff itself,
re-runs the verification (tsc / compile), stops for his go-ahead. Design
discussed BEFORE any dispatch (his `dsy!`); his arbitrations go to
[[projet3-journal]]. ~25 dispatches total; this pattern IS the graded
AI-usage evidence.

Dispatch template (hard-won guardrails baked in):

```
You are implementing <phase> of an Alyra voting dApp. Work ONLY inside <dir>.
Read AGENTS.md at the repo root first (installed Next.js may differ from
training data; docs in node_modules/next/dist/docs/).

CURRENT STATE (verified, do not redo): <files, what is DONE, "tsc clean,
must stay clean">.

DELIVERABLE: <exact files + behavior>.

THE TRAPS (pass verbatim, they are load-bearing): <…>. Verify API names
against the INSTALLED packages in node_modules, never from memory.

CONSTRAINTS:
- `npx tsc --noEmit` (front) / `npx hardhat compile` (back) clean before
  reporting.
- Do NOT run npm install/ci/build/dev and NO git commands. Report missing
  packages instead: 8 GB RAM machine, agent-run installs have frozen WSL2.
  Heavy installs run in sunnywlad's own terminal.
- Do NOT touch <protected files>.

REPORT BACK: files touched, each design decision made and why, where each
claim was verified, and the check result.
```

Orchestrator-side rules:
- Re-read the diff and re-run the check after EVERY dispatch.
- His `!`-commands have silently failed; verify a command ran (lockfile
  mtime, npm debug log) before re-theorising a bug.
- Never git add/commit outside the Projet3 folder when in the course repo.
- Never count on resuming a subagent (SendMessage has failed with "No
  transcript found"); full brief upfront, fresh agent for corrections.
- Heavy installs in his terminal, never in an agent (8 GB machine).

## Reusable traps
- viem returns `log.address` raw (lowercase) but checksums ABI-decoded
  `log.args.*` → normalize with `getAddress` at entry; Map/Set keys always
  lowercased.
- Hot reload detaches: identical DOM measurements after an edit = stale
  server, not a wrong formula; `tsc` first, then `rm -rf .next` if the error
  survives.
- Reown `<appkit-button>` lives in a Shadow DOM: style only via
  `createAppKit` themeVariables; a border needs a wrapper div.
- A file at the repo root (fonts) works in local dev and silently vanishes in
  Vercel prod (Root Directory = `frontend`).
