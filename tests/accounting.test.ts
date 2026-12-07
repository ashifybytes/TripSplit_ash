import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeExpenseShares,
  computeTripFinancials,
  convertExpenseCurrency,
  convertReportCurrency,
} from '../src/shared/accounting.ts';
import type { Expense, Trip, TripMember } from '../src/shared/types.ts';

function makeMember(overrides: Partial<TripMember> & { id: string; name: string }): TripMember {
  return {
    role: 'member',
    joinedAt: '2026-12-01T08:00:00.000Z',
    leftAt: null,
    color: '#4F46E5',
    ...overrides,
  };
}

function makeExpense(overrides: Partial<Expense> & { id: string }): Expense {
  return {
    title: 'Test Expense',
    amountMinor: 3000,
    category: 'Food',
    occurredAt: '2026-12-02T12:00:00.000Z',
    paidByMemberId: 'a',
    splitMode: 'equal',
    participantIds: ['a', 'b', 'c'],
    exactSharesMinor: {},
    isUpfront: false,
    overriddenMemberIds: [],
    stopId: null,
    notes: '',
    createdByMemberId: 'a',
    createdAt: '2026-12-02T12:00:00.000Z',
    ...overrides,
  };
}

function makeTrip(members: TripMember[], expenses: Expense[]): Trip {
  return {
    id: 'trip_test',
    name: 'Test Trip',
    origin: 'Rome',
    destination: 'Amalfi',
    startDate: '2026-12-01',
    endDate: '2026-12-05',
    baseCurrency: 'USD',
    joinCode: 'TST-1000',
    coverImage: '/assets/aistudio/WhatsApp_Image_2026-12-07_at_3.20.11_PM_c5efbae2.jpeg',
    status: 'active',
    closedAt: null,
    version: 1,
    updatedAt: '2026-12-01T08:00:00.000Z',
    members,
    stops: [
      {
        id: 'stop_1',
        name: 'Rome',
        arrivalAt: '2026-12-01T09:00',
        departureAt: '2026-12-01T11:00',
        notes: '',
        travelModeToNext: 'train',
        legDurationText: '1h',
      },
      {
        id: 'stop_2',
        name: 'Amalfi',
        arrivalAt: '2026-12-05T14:00',
        departureAt: '2026-12-05T18:00',
        notes: '',
        travelModeToNext: null,
        legDurationText: '',
      },
    ],
    expenses,
    settledTransfers: {},
  };
}

test('mid-trip joiner is excluded from earlier expenses unless overridden by admin', () => {
  const alice = makeMember({ id: 'a', name: 'Alice', role: 'admin' });
  const bob = makeMember({ id: 'b', name: 'Bob' });
  const charlie = makeMember({
    id: 'c',
    name: 'Charlie',
    joinedAt: '2026-12-03T10:00:00.000Z',
  });

  const earlyDinner = makeExpense({
    id: 'exp_1',
    amountMinor: 2000,
    occurredAt: '2026-12-02T19:00:00.000Z',
    participantIds: ['a', 'b', 'c'],
  });

  const noOverride = computeExpenseShares(earlyDinner, [alice, bob, charlie]);
  assert.deepEqual(noOverride.activeParticipants, ['a', 'b']);
  assert.deepEqual(noOverride.excludedByTimeline, ['c']);
  assert.deepEqual(noOverride.sharesMinor, { a: 1000, b: 1000 });

  const withAdminOverride = computeExpenseShares(
    { ...earlyDinner, overriddenMemberIds: ['c'] },
    [alice, bob, charlie]
  );
  assert.deepEqual(withAdminOverride.activeParticipants, ['a', 'b', 'c']);
  assert.deepEqual(withAdminOverride.excludedByTimeline, []);
  const overrideSum = Object.values(withAdminOverride.sharesMinor).reduce((s, v) => s + v, 0);
  assert.equal(overrideSum, 2000);
});

