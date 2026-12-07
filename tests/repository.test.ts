import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNewTrip, mutators } from '../src/lib/tripRepository.ts';

test('mid-route stop insertion preserves order and per-leg travel mode updates', () => {
  const { trip: initial, memberId: adminId } = buildNewTrip({
    name: 'Alpine Loop',
    origin: 'Zurich',
    destination: 'Milan',
    startDate: '2026-12-10',
    endDate: '2026-12-15',
    baseCurrency: 'EUR',
    adminName: 'Elena',
    initialTravelMode: 'train',
  });

  assert.deepEqual(
    initial.stops.map((s) => s.name),
    ['Zurich', 'Milan']
  );

  // Insert Lucerne between Zurich (0) and Milan (1)
  const withMid = mutators.addStop(initial, adminId, {
    name: 'Lucerne',
    arrivalAt: '2026-12-11T10:00',
    departureAt: '2026-12-12T09:00',
    notes: 'Lake boat & chapel bridge',
    travelModeToNext: 'bus',
    legDurationText: '2h',
    insertAtIndex: 1,
  });

  assert.deepEqual(
    withMid.stops.map((s) => s.name),
    ['Zurich', 'Lucerne', 'Milan']
  );
  assert.equal(withMid.stops[0]?.travelModeToNext, 'train');
  assert.equal(withMid.stops[1]?.travelModeToNext, 'bus');
  assert.equal(withMid.stops[2]?.travelModeToNext, null);

  // Change travel mode from Lucerne -> Milan to flight
  const lucerneId = withMid.stops[1].id;
  const modeUpdated = mutators.updateStop(withMid, adminId, lucerneId, {
    travelModeToNext: 'flight',
  });
  assert.equal(modeUpdated.stops[1]?.travelModeToNext, 'flight');
  assert.equal(modeUpdated.stops[2]?.travelModeToNext, null);
});

test('repository mutators enforce admin overrides, version conflicts, and stop cleanup', () => {
  const { trip: t1, memberId: adminId } = buildNewTrip({
    name: 'Coastal Run',
    origin: 'Nice',
    destination: 'Genoa',
    startDate: '2026-12-10',
    endDate: '2026-12-14',
    baseCurrency: 'EUR',
    adminName: 'Maya',
    initialTravelMode: 'car',
  });

  const joined = mutators.join(t1, {
    name: 'Liam',
    joinedAt: '2026-12-12T10:00:00.000Z',
  });
  const liamId = joined.memberId;

  // Non-admin cannot apply timeline override
  assert.throws(
    () =>
      mutators.addExpense(joined.trip, liamId, {
        title: 'Villa Deposit',
        amountMinor: 10000,
        category: 'Stay',
        occurredAt: '2026-12-10T14:00:00.000Z',
        paidByMemberId: adminId,
        splitMode: 'equal',
        participantIds: [adminId, liamId],
        exactSharesMinor: {},
        isUpfront: true,
        overriddenMemberIds: [liamId],
        stopId: joined.trip.stops[0].id,
        notes: '',
      }),
    /Trip Admin/
  );

  // Admin can apply override
  const withOverride = mutators.addExpense(joined.trip, adminId, {
    title: 'Villa Deposit',
    amountMinor: 10000,
    category: 'Stay',
    occurredAt: '2026-12-10T14:00:00.000Z',
    paidByMemberId: adminId,
    splitMode: 'equal',
    participantIds: [adminId, liamId],
    exactSharesMinor: {},
    isUpfront: true,
    overriddenMemberIds: [liamId],
    stopId: joined.trip.stops[0].id,
    notes: '',
  });
  assert.equal(withOverride.expenses.length, 1);

  // Version conflict check rejects stale version
  assert.throws(
    () =>
      mutators.updateSettings(withOverride, adminId, {
        name: 'Stale Rename',
        expectedVersion: 999,
      }),
    /updated by another traveler/
  );

  // Deleting an intermediate stop clears stopId on linked expenses
  const withMid = mutators.addStop(withOverride, adminId, {
    name: 'Monaco',
    arrivalAt: '2026-12-11T12:00',
    departureAt: '2026-12-11T18:00',
    notes: '',
    travelModeToNext: 'train',
    legDurationText: '',
    insertAtIndex: 1,
  });
  const monacoId = withMid.stops[1].id;
  const withLinkedExp = mutators.addExpense(withMid, adminId, {
    title: 'Harbor Lunch',
    amountMinor: 5000,
    category: 'Food',
    occurredAt: '2026-12-12T13:00:00.000Z',
    paidByMemberId: adminId,
    splitMode: 'equal',
    participantIds: [adminId, liamId],
    exactSharesMinor: {},
    isUpfront: false,
    overriddenMemberIds: [],
    stopId: monacoId,
    notes: '',
  });
  const afterDel = mutators.deleteStop(withLinkedExp, adminId, monacoId);
  assert.equal(afterDel.expenses[0]?.stopId, null);
});
