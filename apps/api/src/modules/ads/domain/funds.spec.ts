import { summarizeFunds } from './funds';

describe('summarizeFunds', () => {
  it('works out what is left under a spending limit, in rupees and as a share used', () => {
    expect(
      summarizeFunds(
        {
          currency: 'INR',
          account_status: 1,
          spend_cap: '500000',
          amount_spent: '125000',
          balance: '20000',
          is_prepay_account: false,
        },
        'Visa *1234',
        1250,
      ),
    ).toEqual({
      currency: 'INR',
      prepaid: false,
      paymentMethod: 'Visa *1234',
      spendingLimit: 5000,
      spentTowardsLimit: 1250,
      leftUnderLimit: 3750,
      limitUsedPercent: 25,
      billDue: 200,
      spentAllTime: 1250,
      problem: null,
    });
  });

  it('treats a spending limit of 0 as no limit and shows no bill for prepaid accounts', () => {
    const funds = summarizeFunds(
      {
        currency: 'INR',
        spend_cap: '0',
        amount_spent: '90000',
        balance: '0',
        is_prepay_account: true,
      },
      null,
      null,
    );
    expect(funds.spendingLimit).toBeNull();
    expect(funds.leftUnderLimit).toBeNull();
    expect(funds.limitUsedPercent).toBeNull();
    expect(funds.billDue).toBeNull();
    expect(funds.prepaid).toBe(true);
    expect(funds.paymentMethod).toBeNull();
  });

  it('never shows less than nothing left', () => {
    const funds = summarizeFunds(
      { currency: 'INR', spend_cap: '100000', amount_spent: '120000' },
      null,
      null,
    );
    expect(funds.leftUnderLimit).toBe(0);
    expect(funds.limitUsedPercent).toBe(100);
  });

  it('explains an account that cannot run ads', () => {
    expect(summarizeFunds({ currency: 'INR', account_status: 3 }, null, null).problem).toMatch(
      /unpaid balance/,
    );
    expect(
      summarizeFunds({ currency: 'INR', account_status: 2, disable_reason: 3 }, null, null).problem,
    ).toMatch(/payment problem/);
  });
});