test('early leaver is charged before exit and excluded from expenses after exit', () => {
  const alice = makeMember({ id: 'a', name: 'Alice', role: 'admin' });
  const bob = makeMember({
    id: 'b',
    name: 'Bob',
    leftAt: '2026-12-02T15:00:00.000Z',
  });
  const charlie = makeMember({ id: 'c', name: 'Charlie' });

  const beforeExit = makeExpense({
    id: 'exp_before',
    amountMinor: 3000,
    occurredAt: '2026-12-02T12:00:00.000Z',
    participantIds: ['a', 'b', 'c'],
  });
  const afterExit = makeExpense({
    id: 'exp_after',
    amountMinor: 2000,
    occurredAt: '2026-12-02T18:00:00.000Z',
    participantIds: ['a', 'b', 'c'],
  });

  const resBefore = computeExpenseShares(beforeExit, [alice, bob, charlie]);
  assert.deepEqual(resBefore.sharesMinor, { a: 1000, b: 1000, c: 1000 });

  const resAfter = computeExpenseShares(afterExit, [alice, bob, charlie]);
  assert.deepEqual(resAfter.excludedByTimeline, ['b']);
  assert.deepEqual(resAfter.sharesMinor, { a: 1000, c: 1000 });
});

test('partial participation only charges selected eligible members', () => {
  const alice = makeMember({ id: 'a', name: 'Alice', role: 'admin' });
  const bob = makeMember({ id: 'b', name: 'Bob' });
  const charlie = makeMember({ id: 'c', name: 'Charlie' });

  const kayak = makeExpense({
    id: 'exp_kayak',
    amountMinor: 4000,
    paidByMemberId: 'a',
    participantIds: ['b', 'c'], // Alice paid, did not participate
  });

  const report = computeTripFinancials(makeTrip([alice, bob, charlie], [kayak]));
  const byId = new Map(report.memberSummaries.map((s) => [s.member.id, s]));

  assert.equal(byId.get('a')?.paidMinor, 4000);
  assert.equal(byId.get('a')?.consumedMinor, 0);
  assert.equal(byId.get('a')?.netMinor, 4000);
  assert.equal(byId.get('b')?.netMinor, -2000);
  assert.equal(byId.get('c')?.netMinor, -2000);
});

test('payer own share is netted cleanly and never owed to themselves', () => {
  const alice = makeMember({ id: 'a', name: 'Alice', role: 'admin' });
  const bob = makeMember({ id: 'b', name: 'Bob' });

  const soloCoffee = makeExpense({
    id: 'exp_solo',
    amountMinor: 650,
    paidByMemberId: 'a',
    participantIds: ['a'],
  });
  const sharedLunch = makeExpense({
    id: 'exp_lunch',
    amountMinor: 2000,
    paidByMemberId: 'a',
    participantIds: ['a', 'b'],
  });

  const report = computeTripFinancials(makeTrip([alice, bob], [soloCoffee, sharedLunch]));
  const byId = new Map(report.memberSummaries.map((s) => [s.member.id, s]));

  // Alice paid 2650, consumed 650 + 1000 = 1650 -> owed +1000 from Bob only
  assert.equal(byId.get('a')?.netMinor, 1000);
  assert.equal(byId.get('b')?.netMinor, -1000);
  assert.equal(report.settlementTransfers.length, 1);
  assert.equal(report.settlementTransfers[0]?.fromMemberId, 'b');
  assert.equal(report.settlementTransfers[0]?.toMemberId, 'a');
  assert.equal(report.settlementTransfers[0]?.amountMinor, 1000);
});

test('uneven division distributes remainder deterministically so shares sum strictly to total', () => {
  const members = [
    makeMember({ id: 'a', name: 'Alice', role: 'admin' }),
    makeMember({ id: 'b', name: 'Bob' }),
    makeMember({ id: 'c', name: 'Charlie' }),
  ];

  const tenDollars = makeExpense({
    id: 'exp_10',
    amountMinor: 1000,
    participantIds: ['a', 'b', 'c'],
  });
  const res10 = computeExpenseShares(tenDollars, members);
  assert.deepEqual(res10.sharesMinor, { a: 334, b: 333, c: 333 });
  assert.equal(Object.values(res10.sharesMinor).reduce((s, v) => s + v, 0), 1000);

  const oneCent = makeExpense({
    id: 'exp_1c',
    amountMinor: 1,
    participantIds: ['a', 'b', 'c'],
  });
  const res1 = computeExpenseShares(oneCent, members);
  assert.deepEqual(res1.sharesMinor, { a: 1, b: 0, c: 0 });
  assert.equal(Object.values(res1.sharesMinor).reduce((s, v) => s + v, 0), 1);
});

