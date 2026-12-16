import { Keypair } from "@stellar/stellar-sdk";
import {
  claimEscrow,
  createEscrow,
  createFundedAccount,
  describePredicate,
  explorerAccountUrl,
  explorerTxUrl,
  getXlmBalance,
  listClaimableBalances,
} from "./escrow.js";

const $ = (id) => document.getElementById(id);
const LS_ACCOUNTS = "milestone-escrow.accounts.v1";
const LS_ESCROWS = "milestone-escrow.escrows.v1";

let accounts = null; // { client: Keypair, freelancer: Keypair }
let escrows = JSON.parse(localStorage.getItem(LS_ESCROWS) || "[]");

function log(msg) {
  const el = $("log");
  if (el.textContent === "Ready.") el.textContent = "";
  el.textContent += `[${new Date().toLocaleTimeString()}] ${msg}\n`;
}
function logTx(label, hash) {
  log(`${label}: ${hash}`);
  log(`  ${explorerTxUrl(hash)}`);
}
function saveEscrows() {
  localStorage.setItem(LS_ESCROWS, JSON.stringify(escrows));
}
function short(addr) {
  return addr ? `${addr.slice(0, 6)}…${addr.slice(-6)}` : "—";
}

async function refreshBalances() {
  if (!accounts) return;
  const [c, f] = await Promise.all([
    getXlmBalance(accounts.client.publicKey()),
    getXlmBalance(accounts.freelancer.publicKey()),
  ]);
  $("clientBal").innerHTML = `${Number(c).toLocaleString()} <small>XLM</small>`;
  $("freelancerBal").innerHTML = `${Number(f).toLocaleString()} <small>XLM</small>`;
}

function showAccounts() {
  const c = accounts.client.publicKey();
  const f = accounts.freelancer.publicKey();
  $("clientAddr").innerHTML =
    `<a href="${explorerAccountUrl(c)}" target="_blank" rel="noreferrer">${c}</a>`;
  $("freelancerAddr").innerHTML =
    `<a href="${explorerAccountUrl(f)}" target="_blank" rel="noreferrer">${f}</a>`;
  $("fFreelancer").value = f;
  $("btnCreate").disabled = false;
}

async function setupAccounts() {
  $("btnAccounts").disabled = true;
  $("acctStatus").textContent = "Funding via Friendbot…";
  try {
    const [client, freelancer] = await Promise.all([
      createFundedAccount(),
      createFundedAccount(),
    ]);
    accounts = { client, freelancer };
    localStorage.setItem(
      LS_ACCOUNTS,
      JSON.stringify({ client: client.secret(), freelancer: freelancer.secret() }),
    );
    showAccounts();
    await refreshBalances();
    $("acctStatus").textContent = "Funded with 10,000 testnet XLM each.";
    log(`Client account ${client.publicKey()}`);
    log(`Freelancer account ${freelancer.publicKey()}`);
    await refreshEscrows();
  } catch (e) {
    $("acctStatus").textContent = `Failed: ${e.message}`;
    log(`Account setup failed: ${e.message}`);
  } finally {
    $("btnAccounts").disabled = false;
  }
}

function presetMinutes() {
  const preset = $("fPreset").value;
  if (preset === "demo") return { delay: 1, reclaim: 15 };
  if (preset === "real") return { delay: 3 * 24 * 60, reclaim: 14 * 24 * 60 };
  return {
    delay: parseFloat($("fDelay").value),
    reclaim: parseFloat($("fReclaim").value),
  };
}

async function create() {
  const { delay, reclaim } = presetMinutes();
  $("btnCreate").disabled = true;
  $("createStatus").textContent = "Submitting to testnet…";
  try {
    const title = $("fTitle").value.trim() || "Milestone";
    const amount = $("fAmount").value;
    const freelancerAddress = $("fFreelancer").value.trim();
    const { hash, balanceId } = await createEscrow({
      clientKeypair: accounts.client,
      freelancerAddress,
      amountXlm: amount,
      approvalDelaySec: Math.round(delay * 60),
      reclaimAfterSec: Math.round(reclaim * 60),
      title,
    });
    escrows.unshift({
      balanceId,
      title,
      amount,
      client: accounts.client.publicKey(),
      freelancer: freelancerAddress,
      createdAt: new Date().toISOString(),
      createTx: hash,
      status: "locked",
    });
    saveEscrows();
    logTx(`Escrow locked: ${amount} XLM for "${title}"`, hash);
    $("createStatus").textContent = "Locked on-chain.";
    await Promise.all([refreshBalances(), refreshEscrows()]);
  } catch (e) {
    $("createStatus").textContent = `Failed: ${e.message}`;
    log(`Create escrow failed: ${e.message}`);
  } finally {
    $("btnCreate").disabled = false;
  }
}

