import { fromMinorUnits } from './budget';

/**
 * The ad account's money, from the fields Meta documents on the Ad Account (Marketing API reference, read
 * 2026-12-21):
 * - spend_cap: "Value specified in basic unit of the currency" (paise for INR); "0 means no spending-cap".
 * - amount_spent: "Current amount spent by the account with respect to spend_cap", so in the same unit.
 * - balance: "Bill amount due for this Ad Account" - what is owed, not funds left. Unit not stated; read like the
 *   others (confirm against Facebook's Billing page, docs/META-ADS.md section 4).
 * - is_prepay_account, funding_source_details.display_string ("How the payment method is shown").
 * Meta documents no field for the funds left in a prepaid account, so Lumora never works one out: it shows the
 * payment method exactly as Facebook words it, and links to Facebook's Billing page.
 */
export interface AdAccountMoneyFields {
  currency: string;
  account_status?: number;
  disable_reason?: number;
  balance?: string;
  amount_spent?: string;
  spend_cap?: string;
  is_prepay_account?: boolean;
}

export interface AdAccountFunds {
  currency: string;
  /** null when Facebook did not say (the person lacks the account's ADVERTISE/MANAGE task). */
  prepaid: boolean | null;
  /** Facebook's own words for the payment method, e.g. "Visa *1234"; null when not readable (needs MANAGE). */
  paymentMethod: string | null;
  /** The account's spending limit; null = no limit. */
  spendingLimit: number | null;
  spentTowardsLimit: number | null;
  leftUnderLimit: number | null;
  /** Share of the spending limit already used, 0-100; null without a limit. */
  limitUsedPercent: number | null;
  /** "Bill amount due"; shown for pay-later accounts. */
  billDue: number | null;
  /** Lifetime spend from insights (whole currency, as insights report it); null when unknown. */
  spentAllTime: number | null;
  /** Plain words when the account cannot run ads normally; null when it is active. */
  problem: string | null;
}

/** account_status codes from the reference (1 = ACTIVE). Names only are documented; wording kept to what they say. */
function statusProblem(
  status: number | undefined,
  disableReason: number | undefined,
): string | null {
  switch (status) {
    case undefined:
    case 1:
      return null;
    case 2:
      return disableReason === 3
        ? 'Facebook has disabled this ad account because of a payment problem. Ads cannot run until it is fixed in Billing & payments.'
        : 'Facebook has disabled this ad account. Ads cannot run; see Account quality in Facebook for the reason.';
    case 3:
      return 'This ad account has an unpaid balance (Facebook shows it as unsettled). Pay it in Billing & payments so ads can run.';
    case 7:
      return 'Facebook is reviewing this ad account (pending risk review). Ads may not run until the review ends.';
    case 8:
      return 'Facebook shows a payment as pending settlement on this ad account.';
    case 9:
      return 'Facebook shows this ad account in a grace period, which usually follows a failed payment. Check the payment method in Billing & payments.';
    case 100:
      return 'This ad account is being closed.';
    case 101:
      return 'This ad account is closed.';
    default:
      return 'Facebook shows this ad account as not active. Check it in Billing & payments and Account quality.';
  }
}

export function summarizeFunds(
  account: AdAccountMoneyFields,
  paymentMethod: string | null,
  spentAllTime: number | null,
): AdAccountFunds {
  const { currency } = account;
  const capMinor = Number(account.spend_cap ?? 0);
  const hasLimit = Number.isFinite(capMinor) && capMinor > 0;
  const spendingLimit = hasLimit ? fromMinorUnits(capMinor, currency) : null;
  const spentTowardsLimit = hasLimit ? fromMinorUnits(account.amount_spent ?? 0, currency) : null;
  const leftUnderLimit =
    spendingLimit !== null && spentTowardsLimit !== null
      ? Math.max(0, spendingLimit - spentTowardsLimit)
      : null;
  const limitUsedPercent =
    spendingLimit && spentTowardsLimit !== null
      ? Math.min(100, Math.round((spentTowardsLimit / spendingLimit) * 100))
      : null;
  const prepaid = account.is_prepay_account ?? null;

  return {
    currency,
    prepaid,
    paymentMethod: paymentMethod?.trim() || null,
    spendingLimit,
    spentTowardsLimit,
    leftUnderLimit,
    limitUsedPercent,
    billDue: prepaid === true ? null : fromMinorUnits(account.balance, currency),
    spentAllTime,
    problem: statusProblem(account.account_status, account.disable_reason),
  };
}
