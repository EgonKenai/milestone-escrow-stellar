// Milestone Escrow core — Stellar testnet Claimable Balances.
// Shared by the browser UI and the Node end-to-end test.
import {
  Asset,
  Claimant,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";
export const NETWORK_PASSPHRASE = Networks.TESTNET;

export const server = new Horizon.Server(HORIZON_URL);

export function explorerTxUrl(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
export function explorerAccountUrl(address) {
  return `https://stellar.expert/explorer/testnet/account/${address}`;
}

/** Create a fresh testnet keypair and fund it via Friendbot. */
export async function createFundedAccount() {
  const keypair = Keypair.random();
  const res = await fetch(
    `${FRIENDBOT_URL}?addr=${encodeURIComponent(keypair.publicKey())}`,
  );
  if (!res.ok) throw new Error(`Friendbot funding failed: HTTP ${res.status}`);
  await res.json();
  return keypair;
}

export async function getXlmBalance(address) {
  const account = await server.loadAccount(address);
  const native = account.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

async function buildAndSubmit(sourceKeypair, operation, memoText) {
  const account = await server.loadAccount(sourceKeypair.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: "1000", // 0.0001 XLM — comfortably above testnet base fee
    networkPassphrase: NETWORK_PASSPHRASE,
  }).addOperation(operation);
  if (memoText) builder.addMemo(Memo.text(memoText.slice(0, 28)));
  const tx = builder.setTimeout(180).build();
  tx.sign(sourceKeypair);
  // Resilient submit: on a network error the tx may still have landed,
  // so verify by hash before resubmitting the same envelope.
  const hash = tx.hash().toString("hex");
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await server.submitTransaction(tx);
    } catch (err) {
      lastError = err;
      const status = err?.response?.status;
      if (status && status !== 504) throw err; // definitive rejection
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const landed = await server.transactions().transaction(hash).call();
        if (landed.successful) return { hash };
      } catch {
        /* not landed yet — retry submit */
      }
    }
  }
  throw lastError;
}

/**
 * Lock `amountXlm` in escrow.
 *
 * Predicates (relative to the ledger that creates the balance):
 *  - Freelancer: claimable after `approvalDelaySec`, and only before
 *    `reclaimAfterSec` (the approval window).
 *  - Client: reclaimable after `reclaimAfterSec` if the freelancer
 *    never claimed (missed deadline / undelivered work).
 *
 * Returns { hash, balanceId }.
 */
export async function createEscrow({
  clientKeypair,
  freelancerAddress,
  amountXlm,
  approvalDelaySec,
  reclaimAfterSec,
  title,
}) {
  if (!(reclaimAfterSec > approvalDelaySec)) {
    throw new Error("Reclaim deadline must be after the approval delay.");
  }
  const freelancerClaimant = new Claimant(
    freelancerAddress,
    Claimant.predicateAnd(
      Claimant.predicateNot(
        Claimant.predicateBeforeRelativeTime(String(approvalDelaySec)),
      ),
      Claimant.predicateBeforeRelativeTime(String(reclaimAfterSec)),
    ),
  );
  const clientClaimant = new Claimant(
    clientKeypair.publicKey(),
    Claimant.predicateNot(
      Claimant.predicateBeforeRelativeTime(String(reclaimAfterSec)),
    ),
  );

  const result = await buildAndSubmit(
    clientKeypair,
    Operation.createClaimableBalance({
      asset: Asset.native(),
      amount: String(amountXlm),
      claimants: [freelancerClaimant, clientClaimant],
    }),
    title || "milestone-escrow",
  );

  // Resolve the new balance id by listing the freelancer's claimable
  // balances sponsored by this client.
  const balances = await listClaimableBalances(freelancerAddress);
  const created = balances
    .filter(
      (b) =>
        b.sponsor === clientKeypair.publicKey() &&
        parseFloat(b.amount) === parseFloat(amountXlm),
    )
    .sort((a, b) => new Date(b.last_modified_time) - new Date(a.last_modified_time))[0];

  return { hash: result.hash, balanceId: created ? created.id : null };
}

/** All claimable balances where `address` is a claimant. */
export async function listClaimableBalances(address) {
  const page = await server
    .claimableBalances()
    .claimant(address)
    .limit(50)
    .order("desc")
    .call();
  return page.records;
}

/** Claim (or reclaim) a claimable balance. Returns { hash }. */
export async function claimEscrow({ claimantKeypair, balanceId }) {
  const result = await buildAndSubmit(
    claimantKeypair,
    Operation.claimClaimableBalance({ balanceId }),
  );
  return { hash: result.hash };
}

/**
 * Human-readable claim window for a Horizon claimable-balance record,
 * from the perspective of `address`. Horizon predicate JSON uses
 * abs_before (ISO) / abs_before_epoch / rel_before / and / or / not.
 */
export function describePredicate(record, address) {
  const claimant = record.claimants.find((c) => c.destination === address);
  if (!claimant) return { text: "not a claimant", claimableNow: false };
  const now = Date.now();
  const evalPred = (p) => {
    if (p === "unconditional" || p?.unconditional) return true;
    if (p.abs_before) return now < new Date(p.abs_before).getTime();
    if (p.abs_before_epoch) return now < Number(p.abs_before_epoch) * 1000;
    if (p.and) return p.and.every(evalPred);
    if (p.or) return p.or.some(evalPred);
    if (p.not) return !evalPred(p.not);
    return false;
  };
  const times = [];
  const collect = (p) => {
    if (!p || typeof p !== "object") return;
    if (p.abs_before) times.push(new Date(p.abs_before));
    else if (p.abs_before_epoch) times.push(new Date(Number(p.abs_before_epoch) * 1000));
    (p.and || p.or || []).forEach(collect);
    if (p.not) collect(p.not);
  };
  collect(claimant.predicate);
  const claimableNow = evalPred(claimant.predicate);
  const fmt = (d) => d.toLocaleString();
  let text;
  if (times.length === 2) {
    const [a, b] = times.sort((x, y) => x - y);
    text = `claimable ${fmt(a)} → ${fmt(b)}`;
  } else if (times.length === 1) {
    text = claimableNow
      ? `claimable until ${fmt(times[0])}`
      : `claimable after ${fmt(times[0])}`;
  } else {
    text = "claimable anytime";
  }
  return { text, claimableNow };
}