async function actOnEscrow(escrow, role) {
  const keypair = role === "freelancer" ? accounts.freelancer : accounts.client;
  log(`${role === "freelancer" ? "Claiming" : "Reclaiming"} "${escrow.title}"…`);
  try {
    const { hash } = await claimEscrow({ claimantKeypair: keypair, balanceId: escrow.balanceId });
    escrow.status = role === "freelancer" ? "claimed" : "reclaimed";
    escrow.settleTx = hash;
    saveEscrows();
    logTx(role === "freelancer" ? "Claimed by freelancer" : "Reclaimed by client", hash);
    await Promise.all([refreshBalances(), refreshEscrows()]);
  } catch (e) {
    log(`Failed: ${e.message}`);
    alert(`Transaction failed: ${e.message}`);
  }
}

async function refreshEscrows() {
  const list = $("escrowList");
  if (!escrows.length) {
    list.innerHTML = '<p style="color:var(--muted)">No escrows yet.</p>';
    return;
  }
  // Pull live records for both demo accounts to evaluate predicate windows.
  let live = new Map();
  if (accounts) {
    try {
      const [a, b] = await Promise.all([
        listClaimableBalances(accounts.client.publicKey()),
        listClaimableBalances(accounts.freelancer.publicKey()),
      ]);
      [...a, ...b].forEach((r) => live.set(r.id, r));
    } catch (e) {
      log(`Horizon refresh failed: ${e.message}`);
    }
  }
  list.innerHTML = "";
  for (const escrow of escrows) {
    const record = live.get(escrow.balanceId);
    const div = document.createElement("div");
    div.className = "escrow";
    let pill, buttons = "";
    if (escrow.status !== "locked" || !record) {
      pill = `<span class="pill done">${escrow.status}</span>`;
    } else {
      const f = describePredicate(record, escrow.freelancer);
      const c = describePredicate(record, escrow.client);
      pill = f.claimableNow
        ? '<span class="pill ready">claimable now</span>'
        : c.claimableNow
          ? '<span class="pill ready">reclaimable now</span>'
          : '<span class="pill wait">locked</span>';
      buttons = `
        <div class="row">
          <button class="green" data-act="freelancer" ${f.claimableNow ? "" : "disabled"}>Claim as freelancer</button>
          <button class="ghost" data-act="client" ${c.claimableNow ? "" : "disabled"}>Reclaim as client</button>
        </div>
        <div class="meta">Freelancer: ${f.text}<br/>Client: ${c.text}</div>`;
    }
    div.innerHTML = `
      <div class="row" style="justify-content:space-between">
        <span class="title">${escrow.title}</span>${pill}
      </div>
      <div class="meta">
        ${Number(escrow.amount).toLocaleString()} XLM · client ${short(escrow.client)} → freelancer ${short(escrow.freelancer)}<br/>
        created ${new Date(escrow.createdAt).toLocaleString()} ·
        <a href="${explorerTxUrl(escrow.createTx)}" target="_blank" rel="noreferrer">lock tx</a>
        ${escrow.settleTx ? `· <a href="${explorerTxUrl(escrow.settleTx)}" target="_blank" rel="noreferrer">settle tx</a>` : ""}
      </div>${buttons}`;
    div.querySelectorAll("button[data-act]").forEach((btn) =>
      btn.addEventListener("click", () => actOnEscrow(escrow, btn.dataset.act)),
    );
    list.appendChild(div);
  }
}

$("btnAccounts").addEventListener("click", setupAccounts);
$("btnCreate").addEventListener("click", create);
$("btnReset").addEventListener("click", () => {
  localStorage.removeItem(LS_ACCOUNTS);
  localStorage.removeItem(LS_ESCROWS);
  location.reload();
});
$("fPreset").addEventListener("change", () => {
  const { delay, reclaim } = presetMinutes();
  $("fDelay").value = delay;
  $("fReclaim").value = reclaim;
});

// Restore saved demo accounts.
const saved = localStorage.getItem(LS_ACCOUNTS);
if (saved) {
  const { client, freelancer } = JSON.parse(saved);
  accounts = {
    client: Keypair.fromSecret(client),
    freelancer: Keypair.fromSecret(freelancer),
  };
  showAccounts();
  refreshBalances().catch(() => {});
  log("Restored demo accounts from localStorage.");
}
refreshEscrows().catch(() => {});
setInterval(() => {
  refreshEscrows().catch(() => {});
  refreshBalances().catch(() => {});
}, 8000);
