// Reclaim path test: freelancer never claims, client reclaims after deadline.
// Also dumps Horizon's predicate JSON so describePredicate matches reality.
import {
  claimEscrow,
  createEscrow,
  createFundedAccount,
  explorerTxUrl,
  getXlmBalance,
  listClaimableBalances,
} from "../src/escrow.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

const client = await createFundedAccount();
const freelancer = await createFundedAccount();
log("client", client.publicKey());
log("freelancer", freelancer.publicKey());

const escrow = await createEscrow({
  clientKeypair: client,
  freelancerAddress: freelancer.publicKey(),
  amountXlm: "10",
  approvalDelaySec: 5,
  reclaimAfterSec: 25,
  title: "Undelivered episode",
});
log("escrow tx", escrow.hash, explorerTxUrl(escrow.hash));
log("balance id", escrow.balanceId);

const [record] = await listClaimableBalances(freelancer.publicKey());
console.log("HORIZON PREDICATE JSON:");
console.log(JSON.stringify(record.claimants, null, 2));

log("Waiting 35s for reclaim deadline to pass...");
await sleep(35000);
const before = await getXlmBalance(client.publicKey());
const reclaim = await claimEscrow({ claimantKeypair: client, balanceId: escrow.balanceId });
log("reclaim tx", reclaim.hash, explorerTxUrl(reclaim.hash));
const after = await getXlmBalance(client.publicKey());
log(`client balance ${before} -> ${after}`);
if (parseFloat(after) - parseFloat(before) < 9.99) throw new Error("reclaim did not credit");
console.log("RECLAIM PASS");
console.log(JSON.stringify({ client: client.publicKey(), freelancer: freelancer.publicKey(), balanceId: escrow.balanceId, createTx: escrow.hash, reclaimTx: reclaim.hash }, null, 2));
