import {
  CURRENCIES,
  EXPENSE_CATEGORIES,
  computeExpenseShares,
  convertExpenseCurrency,
  getDefaultExchangeRate,
} from './accounting.ts';
import { COVER_IMAGES, MEMBER_COLORS } from './seedData.ts';
import { VALID_TRAVEL_MODES } from './travelModes.ts';
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  MemberRole,
  RouteStop,
  SplitMode,
  TravelMode,
  Trip,
  TripMember,
} from './types.ts';

export class DomainError extends Error {
  status: number;
  latestTrip?: Trip;

  constructor(message: string, status = 400, latestTrip?: Trip) {
    super(message);
    this.name = 'DomainError';
    this.status = status;
    this.latestTrip = latestTrip;
  }
}

export interface TripCodeSummary {
  id: string;
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: CurrencyCode;
  joinCode: string;
  memberCount: number;
  status: 'active' | 'closed';
}

export function uid(prefix: string): string {
  const bytes = new Uint8Array(5);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export function generateJoinCode(name: string): string {
  const letters = name
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(3, 'T');
  const bytes = new Uint32Array(1);
  globalThis.crypto.getRandomValues(bytes);
  const digits = 1000 + (bytes[0] % 9000);
  return `${letters}-${digits}`;
}

export function sanitizeString(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

export function sanitizeCoord(input: unknown, min: number, max: number): number | null {
  if (typeof input !== 'number' || !Number.isFinite(input)) return null;
  if (input < min || input > max) return null;
  return input;
}

export function sanitizeExactShares(input: unknown): Record<string, number> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (!key.trim()) continue;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0) {
      throw new DomainError('Exact shares must be valid non-negative numbers.', 400);
    }
    result[key] = Math.round(num);
  }
  return result;
}

export function getActor(trip: Trip, actorId: string): TripMember | null {
  if (!actorId) return null;
  return trip.members.find((m) => m.id === actorId) ?? null;
}

export function assertAdmin(trip: Trip, actorId: string): TripMember {
  const actor = getActor(trip, actorId);
  if (!actor) {
    throw new DomainError('Acting member identity is required.', 403);
  }
  if (actor.role !== 'admin') {
    throw new DomainError('Only a Trip Admin can perform this action.', 403);
  }
  return actor;
}

export function assertVersion(trip: Trip, expectedVersion?: unknown): void {
  if (typeof expectedVersion === 'number' && Number.isFinite(expectedVersion)) {
    if (trip.version !== expectedVersion) {
      throw new DomainError(
        `This trip was updated by another traveler (your version ${expectedVersion}, latest ${trip.version}). Synced latest data.`,
        409,
        trip
      );
    }
  }
}

export function toTripSummary(trip: Trip): TripCodeSummary {
  return {
    id: trip.id,
    name: trip.name,
    origin: trip.origin,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    baseCurrency: trip.baseCurrency,
    joinCode: trip.joinCode,
    memberCount: trip.members.length,
    status: trip.status,
  };
}

function normalizeRouteLegModes(stops: RouteStop[]): RouteStop[] {
  return stops.map((s, idx) => ({
    ...s,
    travelModeToNext: idx === stops.length - 1 ? null : s.travelModeToNext ?? 'car',
  }));
}

function appendUniqueUserId(existing: string[] | undefined, userId?: string | null): string[] {
  const base = Array.isArray(existing) ? existing.filter(Boolean) : [];
  if (userId && !base.includes(userId)) {
    return [...base, userId];
  }
  return base;
}

export interface CreateTripPayload {
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: CurrencyCode;
  adminName: string;
  initialTravelMode: TravelMode;
  ownerUserId?: string | null;
}