test('exact split validates total match and rejects negative/mismatched shares', () => {
  const members = [
    makeMember({ id: 'a', name: 'Alice', role: 'admin' }),
    makeMember({ id: 'b', name: 'Bob' }),
  ];

  const mismatched = makeExpense({
    id: 'exp_bad_sum',
    amountMinor: 5000,
    splitMode: 'exact',
    participantIds: ['a', 'b'],
    exactSharesMinor: { a: 2000, b: 2500 },
  });
  const badRes = computeExpenseShares(mismatched, members);
  assert.ok(badRes.validationError);

  const negative = makeExpense({
    id: 'exp_neg',
    amountMinor: 5000,
    splitMode: 'exact',
    participantIds: ['a', 'b'],
    exactSharesMinor: { a: -100, b: 5100 },
  });
  const negRes = computeExpenseShares(negative, members);
  assert.ok(negRes.validationError);
});

test('circular debts cancel cleanly and asymmetric cycles minimize transfer count', () => {
  const members = [
    makeMember({ id: 'a', name: 'Alice', role: 'admin' }),
    makeMember({ id: 'b', name: 'Bob' }),
    makeMember({ id: 'c', name: 'Charlie' }),
  ];

  // Equal cycle: A paid 1000 for B, B paid 1000 for C, C paid 1000 for A -> 0 transfers!
  const equalCycleExpenses = [
    makeExpense({ id: 'e1', amountMinor: 1000, paidByMemberId: 'a', participantIds: ['b'] }),
    makeExpense({ id: 'e2', amountMinor: 1000, paidByMemberId: 'b', participantIds: ['c'] }),
    makeExpense({ id: 'e3', amountMinor: 1000, paidByMemberId: 'c', participantIds: ['a'] }),
  ];
  const equalReport = computeTripFinancials(makeTrip(members, equalCycleExpenses));
  assert.equal(equalReport.settlementTransfers.length, 0);
  for (const summary of equalReport.memberSummaries) {
    assert.equal(summary.netMinor, 0);
  }

  // Asymmetric cycle: A->B (3000), B->C (2000), C->A (1000)
  // Net: B owes 1000, C owes 1000? Wait:
  // A paid 3000, consumed 1000 -> +2000
  // B paid 2000, consumed 3000 -> -1000
  // C paid 1000, consumed 2000 -> -1000
  // Minimized: 2 transfers (B->A 1000, C->A 1000) instead of 3!
  const asymCycleExpenses = [
    makeExpense({ id: 'e1', amountMinor: 3000, paidByMemberId: 'a', participantIds: ['b'] }),
    makeExpense({ id: 'e2', amountMinor: 2000, paidByMemberId: 'b', participantIds: ['c'] }),
    makeExpense({ id: 'e3', amountMinor: 1000, paidByMemberId: 'c', participantIds: ['a'] }),
  ];
  const asymReport = computeTripFinancials(makeTrip(members, asymCycleExpenses));
  assert.equal(asymReport.settlementTransfers.length, 2);
  assert.equal(asymReport.totalSettlementVolumeMinor, 2000);
  const netSum = asymReport.memberSummaries.reduce((s, m) => s + m.netMinor, 0);
  assert.equal(netSum, 0);
});

test('currency conversion preserves exact-split sums and consistent transfer totals', () => {
  const exactExpense = makeExpense({
    id: 'exp_fx',
    amountMinor: 1001, // $10.01 USD
    splitMode: 'exact',
    participantIds: ['a', 'b'],
    exactSharesMinor: { a: 501, b: 500, excluded_old: 999 },
  });

  const convertedToJpy = convertExpenseCurrency(exactExpense, 'USD', 'JPY', 151);
  assert.equal(Object.keys(convertedToJpy.exactSharesMinor).length, 2);
  assert.equal(convertedToJpy.exactSharesMinor.excluded_old, undefined);
  const jpySum = Object.values(convertedToJpy.exactSharesMinor).reduce((s, v) => s + v, 0);
  assert.equal(jpySum, convertedToJpy.amountMinor);

  const report = computeTripFinancials(
    makeTrip(
      [
        makeMember({ id: 'a', name: 'Alice', role: 'admin' }),
        makeMember({ id: 'b', name: 'Bob' }),
      ],
      [exactExpense]
    )
  );
  const fxReport = convertReportCurrency(report, 'USD', 'EUR', 0.92);
  const transferSum = fxReport.settlementTransfers.reduce((s, t) => s + t.amountMinor, 0);
  assert.equal(fxReport.totalSettlementVolumeMinor, transferSum);
});
