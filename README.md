# Milestone Escrow — Cross-Border Freelance Payments on Stellar

**Stellar Hacks: Full Orbit submission (testnet MVP)**

Cross-border freelancers deliver first and hope to get paid weeks later — or
never. Clients, symmetrically, fear paying upfront for work that never
arrives. Milestone Escrow removes both risks: the client locks the payment
on Stellar **before** work starts, the freelancer claims it after an
approval window, and the client reclaims it if the deadline passes
unclaimed. No intermediary, no chargebacks, settlement in ~5 seconds for a
fraction of a cent.

![Claimed escrow in the demo UI](docs/screenshot-claimed.png)

## Who it's for

Independent contractors paid across borders — video localizers, designers,
developers, translators — and the small teams that hire them. The demo
milestone ("Ep.12 localized video") is drawn from a real workflow: a
Canadian team paying a freelancer in China per delivered episode, where
today the freelancer simply waits and hopes the next assignment (and
payment) comes.

## How it works

Built entirely on Stellar's native **Claimable Balances** — no smart
contract required. Locking a payment creates one claimable balance with two
claimants and time-based predicates:

| Party | Predicate | Meaning |
|---|---|---|
| Freelancer | `AND(NOT(before t+approvalDelay), before t+reclaimDeadline)` | Can claim only inside the approval window: after the client's review period, before the deadline |
| Client | `NOT(before t+reclaimDeadline)` | Can reclaim only after the deadline, if never claimed |

Neither party can move the funds outside these windows, and the rules are
enforced by the Stellar protocol itself — there is no escrow agent to trust,
pay, or wait for.

Flow:

1. **Client locks payment** for a milestone (title, amount, approval delay,
   reclaim deadline). Presets: *Demo* (claim in 1 min) and *Realistic*
   (claim in 3 days, reclaim after 14 days), or custom.
2. **Freelancer delivers**, waits out the approval window, and claims the
   full amount in one transaction.
3. **Or the deadline passes** unclaimed — the freelancer's window closes
   and the client reclaims everything.

## Run it

```bash
npm install
npm start          # builds the browser bundle, serves http://localhost:8080
```

Then click **Generate & fund demo accounts** (Friendbot funds a client and a
freelancer with 10,000 testnet XLM each), lock a milestone, wait for the
claim window, and claim. Keys are generated in the browser and stored only
in `localStorage`. **Testnet only — never reuse demo keys on mainnet.**

Tests (real testnet transactions, no mocks):

```bash
npm test               # fund → escrow → wait → claim, asserts balance delta
npm run test:reclaim   # fund → escrow → deadline passes → client reclaims
node scripts/ui-test.mjs   # full browser flow (needs a local server + Chromium)
```

## Testnet evidence

All runs below executed 2026-12-16 against Horizon testnet
(`https://horizon-testnet.stellar.org`).

**Escrow → claim** (25 XLM, 20 s approval delay):

- Client `GDHDPFOLLFSP5QKM2O4EB2LIQQBYVYV4VRIQJA4MZCT75TRUO63NW4FK`
- Freelancer `GDGIXGZVWRRWGO4MBCMVXE6DEBZDHPFRK5M3WDYDR64OF6K7WCCAWWYK`
- Lock tx: [`3d26892e…b49f3`](https://stellar.expert/explorer/testnet/tx/3d26892e2ad8eabede6464b13428cd9edc7d258008d12ad0b46bd4a9e12b49f3)
- Claim tx: [`28c831f3…c546`](https://stellar.expert/explorer/testnet/tx/28c831f39e7f0377c959b14a4c433cc36c85af9ba7684c4850b86554aabcc546)
- Freelancer balance: 10,000 → 10,024.99999 XLM (25 minus claim fee)
- Claimable balance ID: `00000000a155677077b64f5f62e9321eefe426005d4068e1c54795e50f0dc8f5e4d867c0`

**Escrow → reclaim** (10 XLM, freelancer never claims):

- Lock tx: [`fbe0ea77…1739`](https://stellar.expert/explorer/testnet/tx/fbe0ea77c63586d27a3c5b9b663f3b6f57bbfe0b8eb407a06614b9ddf96a1739)
- Reclaim tx: [`50ef9d78…410c`](https://stellar.expert/explorer/testnet/tx/50ef9d7864b8452fb4aaebf94d58fa421bb1917cfea0941f1b330b567826410c)
- Client balance restored: 9,989.99999 → 9,999.99998 XLM

**Full UI flow** (headless Chromium driving the actual page, 100 XLM):

- Lock tx: [`ce09c9db…9450`](https://stellar.expert/explorer/testnet/tx/ce09c9db1b8eb463ebcfe573f5530b6c9b39c0345fa6f964368de679a8b99450)
- Claim tx: [`15c7589d…8131`](https://stellar.expert/explorer/testnet/tx/15c7589d7d514f74bcca9150d614faaf9be8ca614572808086ea90a4588c8131)
- Screenshots: [`docs/screenshot-locked.png`](docs/screenshot-locked.png),
  [`docs/screenshot-claimed.png`](docs/screenshot-claimed.png)

## Architecture

```
src/escrow.js    Core library (shared by browser + Node tests):
                 createFundedAccount, createEscrow, claimEscrow,
                 listClaimableBalances, describePredicate.
                 Resilient submit: on network error, verifies by tx
                 hash before resubmitting (no duplicates).
src/app.js       Single-page UI logic (vanilla JS, bundled with esbuild).
public/          index.html + bundled app. No framework, no backend —
                 the browser talks directly to Horizon testnet.
server.js        Zero-dependency static file server.
scripts/         e2e-test.mjs, reclaim-test.mjs, ui-test.mjs.
```

Stack: `@stellar/stellar-sdk`, Horizon testnet, Friendbot. The escrow
registry (titles, parties, tx hashes) is kept in `localStorage`; the
authoritative state — balances and claim windows — is always read back
from Horizon, and claim/reclaim buttons unlock exactly when the on-chain
predicate evaluates true.

## Judging criteria mapping

- **Working product (30)** — End-to-end on testnet today: one-click demo
  accounts, lock, claim, and reclaim all execute as real transactions
  (evidence above). Judges can run the whole flow in ~2 minutes with the
  demo preset.
- **Innovation (25)** — Uses Claimable Balance predicates as a two-sided
  escrow protocol (approval window + reclaim deadline) instead of a
  smart contract or a trusted intermediary. The approval-delay predicate
  is the key twist: it gives the client a review window while making
  payment *guaranteed*, not discretionary.
- **Market fit (25)** — Built from a real cross-border freelance payment
  pain: per-episode localization work paid from Canada to China, where
  "deliver first, hope for payment" is the status quo. Stellar's low fees
  and fast finality fit small, frequent milestone payments; USDC on
  Stellar is the obvious production asset.
- **Code quality (20)** — Small, shared core library used by both UI and
  tests; three automated tests hitting real testnet (claim path, reclaim
  path, full browser flow); resilient transaction submission; no backend
  to operate.

## Roadmap / limitations

- **Asset**: demo uses native XLM; production would use USDC (trustline +
  anchor off-ramp) so amounts are stable.
- **Disputes**: predicates are purely time-based. A production version
  would add an optional third claimant (arbiter) or a Soroban contract for
  delivery-proof / partial-release milestones.
- **Identity & UX**: demo keys in `localStorage` (testnet only). Production
  would integrate Freighter / SEP-10 wallet auth and email notifications
  when windows open.
- **Metadata**: milestone titles ride in the tx memo (28 bytes); a real
  product would store deliverable specs off-chain, hashed on-chain.

## License

MIT