export function buildNewTrip(payload: CreateTripPayload): { trip: Trip; memberId: string } {
  const name = sanitizeString(payload.name, 100);
  const origin = sanitizeString(payload.origin, 80);
  const destination = sanitizeString(payload.destination, 80);
  const startDate = sanitizeString(payload.startDate, 20);
  const endDate = sanitizeString(payload.endDate, 20);
  const adminName = sanitizeString(payload.adminName, 60) || 'Trip Organizer';
  const baseCurrency = sanitizeString(payload.baseCurrency, 5) as CurrencyCode;
  const initialTravelMode = VALID_TRAVEL_MODES.includes(payload.initialTravelMode)
    ? payload.initialTravelMode
    : 'car';

  if (!name || !origin || !destination || !startDate || !endDate) {
    throw new DomainError('Trip name, origin, destination, and dates are required.', 400);
  }
  if (endDate < startDate) {
    throw new DomainError('End date cannot be earlier than start date.', 400);
  }
  if (!CURRENCIES[baseCurrency]) {
    throw new DomainError('Unsupported currency code.', 400);
  }

  const adminId = uid('mem');
  const nowIso = new Date().toISOString();
  const startIso = `${startDate}T08:00:00.000Z`;
  const coverIndex = Math.floor(Math.random() * COVER_IMAGES.length);
  const ownerId = payload.ownerUserId ? sanitizeString(payload.ownerUserId, 80) : null;

  const trip: Trip = {
    id: uid('trip'),
    ownerId,
    memberUserIds: ownerId ? [ownerId] : [],
    name,
    origin,
    destination,
    startDate,
    endDate,
    baseCurrency,
    joinCode: generateJoinCode(name),
    coverImage: COVER_IMAGES[coverIndex],
    status: 'active',
    closedAt: null,
    version: 1,
    updatedAt: nowIso,
    members: [
      {
        id: adminId,
        userId: ownerId,
        name: adminName,
        role: 'admin',
        joinedAt: startIso,
        leftAt: null,
        color: MEMBER_COLORS[0],
      },
    ],
    stops: [
      {
        id: uid('stop'),
        name: origin,
        arrivalAt: `${startDate}T09:00`,
        departureAt: `${startDate}T10:30`,
        notes: 'Starting point',
        travelModeToNext: initialTravelMode,
        legDurationText: '',
      },
      {
        id: uid('stop'),
        name: destination,
        arrivalAt: `${endDate}T14:00`,
        departureAt: `${endDate}T18:00`,
        notes: 'Final destination',
        travelModeToNext: null,
        legDurationText: '',
      },
    ],
    expenses: [],
    settledTransfers: {},
  };

  return { trip, memberId: adminId };
}

