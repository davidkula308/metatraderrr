import { round2, summarize } from "./calc";
import type { Account, Deal, TerminalState } from "./types";

/** Legacy accounts are upgraded from their full balance ledger by the server. */
export function fundingFromDeals(deals: Pick<Deal, "type" | "profit">[]) {
  let deposit = 0;
  let withdrawal = 0;
  for (const deal of deals) {
    if (deal.type !== "balance") continue;
    if (deal.profit > 0) deposit += deal.profit;
    else withdrawal -= deal.profit;
  }
  return { deposit: round2(deposit), withdrawal: round2(withdrawal) };
}

export function accountFunding(account: Account) {
  return { deposit: account.deposit ?? account.balance, withdrawal: account.withdrawal ?? 0 };
}

export function liveAccountTotals(s: Pick<TerminalState, "account" | "positions" | "display">) {
  const funding = accountFunding(s.account);
  const summary = summarize(s.account.balance, s.positions, s.display, s.account.leverage);
  const closedProfit = round2(s.account.balance - funding.deposit + funding.withdrawal);
  return {
    ...funding,
    closedProfit,
    floatingProfit: round2(summary.profit),
    profit: round2(closedProfit + summary.profit),
    balance: round2(summary.balance),
    equity: round2(summary.equity),
  };
}