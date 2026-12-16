// End-to-end test on Stellar testnet:
// fund client + freelancer -> create escrow -> wait approval delay -> claim.
import {
  claimEscrow,
  createEscrow,
  createFundedAccount,
  describePredicate,
  explorerTxUrl,
  getXlmBalance,
  listClaimableBalances,
} from "../src/escrow.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

const APPROVAL_DELAY_SEC = 20;
const RECLAIM_AFTER_SEC = 3600;
const AMOUNT = "25";

log("Funding client and freelancer via Friendbot...");
const client = await createFundedAccount();
const freelancer = await createFundedAccount();
log("client    ", client.publicKey(), await getXlmBalance(client.publicKey()), "XLM");
log("freelancer", freelancer.publicKey(), await getXlmBalance(freelancer.publicKey()), "XLM");

log(`Creating escrow: ${AMOUNT} XLM, approval delay ${APPROVAL_DELAY_SEC}s, reclaim after ${RECLAIM_AFTER_SEC}s`);
const escrow = await createEscrow({
  clientKeypair: client,
  freelancerAddress: freelancer.publicKey(),
  amountXlm: AMOUNT,
  approvalDelaySec: APPROVAL_DELAY_SEC,
  reclaimAfterSec: RECLAIM_AFTER_SEC,
  title: "Ep.12 localized video",
});
log("escrow tx ", escrow.hash, explorerTxUrl(escrow.hash));
log("balance id", escrow.balanceId);
if (!escrow.balanceId) throw new Error("balanceId not resolved");

const listed = await listClaimableBalances(freelancer.publicKey());
const record = listed.find((b) => b.id === escrow.balanceId);
log("listed for freelancer:", !!record, record && describePredicate(record, freelancer.publicKey()));

log(`Waiting ${APPROVAL_DELAY_SEC + 8}s for approval window to open...`);
await sleep((APPROVAL_DELAY_SEC + 8) * 1000);

const before = await getXlmBalance(freelancer.publicKey());
log("freelancer balance before claim:", before);
const claim = await claimEscrow({ claimantKeypair: freelancer, balanceId: escrow.balanceId });
log("claim tx  ", claim.hash, explorerTxUrl(claim.hash));
const after = await getXlmBalance(freelancer.publicKey());
log("freelancer balance after claim: ", after);

const gained = parseFloat(after) - parseFloat(before);
log(`gained ${gained.toFixed(7)} XLM (expected ~${AMOUNT} minus fee)`);
if (gained < parseFloat(AMOUNT) - 0.01) throw new Error("claim did not credit escrow amount");

console.log("\n=== E2E EVIDENCE ===");
console.log(JSON.stringify({
  client: client.publicKey(),
  freelancer: freelancer.publicKey(),
  amountXlm: AMOUNT,
  approvalDelaySec: APPROVAL_DELAY_SEC,
  reclaimAfterSec: RECLAIM_AFTER_SEC,
  balanceId: escrow.balanceId,
  createEscrowTx: escrow.hash,
  createEscrowUrl: explorerTxUrl(escrow.hash),
  claimTx: claim.hash,
  claimUrl: explorerTxUrl(claim.hash),
  freelancerBalanceBefore: before,
  freelancerBalanceAfter: after,
}, null, 2));
console.log("E2E PASS");