export const tripMutators = {
  join(
    trip: Trip,
    payload: { name: string; joinedAt?: string; userId?: string | null }
  ): { trip: Trip; memberId: string } {
    const memberName = sanitizeString(payload.name, 60);
    if (!memberName) {
      throw new DomainError('Your display name is required.', 400);
    }
    const cleanUserId = payload.userId ? sanitizeString(payload.userId, 80) : null;

    // Match by authenticated userId first, then case-insensitive display name
    const existingByUser = cleanUserId
      ? trip.members.find((m) => m.userId === cleanUserId)
      : undefined;
    const existingByName = trip.members.find(
      (m) => m.name.toLowerCase() === memberName.toLowerCase()
    );
    const existing = existingByUser ?? existingByName;

    if (existing) {
      const next = structuredClone(trip);
      next.memberUserIds = appendUniqueUserId(next.memberUserIds, cleanUserId);
      const target = next.members.find((m) => m.id === existing.id);
      if (target && cleanUserId && !target.userId) {
        target.userId = cleanUserId;
      }
      return { trip: next, memberId: existing.id };
    }

    if (trip.status === 'closed') {
      throw new DomainError('This trip is already closed for new members.', 400);
    }

    const joinedAt =
      payload.joinedAt && !Number.isNaN(Date.parse(payload.joinedAt))
        ? new Date(payload.joinedAt).toISOString()
        : new Date().toISOString();

    const memberId = uid('mem');
    const next = structuredClone(trip);
    next.memberUserIds = appendUniqueUserId(next.memberUserIds, cleanUserId);
    next.members.push({
      id: memberId,
      userId: cleanUserId,
      name: memberName,
      role: 'member',
      joinedAt,
      leftAt: null,
      color: MEMBER_COLORS[next.members.length % MEMBER_COLORS.length],
    });
    return { trip: next, memberId };
  },

  updateSettings(
    trip: Trip,
    actorId: string,
    payload: {
      name?: string;
      origin?: string;
      destination?: string;
      startDate?: string;
      endDate?: string;
      baseCurrency?: CurrencyCode;
      expectedVersion?: number;
    }
  ): Trip {
    assertAdmin(trip, actorId);
    assertVersion(trip, payload.expectedVersion);
    const next = structuredClone(trip);
    const name = sanitizeString(payload.name, 100);
    const origin = sanitizeString(payload.origin, 80);
    const destination = sanitizeString(payload.destination, 80);
    const startDate = sanitizeString(payload.startDate, 20);
    const endDate = sanitizeString(payload.endDate, 20);
    const baseCurrency = sanitizeString(payload.baseCurrency, 5) as CurrencyCode;

    if (name) next.name = name;
    if (origin) next.origin = origin;
    if (destination) next.destination = destination;
    if (startDate) next.startDate = startDate;
    if (endDate) next.endDate = endDate;
    if (next.endDate < next.startDate) {
      throw new DomainError('End date cannot be earlier than start date.', 400);
    }
    if (baseCurrency && CURRENCIES[baseCurrency]) {
      next.baseCurrency = baseCurrency;
    }
    return next;
  },

  changeCurrency(
    trip: Trip,
    actorId: string,
    payload: {
      baseCurrency: CurrencyCode;
      convertAmounts: boolean;
      exchangeRate?: number;
      expectedVersion?: number;
    }
  ): Trip {
    assertAdmin(trip, actorId);
    assertVersion(trip, payload.expectedVersion);
    const nextCurrency = sanitizeString(payload.baseCurrency, 5) as CurrencyCode;
    if (!CURRENCIES[nextCurrency]) {
      throw new DomainError('Unsupported currency code.', 400);
    }
    const next = structuredClone(trip);
    const oldCurrency = next.baseCurrency;
    if (nextCurrency !== oldCurrency && payload.convertAmounts !== false) {
      const rate =
        payload.exchangeRate !== undefined &&
        Number.isFinite(payload.exchangeRate) &&
        payload.exchangeRate > 0
          ? payload.exchangeRate
          : getDefaultExchangeRate(oldCurrency, nextCurrency);
      next.expenses = next.expenses.map((exp) =>
        convertExpenseCurrency(exp, oldCurrency, nextCurrency, rate)
      );
    }
    next.baseCurrency = nextCurrency;
    return next;
  },

  close(trip: Trip, actorId: string, expectedVersion?: number): Trip {
    assertAdmin(trip, actorId);
    assertVersion(trip, expectedVersion);
    const next = structuredClone(trip);
    next.status = 'closed';
    next.closedAt = new Date().toISOString();
    return next;
  },

  reopen(trip: Trip, actorId: string, expectedVersion?: number): Trip {
    assertAdmin(trip, actorId);
    assertVersion(trip, expectedVersion);
    const next = structuredClone(trip);
    next.status = 'active';
    next.closedAt = null;
    return next;
  },

  addMember(
    trip: Trip,
    actorId: string,
    payload: { name: string; role: MemberRole; joinedAt: string; leftAt: string | null }
  ): Trip {
    assertAdmin(trip, actorId);
    if (trip.status === 'closed') {
      throw new DomainError('Reopen the trip before adding members.', 400);
    }
    const name = sanitizeString(payload.name, 60);
    if (!name) throw new DomainError('Member name is required.', 400);

    const joinedAt =
      payload.joinedAt && !Number.isNaN(Date.parse(payload.joinedAt))
        ? new Date(payload.joinedAt).toISOString()
        : `${trip.startDate}T08:00:00.000Z`;
    const leftAt =
      payload.leftAt && !Number.isNaN(Date.parse(payload.leftAt))
        ? new Date(payload.leftAt).toISOString()
        : null;
    if (leftAt && Date.parse(leftAt) < Date.parse(joinedAt)) {
      throw new DomainError('Departure date cannot be earlier than join date.', 400);
    }

    const next = structuredClone(trip);
    next.members.push({
      id: uid('mem'),
      name,
      role: payload.role === 'admin' ? 'admin' : 'member',
      joinedAt,
      leftAt,
      color: MEMBER_COLORS[next.members.length % MEMBER_COLORS.length],
    });
    return next;
  },

  updateMember(
    trip: Trip,
    actorId: string,
    memberId: string,
    payload: {
      name?: string;
      role?: MemberRole;
      joinedAt?: string;
      leftAt?: string | null;
      expectedVersion?: number;
    }
  ): Trip {
    assertAdmin(trip, actorId);
    assertVersion(trip, payload.expectedVersion);
    const next = structuredClone(trip);
    const member = next.members.find((m) => m.id === memberId);
    if (!member) throw new DomainError('Member not found.', 404);

    if (typeof payload.name === 'string' && payload.name.trim()) {
      member.name = sanitizeString(payload.name, 60);
    }
    if (payload.role === 'admin' || payload.role === 'member') {
      const admins = next.members.filter((m) => m.role === 'admin');
      if (member.role === 'admin' && payload.role === 'member' && admins.length <= 1) {
        throw new DomainError('Trip must retain at least one Trip Admin.', 400);
      }
      member.role = payload.role;
    }
    if (payload.joinedAt && !Number.isNaN(Date.parse(payload.joinedAt))) {
      member.joinedAt = new Date(payload.joinedAt).toISOString();
    }
    if (payload.leftAt === null) {
      member.leftAt = null;
    } else if (typeof payload.leftAt === 'string' && payload.leftAt.trim()) {
      if (Number.isNaN(Date.parse(payload.leftAt))) {
        throw new DomainError('Invalid exit date.', 400);
      }
      member.leftAt = new Date(payload.leftAt).toISOString();
    }
    if (member.leftAt && Date.parse(member.leftAt) < Date.parse(member.joinedAt)) {
      throw new DomainError('Exit date cannot be earlier than join date.', 400);
    }
    return next;
  },

  addStop(
    trip: Trip,
    actorId: string,
    payload: {
      name: string;
      arrivalAt: string;
      departureAt: string;
      notes: string;
      travelModeToNext: TravelMode;
      legDurationText: string;
      insertAtIndex?: number;
      lat?: number | null;
      lng?: number | null;
      placeId?: string | null;
      formattedAddress?: string | null;
    }
  ): Trip {
    if (!getActor(trip, actorId)) {
      throw new DomainError('Select a member profile to edit route stops.', 403);
    }
    const name = sanitizeString(payload.name, 100);
    if (!name) throw new DomainError('Stop name is required.', 400);

    const next = structuredClone(trip);
    const lat = sanitizeCoord(payload.lat, -90, 90);
    const lng = sanitizeCoord(payload.lng, -180, 180);
    const placeId = sanitizeString(payload.placeId, 160) || null;
    const formattedAddress = sanitizeString(payload.formattedAddress, 240) || null;

    const newStop: RouteStop = {
      id: uid('stop'),
      name,
      arrivalAt: sanitizeString(payload.arrivalAt, 32) || `${next.startDate}T12:00`,
      departureAt: sanitizeString(payload.departureAt, 32) || `${next.startDate}T15:00`,
      notes: sanitizeString(payload.notes, 300),
      travelModeToNext: VALID_TRAVEL_MODES.includes(payload.travelModeToNext)
        ? payload.travelModeToNext
        : 'car',
      legDurationText: sanitizeString(payload.legDurationText, 40),
      ...(lat !== null && lng !== null ? { lat, lng } : {}),
      ...(placeId ? { placeId } : {}),
      ...(formattedAddress ? { formattedAddress } : {}),
    };

    const insertIdx =
      typeof payload.insertAtIndex === 'number'
        ? Math.max(0, Math.min(next.stops.length, Math.floor(payload.insertAtIndex)))
        : next.stops.length;

    next.stops.splice(insertIdx, 0, newStop);
    next.stops = normalizeRouteLegModes(next.stops);
    if (next.stops.length >= 2) {
      next.origin = next.stops[0].name;
      next.destination = next.stops[next.stops.length - 1].name;
    }
    return next;
  },

  updateStop(
    trip: Trip,
    actorId: string,
    stopId: string,
    payload: {
      name?: string;
      arrivalAt?: string;
      departureAt?: string;
      notes?: string;
      travelModeToNext?: TravelMode | null;
      legDurationText?: string;
      lat?: number | null;
      lng?: number | null;
      placeId?: string | null;
      formattedAddress?: string | null;
      expectedVersion?: number;
    }
  ): Trip {
    if (!getActor(trip, actorId)) {
      throw new DomainError('Select a member profile to update stops.', 403);
    }
    assertVersion(trip, payload.expectedVersion);

    const next = structuredClone(trip);
    const idx = next.stops.findIndex((s) => s.id === stopId);
    if (idx === -1) throw new DomainError('Stop not found.', 404);

    const current = next.stops[idx];
    const isLast = idx === next.stops.length - 1;
    next.stops[idx] = {
      ...current,
      name:
        typeof payload.name === 'string' && payload.name.trim()
          ? sanitizeString(payload.name, 100)
          : current.name,
      arrivalAt:
        typeof payload.arrivalAt === 'string'
          ? sanitizeString(payload.arrivalAt, 32)
          : current.arrivalAt,
      departureAt:
        typeof payload.departureAt === 'string'
          ? sanitizeString(payload.departureAt, 32)
          : current.departureAt,
      notes:
        typeof payload.notes === 'string' ? sanitizeString(payload.notes, 300) : current.notes,
      legDurationText:
        typeof payload.legDurationText === 'string'
          ? sanitizeString(payload.legDurationText, 40)
          : current.legDurationText,
      travelModeToNext: isLast
        ? null
        : payload.travelModeToNext && VALID_TRAVEL_MODES.includes(payload.travelModeToNext)
          ? payload.travelModeToNext
          : current.travelModeToNext ?? 'car',
      lat:
        payload.lat === null
          ? null
          : payload.lat !== undefined
            ? sanitizeCoord(payload.lat, -90, 90)
            : current.lat ?? null,
      lng:
        payload.lng === null
          ? null
          : payload.lng !== undefined
            ? sanitizeCoord(payload.lng, -180, 180)
            : current.lng ?? null,
      placeId:
        payload.placeId === null
          ? null
          : typeof payload.placeId === 'string'
            ? sanitizeString(payload.placeId, 160) || null
            : current.placeId ?? null,
      formattedAddress:
        payload.formattedAddress === null
          ? null
          : typeof payload.formattedAddress === 'string'
            ? sanitizeString(payload.formattedAddress, 240) || null
            : current.formattedAddress ?? null,
    };
    if (next.stops.length >= 2) {
      next.origin = next.stops[0].name;
      next.destination = next.stops[next.stops.length - 1].name;
    }
    return next;
  },

  reorderStop(
    trip: Trip,
    actorId: string,
    stopId: string,
    direction: 'up' | 'down',
    orderedStopIds?: string[]
  ): Trip {
    if (!getActor(trip, actorId)) {
      throw new DomainError('Select a member profile to reorder stops.', 403);
    }
    const next = structuredClone(trip);

    if (Array.isArray(orderedStopIds)) {
      const map = new Map(next.stops.map((s) => [s.id, s]));
      const reordered: RouteStop[] = [];
      for (const id of orderedStopIds) {
        const found = map.get(id);
        if (found) reordered.push(found);
      }
      if (reordered.length !== next.stops.length) {
        throw new DomainError('Invalid stop reorder list.', 400);
      }
      next.stops = reordered;
    } else {
      const idx = next.stops.findIndex((s) => s.id === stopId);
      if (idx === -1) throw new DomainError('Stop not found.', 404);
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx >= 0 && targetIdx < next.stops.length) {
        const [item] = next.stops.splice(idx, 1);
        next.stops.splice(targetIdx, 0, item);
      }
    }

    next.stops = normalizeRouteLegModes(next.stops);
    if (next.stops.length >= 2) {
      next.origin = next.stops[0].name;
      next.destination = next.stops[next.stops.length - 1].name;
    }
    return next;
  },

  deleteStop(trip: Trip, actorId: string, stopId: string): Trip {
    if (!getActor(trip, actorId)) {
      throw new DomainError('Select a member profile to remove stops.', 403);
    }
    if (trip.stops.length <= 2) {
      throw new DomainError('A route must keep at least an Origin and a Destination.', 400);
    }
    if (!trip.stops.some((s) => s.id === stopId)) {
      throw new DomainError('Stop not found.', 404);
    }
    const next = structuredClone(trip);
    next.stops = normalizeRouteLegModes(next.stops.filter((s) => s.id !== stopId));
    next.expenses = next.expenses.map((exp) =>
      exp.stopId === stopId ? { ...exp, stopId: null } : exp
    );
    if (next.stops.length >= 2) {
      next.origin = next.stops[0].name;
      next.destination = next.stops[next.stops.length - 1].name;
    }
    return next;
  },

  addExpense(
    trip: Trip,
    actorId: string,
    payload: {
      title: string;
      amountMinor: number;
      category: ExpenseCategory;
      occurredAt: string;
      paidByMemberId: string;
      splitMode: SplitMode;
      participantIds: string[];
      exactSharesMinor: Record<string, number>;
      isUpfront: boolean;
      overriddenMemberIds: string[];
      stopId: string | null;
      notes: string;
    }
  ): Trip {
    const actor = getActor(trip, actorId);
    if (!actor) throw new DomainError('Select a member profile to log expenses.', 403);
    if (trip.status === 'closed') {
      throw new DomainError('Trip is closed & settled. Reopen it to add expenses.', 400);
    }

    const title = sanitizeString(payload.title, 120);
    const amountMinor = Math.round(Number(payload.amountMinor));
    if (!title) throw new DomainError('Expense title is required.', 400);
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new DomainError('Expense amount must be greater than zero.', 400);
    }
    if (!trip.members.some((m) => m.id === payload.paidByMemberId)) {
      throw new DomainError('Paid by member is invalid.', 400);
    }
    if (!payload.occurredAt || Number.isNaN(Date.parse(payload.occurredAt))) {
      throw new DomainError('Valid expense date & time is required.', 400);
    }
    const overriddenMemberIds = Array.isArray(payload.overriddenMemberIds)
      ? payload.overriddenMemberIds.filter((x): x is string => typeof x === 'string')
      : [];
    if (overriddenMemberIds.length > 0 && actor.role !== 'admin') {
      throw new DomainError(
        'Only a Trip Admin can override mid-trip join or exit eligibility rules.',
        403
      );
    }

    const rawStopId =
      typeof payload.stopId === 'string' && payload.stopId.trim() ? payload.stopId.trim() : null;
    const stopId = rawStopId && trip.stops.some((s) => s.id === rawStopId) ? rawStopId : null;

    const expense: Expense = {
      id: uid('exp'),
      title,
      amountMinor,
      category: EXPENSE_CATEGORIES.includes(payload.category) ? payload.category : 'Other',
      occurredAt: new Date(payload.occurredAt).toISOString(),
      paidByMemberId: payload.paidByMemberId,
      splitMode: payload.splitMode === 'exact' ? 'exact' : 'equal',
      participantIds: Array.isArray(payload.participantIds)
        ? payload.participantIds.filter((x): x is string => typeof x === 'string')
        : [],
      exactSharesMinor: sanitizeExactShares(payload.exactSharesMinor),
      isUpfront: Boolean(payload.isUpfront),
      overriddenMemberIds,
      stopId,
      notes: sanitizeString(payload.notes, 300),
      createdByMemberId: actor.id,
      createdAt: new Date().toISOString(),
    };

    const shareCheck = computeExpenseShares(expense, trip.members);
    if (shareCheck.validationError) {
      throw new DomainError(shareCheck.validationError, 400);
    }

    const next = structuredClone(trip);
    next.expenses.unshift(expense);
    return next;
  },

  updateExpense(
    trip: Trip,
    actorId: string,
    expenseId: string,
    payload: {
      title?: string;
      amountMinor?: number;
      category?: ExpenseCategory;
      occurredAt?: string;
      paidByMemberId?: string;
      splitMode?: SplitMode;
      participantIds?: string[];
      exactSharesMinor?: Record<string, number>;
      isUpfront?: boolean;
      overriddenMemberIds?: string[];
      stopId?: string | null;
      notes?: string;
      expectedVersion?: number;
    }
  ): Trip {
    const actor = getActor(trip, actorId);
    if (!actor) throw new DomainError('Select a member profile to edit expenses.', 403);
    assertVersion(trip, payload.expectedVersion);
    if (trip.status === 'closed') {
      throw new DomainError('Trip is closed. Reopen it to edit expenses.', 400);
    }

    const next = structuredClone(trip);
    const idx = next.expenses.findIndex((e) => e.id === expenseId);
    if (idx === -1) throw new DomainError('Expense not found.', 404);
    const current = next.expenses[idx];

    const overriddenMemberIds = Array.isArray(payload.overriddenMemberIds)
      ? payload.overriddenMemberIds.filter((x): x is string => typeof x === 'string')
      : current.overriddenMemberIds;
    if (overriddenMemberIds.length > 0 && actor.role !== 'admin') {
      throw new DomainError(
        'Only a Trip Admin can override mid-trip join or exit eligibility rules.',
        403
      );
    }

    const rawStopId =
      payload.stopId === null
        ? null
        : typeof payload.stopId === 'string' && payload.stopId.trim()
          ? payload.stopId.trim()
          : current.stopId;
    const stopId = rawStopId && next.stops.some((s) => s.id === rawStopId) ? rawStopId : null;

    const updatedExpense: Expense = {
      ...current,
      title:
        typeof payload.title === 'string' && payload.title.trim()
          ? sanitizeString(payload.title, 120)
          : current.title,
      amountMinor:
        payload.amountMinor !== undefined
          ? Math.round(Number(payload.amountMinor))
          : current.amountMinor,
      category:
        payload.category && EXPENSE_CATEGORIES.includes(payload.category)
          ? payload.category
          : current.category,
      occurredAt:
        payload.occurredAt && !Number.isNaN(Date.parse(payload.occurredAt))
          ? new Date(payload.occurredAt).toISOString()
          : current.occurredAt,
      paidByMemberId:
        payload.paidByMemberId && next.members.some((m) => m.id === payload.paidByMemberId)
          ? payload.paidByMemberId
          : current.paidByMemberId,
      splitMode:
        payload.splitMode === 'equal' || payload.splitMode === 'exact'
          ? payload.splitMode
          : current.splitMode,
      participantIds: Array.isArray(payload.participantIds)
        ? payload.participantIds.filter((x): x is string => typeof x === 'string')
        : current.participantIds,
      exactSharesMinor:
        payload.exactSharesMinor !== undefined
          ? sanitizeExactShares(payload.exactSharesMinor)
          : current.exactSharesMinor,
      isUpfront: typeof payload.isUpfront === 'boolean' ? payload.isUpfront : current.isUpfront,
      overriddenMemberIds,
      stopId,
      notes: typeof payload.notes === 'string' ? sanitizeString(payload.notes, 300) : current.notes,
    };

    if (!Number.isInteger(updatedExpense.amountMinor) || updatedExpense.amountMinor <= 0) {
      throw new DomainError('Expense amount must be greater than zero.', 400);
    }
    const shareCheck = computeExpenseShares(updatedExpense, next.members);
    if (shareCheck.validationError) {
      throw new DomainError(shareCheck.validationError, 400);
    }

    next.expenses[idx] = updatedExpense;
    return next;
  },

  deleteExpense(trip: Trip, actorId: string, expenseId: string): Trip {
    const actor = getActor(trip, actorId);
    if (!actor) throw new DomainError('Select a member profile to delete expenses.', 403);
    if (trip.status === 'closed') {
      throw new DomainError('Trip is closed. Reopen it to delete expenses.', 400);
    }
    const existing = trip.expenses.find((e) => e.id === expenseId);
    if (!existing) throw new DomainError('Expense not found.', 404);
    if (actor.role !== 'admin' && existing.createdByMemberId !== actor.id) {
      throw new DomainError('Only the Trip Admin or expense creator can delete this.', 403);
    }

    const next = structuredClone(trip);
    next.expenses = next.expenses.filter((e) => e.id !== expenseId);
    return next;
  },

  toggleSettlement(trip: Trip, actorId: string, transferKey: string): Trip {
    const actor = getActor(trip, actorId);
    if (!actor) throw new DomainError('Select a member profile to mark transfers.', 403);
    const key = sanitizeString(transferKey, 140);
    if (!key || !key.includes('->')) {
      throw new DomainError('Valid transfer key is required.', 400);
    }
    const next = structuredClone(trip);
    next.settledTransfers = next.settledTransfers ?? {};
    if (next.settledTransfers[key]) {
      delete next.settledTransfers[key];
    } else {
      next.settledTransfers[key] = {
        settledAt: new Date().toISOString(),
        settledByMemberId: actor.id,
      };
    }
    return next;
  },
};
