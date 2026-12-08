import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTripFinancials } from '../src/shared/accounting.ts';
import { DomainError, buildNewTrip, tripMutators } from '../src/shared/mutators.ts';

test('buildNewTrip and join link ownerId, memberUserIds deduplication, and TripMember userId', () => {
  const { trip: created, memberId: adminId } = buildNewTrip({
    name: 'Kyoto Rail Pass',
    origin: 'Tokyo',
    destination: 'Kyoto',
    startDate: '2026-11-01',
    endDate: '2026-11-06',
    baseCurrency: 'JPY',
    adminName: 'Hana',
    initialTravelMode: 'train',
    ownerUserId: 'user-owner-1',
  });

  assert.equal(created.ownerId, 'user-owner-1');
  assert.deepEqual(created.memberUserIds, ['user-owner-1']);
  assert.equal(created.members[0]?.id, adminId);
  assert.equal(created.members[0]?.userId, 'user-owner-1');

  // Joining as a second authenticated user links both memberUserIds and TripMember.userId
  const firstJoin = tripMutators.join(created, {
    name: 'Kenji',
    joinedAt: '2026-11-02T09:00:00.000Z',
    userId: 'user-guest-2',
  });
  assert.deepEqual(firstJoin.trip.memberUserIds, ['user-owner-1', 'user-guest-2']);
  assert.equal(firstJoin.trip.members.length, 2);
  assert.equal(firstJoin.trip.members[1]?.userId, 'user-guest-2');

  // Re-joining with the same userId deduplicates memberUserIds and returns existing memberId
  const repeatJoin = tripMutators.join(firstJoin.trip, {
    name: 'Kenji Updated',
    userId: 'user-guest-2',
  });
  assert.equal(repeatJoin.memberId, firstJoin.memberId);
  assert.deepEqual(repeatJoin.trip.memberUserIds, ['user-owner-1', 'user-guest-2']);
  assert.equal(repeatJoin.trip.members.length, 2);

  // Joining without overwriting existing stops or ownerId
  assert.equal(repeatJoin.trip.ownerId, 'user-owner-1');
  assert.equal(repeatJoin.trip.stops.length, 2);
});

test('changeCurrency converts expense amounts and exact shares while keeping penny-exact sums', () => {
  const { trip: base, memberId: adminId } = buildNewTrip({
    name: 'Lisbon Stay',
    origin: 'Porto',
    destination: 'Lisbon',
    startDate: '2026-10-01',
    endDate: '2026-10-05',
    baseCurrency: 'EUR',
    adminName: 'Sofia',
    initialTravelMode: 'train',
  });

  const withBuddy = tripMutators.addMember(base, adminId, {
    name: 'Mateo',
    role: 'member',
    joinedAt: '2026-10-01T08:00:00.000Z',
    leftAt: null,
  });
  const mateoId = withBuddy.members[1].id;

  const withExactExpense = tripMutators.addExpense(withBuddy, adminId, {
    title: 'Pastelaria & Tram Tickets',
    amountMinor: 3333, // EUR 33.33
    category: 'Food',
    occurredAt: '2026-10-02T12:00:00.000Z',
    paidByMemberId: adminId,
    splitMode: 'exact',
    participantIds: [adminId, mateoId],
    exactSharesMinor: { [adminId]: 2000, [mateoId]: 1333 },
    isUpfront: false,
    overriddenMemberIds: [],
    stopId: null,
    notes: '',
  });

  const converted = tripMutators.changeCurrency(withExactExpense, adminId, {
    baseCurrency: 'JPY',
    convertAmounts: true,
    exchangeRate: 162.5,
  });

  assert.equal(converted.baseCurrency, 'JPY');
  const exp = converted.expenses[0];
  assert.ok(exp.amountMinor > 0);
  const exactSum = (exp.exactSharesMinor[adminId] ?? 0) + (exp.exactSharesMinor[mateoId] ?? 0);
  assert.equal(exactSum, exp.amountMinor);

  const report = computeTripFinancials(converted);
  assert.equal(report.totalCostMinor, exp.amountMinor);
});

test('reorderStop supports explicit orderedStopIds and enforces DomainError rules', () => {
  const { trip: t0, memberId: adminId } = buildNewTrip({
    name: 'Andalusia Loop',
    origin: 'Seville',
    destination: 'Granada',
    startDate: '2026-09-10',
    endDate: '2026-09-15',
    baseCurrency: 'EUR',
    adminName: 'Lucia',
    initialTravelMode: 'car',
  });

  const t1 = tripMutators.addStop(t0, adminId, {
    name: 'Cordoba',
    arrivalAt: '2026-09-12T10:00',
    departureAt: '2026-09-13T10:00',
    notes: 'Mezquita visit',
    travelModeToNext: 'train',
    legDurationText: '1h 30m',
    insertAtIndex: 1,
  });

  const [s0, s1, s2] = t1.stops;
  const reordered = tripMutators.reorderStop(t1, adminId, s1.id, 'up', [s1.id, s0.id, s2.id]);
  assert.deepEqual(
    reordered.stops.map((s) => s.name),
    ['Cordoba', 'Seville', 'Granada']
  );
  assert.equal(reordered.origin, 'Cordoba');
  assert.equal(reordered.destination, 'Granada');
  assert.equal(reordered.stops[2]?.travelModeToNext, null);

  // Reject invalid stop list
  assert.throws(
    () => tripMutators.reorderStop(t1, adminId, s1.id, 'up', [s0.id]),
    (err: unknown) => err instanceof DomainError && err.status === 400
  );

  // Prevent removing the last Trip Admin
  assert.throws(
    () => tripMutators.updateMember(t1, adminId, adminId, { role: 'member' }),
    (err: unknown) => err instanceof DomainError && err.status === 400
  );
});
