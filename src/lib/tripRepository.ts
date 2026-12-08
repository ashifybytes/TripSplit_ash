import {
  CURRENCIES,
  EXPENSE_CATEGORIES,
  computeExpenseShares,
  convertExpenseCurrency,
  getDefaultExchangeRate,
} from '../shared/accounting.ts';
import {
  COVER_IMAGES,
  MEMBER_COLORS,
  buildInitialSeedTrips,
} from '../shared/seedData.ts';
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
} from '../shared/types.ts';
import { ApiError } from './apiTypes.ts';
import type { JoinCodePreview } from './apiTypes.ts';
import { getSupabaseClient } from './supabase.ts';

const VALID_TRAVEL_MODES: TravelMode[] = ['car', 'bus', 'train', 'flight', 'bike', 'walk'];
const LOCAL_STORAGE_KEY = 'tripsplit_local_trips_v1';
const BROADCAST_CHANNEL_NAME = 'tripsplit_local_sync_v1';

interface SupabaseTripRow {
  id: string;
  name: string;
  origin: string;
  destination: string;
  start_date: string;
  end_date: string;
  base_currency: CurrencyCode;
  join_code: string;
  cover_image: string;
  status: 'active' | 'closed';
  closed_at: string | null;
  version: number;
  updated_at: string;
  owner_id?: string | null;
  member_user_ids?: string[] | null;
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  settled_transfers: Record<string, { settledAt: string; settledByMemberId: string }>;
}

function normalizeUserIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  for (const item of ids) {
    if (typeof item === 'string' && item.trim()) {
      seen.add(item.trim());
    }
  }
  return Array.from(seen);
}

function rowToTrip(row: SupabaseTripRow): Trip {
  const members = Array.isArray(row.members) ? row.members : [];
  const memberUserIds = normalizeUserIds([
    ...(row.member_user_ids ?? []),
    ...(row.owner_id ? [row.owner_id] : []),
    ...members.map((m) => m.userId).filter((id): id is string => Boolean(id)),
  ]);

  return {
    id: row.id,
    name: row.name,
    origin: row.origin,
    destination: row.destination,
    startDate: row.start_date,
    endDate: row.end_date,
    baseCurrency: row.base_currency,
    joinCode: row.join_code,
    coverImage: row.cover_image || COVER_IMAGES[0],
    status: row.status,
    closedAt: row.closed_at,
    version: row.version ?? 1,
    updatedAt: row.updated_at,
    ownerId: row.owner_id ?? null,
    memberUserIds,
    members,
    stops: Array.isArray(row.stops) ? row.stops : [],
    expenses: Array.isArray(row.expenses) ? row.expenses : [],
    settledTransfers: row.settled_transfers ?? {},
  };
}

function tripToRow(trip: Trip): SupabaseTripRow {
  const memberUserIds = normalizeUserIds([
    ...(trip.memberUserIds ?? []),
    ...(trip.ownerId ? [trip.ownerId] : []),
    ...trip.members.map((m) => m.userId).filter((id): id is string => Boolean(id)),
  ]);

  return {
    id: trip.id,
    name: trip.name,
    origin: trip.origin,
    destination: trip.destination,
    start_date: trip.startDate,
    end_date: trip.endDate,
    base_currency: trip.baseCurrency,
    join_code: trip.joinCode,
    cover_image: trip.coverImage,
    status: trip.status,
    closed_at: trip.closedAt,
    version: trip.version,
    updated_at: trip.updatedAt,
    owner_id: trip.ownerId ?? null,
    member_user_ids: memberUserIds,
    members: trip.members,
    stops: trip.stops,
    expenses: trip.expenses,
    settled_transfers: trip.settledTransfers,
  };
}

async function getCurrentAuthUserId(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client.auth.getUser();
    if (error) return null;
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

function uid(prefix: string): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function generateJoinCode(name: string): string {
  const letters = name
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(3, 'T');
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  const digits = 1000 + (bytes[0] % 9000);
  return `${letters}-${digits}`;
}

function sanitizeString(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

function sanitizeCoord(input: unknown, min: number, max: number): number | null {
  if (typeof input !== 'number' || !Number.isFinite(input)) return null;
  if (input < min || input > max) return null;
  return input;
}

function sanitizeExactShares(input: unknown): Record<string, number> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (!key.trim()) continue;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0) {
      throw new ApiError('Exact shares must be valid non-negative numbers.', 400);
    }
    result[key] = Math.round(num);
  }
  return result;
}

function getActor(trip: Trip, actorId: string): TripMember | null {
  if (!actorId) return null;
  return trip.members.find((m) => m.id === actorId) ?? null;
}

function assertAdmin(trip: Trip, actorId: string): TripMember {
  const actor = getActor(trip, actorId);
  if (!actor) {
    throw new ApiError('Acting member identity is required.', 403);
  }
  if (actor.role !== 'admin') {
    throw new ApiError('Only a Trip Admin can perform this action.', 403);
  }
  return actor;
}

function assertVersion(trip: Trip, expectedVersion?: number): void {
  if (typeof expectedVersion === 'number' && Number.isFinite(expectedVersion)) {
    if (trip.version !== expectedVersion) {
      throw new ApiError(
        `This trip was updated by another traveler (your version ${expectedVersion}, latest ${trip.version}). Synced latest data.`,
        409,
        trip
      );
    }
  }
}

export function buildNewTrip(
  payload: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
    adminName: string;
    initialTravelMode: TravelMode;
  },
  ownerUserId?: string | null
): { trip: Trip; memberId: string } {
  const name = sanitizeString(payload.name, 100);
  const origin = sanitizeString(payload.origin, 80);
  const destination = sanitizeString(payload.destination, 80);
  const startDate = sanitizeString(payload.startDate, 20);
  const endDate = sanitizeString(payload.endDate, 20);
  const adminName = sanitizeString(payload.adminName, 60) || 'Trip Organizer';
  const baseCurrency = payload.baseCurrency;
  const initialTravelMode = VALID_TRAVEL_MODES.includes(payload.initialTravelMode)
    ? payload.initialTravelMode
    : 'car';

  if (!name || !origin || !destination || !startDate || !endDate) {
    throw new ApiError('Trip name, origin, destination, and dates are required.', 400);
  }
  if (endDate < startDate) {
    throw new ApiError('End date cannot be earlier than start date.', 400);
  }
  if (!CURRENCIES[baseCurrency]) {
    throw new ApiError('Unsupported currency code.', 400);
  }

  const adminId = uid('mem');
  const nowIso = new Date().toISOString();
  const startIso = `${startDate}T08:00:00.000Z`;
  const coverIndex = Math.floor(Math.random() * COVER_IMAGES.length);
  const normalizedUserId = ownerUserId && ownerUserId.trim() ? ownerUserId.trim() : null;

  const trip: Trip = {
    id: uid('trip'),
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
    ownerId: normalizedUserId,
    memberUserIds: normalizedUserId ? [normalizedUserId] : [],
    members: [
      {
        id: adminId,
        name: adminName,
        role: 'admin',
        joinedAt: startIso,
        leftAt: null,
        color: MEMBER_COLORS[0],
        ...(normalizedUserId ? { userId: normalizedUserId } : {}),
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

function toPreview(trip: Trip): JoinCodePreview {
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

// Pure deterministic mutators shared across Supabase and Local Fallback stores
export const mutators = {
  join(
    trip: Trip,
    payload: { name: string; joinedAt?: string; userId?: string | null }
  ): { trip: Trip; memberId: string } {
    const memberName = sanitizeString(payload.name, 60);
    if (!memberName) {
      throw new ApiError('Your display name is required.', 400);
    }

    const normalizedUserId =
      payload.userId && payload.userId.trim() ? payload.userId.trim() : null;
    const next = structuredClone(trip);
    next.memberUserIds = normalizeUserIds([
      ...(next.memberUserIds ?? []),
      ...(next.ownerId ? [next.ownerId] : []),
      ...(normalizedUserId ? [normalizedUserId] : []),
    ]);

    const existing =
      (normalizedUserId
        ? next.members.find((m) => m.userId === normalizedUserId)
        : undefined) ??
      next.members.find((m) => m.name.toLowerCase() === memberName.toLowerCase());

    if (existing) {
      if (normalizedUserId && !existing.userId) {
        existing.userId = normalizedUserId;
      }
      return { trip: next, memberId: existing.id };
    }
    if (next.status === 'closed') {
      throw new ApiError('This trip is already closed for new members.', 400);
    }

    const joinedAt =
      payload.joinedAt && !Number.isNaN(Date.parse(payload.joinedAt))
        ? new Date(payload.joinedAt).toISOString()
        : new Date().toISOString();

    const memberId = uid('mem');
    next.members.push({
      id: memberId,
      name: memberName,
      role: 'member',
      joinedAt,
      leftAt: null,
      color: MEMBER_COLORS[next.members.length % MEMBER_COLORS.length],
      ...(normalizedUserId ? { userId: normalizedUserId } : {}),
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

    if (name) next.name = name;
    if (origin) next.origin = origin;
    if (destination) next.destination = destination;
    if (startDate) next.startDate = startDate;
    if (endDate) next.endDate = endDate;
    if (next.endDate < next.startDate) {
      throw new ApiError('End date cannot be earlier than start date.', 400);
    }
    if (payload.baseCurrency && CURRENCIES[payload.baseCurrency]) {
      next.baseCurrency = payload.baseCurrency;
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
    if (!CURRENCIES[payload.baseCurrency]) {
      throw new ApiError('Unsupported currency code.', 400);
    }
    const next = structuredClone(trip);
    const oldCurrency = next.baseCurrency;
    const nextCurrency = payload.baseCurrency;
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

  close(trip: Trip, actorId: string): Trip {
    assertAdmin(trip, actorId);
    const next = structuredClone(trip);
    next.status = 'closed';
    next.closedAt = new Date().toISOString();
    return next;
  },

  reopen(trip: Trip, actorId: string): Trip {
    assertAdmin(trip, actorId);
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
      throw new ApiError('Reopen the trip before adding members.', 400);
    }
    const name = sanitizeString(payload.name, 60);
    if (!name) throw new ApiError('Member name is required.', 400);

    const joinedAt =
      payload.joinedAt && !Number.isNaN(Date.parse(payload.joinedAt))
        ? new Date(payload.joinedAt).toISOString()
        : `${trip.startDate}T08:00:00.000Z`;
    const leftAt =
      payload.leftAt && !Number.isNaN(Date.parse(payload.leftAt))
        ? new Date(payload.leftAt).toISOString()
        : null;
    if (leftAt && Date.parse(leftAt) < Date.parse(joinedAt)) {
      throw new ApiError('Departure date cannot be earlier than join date.', 400);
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
    payload: { name?: string; role?: MemberRole; joinedAt?: string; leftAt?: string | null }
  ): Trip {
    assertAdmin(trip, actorId);
    const next = structuredClone(trip);
    const member = next.members.find((m) => m.id === memberId);
    if (!member) throw new ApiError('Member not found.', 404);

    if (typeof payload.name === 'string' && payload.name.trim()) {
      member.name = sanitizeString(payload.name, 60);
    }
    if (payload.role === 'admin' || payload.role === 'member') {
      const admins = next.members.filter((m) => m.role === 'admin');
      if (member.role === 'admin' && payload.role === 'member' && admins.length <= 1) {
        throw new ApiError('Trip must retain at least one Trip Admin.', 400);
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
        throw new ApiError('Invalid exit date.', 400);
      }
      member.leftAt = new Date(payload.leftAt).toISOString();
    }
    if (member.leftAt && Date.parse(member.leftAt) < Date.parse(member.joinedAt)) {
      throw new ApiError('Exit date cannot be earlier than join date.', 400);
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
      throw new ApiError('Select a member profile to edit route stops.', 403);
    }
    const name = sanitizeString(payload.name, 100);
    if (!name) throw new ApiError('Stop name is required.', 400);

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
    next.stops = next.stops.map((s, idx) => ({
      ...s,
      travelModeToNext: idx === next.stops.length - 1 ? null : s.travelModeToNext ?? 'car',
    }));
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
    }
  ): Trip {
    if (!getActor(trip, actorId)) {
      throw new ApiError('Select a member profile to update stops.', 403);
    }
    const next = structuredClone(trip);
    const idx = next.stops.findIndex((s) => s.id === stopId);
    if (idx === -1) throw new ApiError('Stop not found.', 404);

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

  reorderStop(trip: Trip, actorId: string, stopId: string, direction: 'up' | 'down'): Trip {
    if (!getActor(trip, actorId)) {
      throw new ApiError('Select a member profile to reorder stops.', 403);
    }
    const next = structuredClone(trip);
    const idx = next.stops.findIndex((s) => s.id === stopId);
    if (idx === -1) throw new ApiError('Stop not found.', 404);
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx >= 0 && targetIdx < next.stops.length) {
      const [item] = next.stops.splice(idx, 1);
      next.stops.splice(targetIdx, 0, item);
    }
    next.stops = next.stops.map((s, i) => ({
      ...s,
      travelModeToNext: i === next.stops.length - 1 ? null : s.travelModeToNext ?? 'car',
    }));
    if (next.stops.length >= 2) {
      next.origin = next.stops[0].name;
      next.destination = next.stops[next.stops.length - 1].name;
    }
    return next;
  },

  deleteStop(trip: Trip, actorId: string, stopId: string): Trip {
    if (!getActor(trip, actorId)) {
      throw new ApiError('Select a member profile to remove stops.', 403);
    }
    if (trip.stops.length <= 2) {
      throw new ApiError('A route must keep at least an Origin and a Destination.', 400);
    }
    if (!trip.stops.some((s) => s.id === stopId)) {
      throw new ApiError('Stop not found.', 404);
    }
    const next = structuredClone(trip);
    next.stops = next.stops
      .filter((s) => s.id !== stopId)
      .map((s, idx, arr) => ({
        ...s,
        travelModeToNext: idx === arr.length - 1 ? null : s.travelModeToNext ?? 'car',
      }));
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
    if (!actor) throw new ApiError('Select a member profile to log expenses.', 403);
    if (trip.status === 'closed') {
      throw new ApiError('Trip is closed & settled. Reopen it to add expenses.', 400);
    }

    const title = sanitizeString(payload.title, 120);
    const amountMinor = Math.round(Number(payload.amountMinor));
    if (!title) throw new ApiError('Expense title is required.', 400);
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new ApiError('Expense amount must be greater than zero.', 400);
    }
    if (!trip.members.some((m) => m.id === payload.paidByMemberId)) {
      throw new ApiError('Paid by member is invalid.', 400);
    }
    if (!payload.occurredAt || Number.isNaN(Date.parse(payload.occurredAt))) {
      throw new ApiError('Valid expense date & time is required.', 400);
    }
    if ((payload.overriddenMemberIds ?? []).length > 0 && actor.role !== 'admin') {
      throw new ApiError(
        'Only a Trip Admin can override mid-trip join or exit eligibility rules.',
        403
      );
    }

    const stopId =
      payload.stopId && trip.stops.some((s) => s.id === payload.stopId) ? payload.stopId : null;

    const expense: Expense = {
      id: uid('exp'),
      title,
      amountMinor,
      category: EXPENSE_CATEGORIES.includes(payload.category) ? payload.category : 'Other',
      occurredAt: new Date(payload.occurredAt).toISOString(),
      paidByMemberId: payload.paidByMemberId,
      splitMode: payload.splitMode === 'exact' ? 'exact' : 'equal',
      participantIds: Array.isArray(payload.participantIds) ? payload.participantIds : [],
      exactSharesMinor: sanitizeExactShares(payload.exactSharesMinor),
      isUpfront: Boolean(payload.isUpfront),
      overriddenMemberIds: Array.isArray(payload.overriddenMemberIds)
        ? payload.overriddenMemberIds
        : [],
      stopId,
      notes: sanitizeString(payload.notes, 300),
      createdByMemberId: actor.id,
      createdAt: new Date().toISOString(),
    };

    const shareCheck = computeExpenseShares(expense, trip.members);
    if (shareCheck.validationError) {
      throw new ApiError(shareCheck.validationError, 400);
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
    }
  ): Trip {
    const actor = getActor(trip, actorId);
    if (!actor) throw new ApiError('Select a member profile to edit expenses.', 403);
    if (trip.status === 'closed') {
      throw new ApiError('Trip is closed. Reopen it to edit expenses.', 400);
    }

    const next = structuredClone(trip);
    const idx = next.expenses.findIndex((e) => e.id === expenseId);
    if (idx === -1) throw new ApiError('Expense not found.', 404);
    const current = next.expenses[idx];

    const overriddenMemberIds = Array.isArray(payload.overriddenMemberIds)
      ? payload.overriddenMemberIds
      : current.overriddenMemberIds;
    if (overriddenMemberIds.length > 0 && actor.role !== 'admin') {
      throw new ApiError(
        'Only a Trip Admin can override mid-trip join or exit eligibility rules.',
        403
      );
    }

    const rawStopId = payload.stopId !== undefined ? payload.stopId : current.stopId;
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
        ? payload.participantIds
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
      throw new ApiError('Expense amount must be greater than zero.', 400);
    }
    const shareCheck = computeExpenseShares(updatedExpense, next.members);
    if (shareCheck.validationError) {
      throw new ApiError(shareCheck.validationError, 400);
    }

    next.expenses[idx] = updatedExpense;
    return next;
  },

  deleteExpense(trip: Trip, actorId: string, expenseId: string): Trip {
    const actor = getActor(trip, actorId);
    if (!actor) throw new ApiError('Select a member profile to delete expenses.', 403);
    if (trip.status === 'closed') {
      throw new ApiError('Trip is closed. Reopen it to delete expenses.', 400);
    }
    const existing = trip.expenses.find((e) => e.id === expenseId);
    if (!existing) throw new ApiError('Expense not found.', 404);
    if (actor.role !== 'admin' && existing.createdByMemberId !== actor.id) {
      throw new ApiError('Only the Trip Admin or expense creator can delete this.', 403);
    }

    const next = structuredClone(trip);
    next.expenses = next.expenses.filter((e) => e.id !== expenseId);
    return next;
  },

  toggleSettlement(trip: Trip, actorId: string, transferKey: string): Trip {
    const actor = getActor(trip, actorId);
    if (!actor) throw new ApiError('Select a member profile to mark transfers.', 403);
    const key = sanitizeString(transferKey, 140);
    if (!key || !key.includes('->')) {
      throw new ApiError('Valid transfer key is required.', 400);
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

// ============================================================================
// 1. Supabase PostgreSQL + Realtime Repository
// ============================================================================

async function ensureSupabaseSeeded(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { count, error } = await client
    .from('trips')
    .select('id', { count: 'exact', head: true });
  if (error) {
    throw new ApiError(`Supabase query failed: ${error.message}`, 500);
  }
  if (count === 0) {
    const seedRows = buildInitialSeedTrips().map(tripToRow);
    const { error: seedError } = await client
      .from('trips')
      .upsert(seedRows, { onConflict: 'id', ignoreDuplicates: true });
    if (seedError) {
      throw new ApiError(`Failed to initialize sample trip: ${seedError.message}`, 500);
    }
  }
}

export const supabaseRepository = {
  async fetchTrips(): Promise<Trip[]> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);
    await ensureSupabaseSeeded();
    const { data, error } = await client
      .from('trips')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) throw new ApiError(error.message, 500);
    return (data as SupabaseTripRow[]).map(rowToTrip);
  },

  async fetchTrip(tripId: string): Promise<Trip> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);
    const { data, error } = await client
      .from('trips')
      .select('*')
      .eq('id', tripId)
      .maybeSingle();
    if (error) throw new ApiError(error.message, 500);
    if (!data) throw new ApiError('Trip not found.', 404);
    return rowToTrip(data as SupabaseTripRow);
  },

  async lookupTripByCode(joinCode: string): Promise<JoinCodePreview> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);
    const normalized = joinCode.trim().toUpperCase();
    const { data, error } = await client
      .from('trips')
      .select('*')
      .ilike('join_code', normalized)
      .maybeSingle();
    if (error) throw new ApiError(error.message, 500);
    if (!data) throw new ApiError('No trip found matching that join code.', 404);
    return toPreview(rowToTrip(data as SupabaseTripRow));
  },

  async createTrip(payload: Parameters<typeof buildNewTrip>[0]): Promise<{ trip: Trip; memberId: string }> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);
    const userId = await getCurrentAuthUserId();
    const { trip, memberId } = buildNewTrip(payload, userId);
    const { data, error } = await client
      .from('trips')
      .insert(tripToRow(trip))
      .select('*')
      .single();
    if (error) throw new ApiError(error.message, 500);
    return { trip: rowToTrip(data as SupabaseTripRow), memberId };
  },

  async mutateWithCas(
    tripId: string,
    mutator: (latest: Trip) => Trip,
    options?: { retryOnConflict?: boolean }
  ): Promise<Trip> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);

    const maxAttempts = options?.retryOnConflict ? 4 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const current = await this.fetchTrip(tripId);
      const next = mutator(current);
      next.version = current.version + 1;
      next.updatedAt = new Date().toISOString();

      const { data, error } = await client
        .from('trips')
        .update(tripToRow(next))
        .eq('id', tripId)
        .eq('version', current.version)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new ApiError(error.message, 500);
      }
      if (data) {
        return rowToTrip(data as SupabaseTripRow);
      }
      if (!options?.retryOnConflict || attempt === maxAttempts - 1) {
        const latest = await this.fetchTrip(tripId).catch(() => undefined);
        throw new ApiError(
          'This trip was updated concurrently by another traveler. Synced latest data.',
          409,
          latest
        );
      }
    }

    throw new ApiError('Unable to save update due to concurrent edits.', 409);
  },

  async joinTrip(payload: {
    joinCode: string;
    name: string;
    joinedAt?: string;
  }): Promise<{ trip: Trip; memberId: string }> {
    const preview = await this.lookupTripByCode(payload.joinCode);
    const userId = await getCurrentAuthUserId();
    let assignedMemberId = '';
    const updated = await this.mutateWithCas(
      preview.id,
      (latest) => {
        const res = mutators.join(latest, { ...payload, userId });
        assignedMemberId = res.memberId;
        return res.trip;
      },
      { retryOnConflict: true }
    );
    return { trip: updated, memberId: assignedMemberId };
  },

  subscribeToTripUpdates(
    tripId: string,
    onUpdate: (trip: Trip) => void,
    onSyncWarning: (warn: boolean) => void
  ): () => void {
    const client = getSupabaseClient();
    if (!client) return () => {};

    const channel = client
      .channel(`tripsplit-trip-${tripId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'trips',
          filter: `id=eq.${tripId}`,
        },
        (payload) => {
          if (payload.new) {
            onUpdate(rowToTrip(payload.new as SupabaseTripRow));
            onSyncWarning(false);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          onSyncWarning(false);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          onSyncWarning(true);
        }
      });

    return () => {
      void client.removeChannel(channel);
    };
  },
};

// ============================================================================
// 2. Browser Local Fallback Repository (Static Deploys without Supabase Keys)
// ============================================================================

let localWriteQueue: Promise<unknown> = Promise.resolve();

function withLocalLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = localWriteQueue.then(fn, fn);
  localWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function readLocalTrips(): Trip[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      const seeded = buildInitialSeedTrips();
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Trip[]) : buildInitialSeedTrips();
  } catch {
    return buildInitialSeedTrips();
  }
}

function writeLocalTrips(trips: Trip[], updatedTrip?: Trip): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(trips));
    if (updatedTrip && typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.postMessage(updatedTrip);
      channel.close();
    }
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export const localFallbackRepository = {
  async fetchTrips(): Promise<Trip[]> {
    return readLocalTrips();
  },

  async fetchTrip(tripId: string): Promise<Trip> {
    const trip = readLocalTrips().find((t) => t.id === tripId);
    if (!trip) throw new ApiError('Trip not found.', 404);
    return trip;
  },

  async lookupTripByCode(joinCode: string): Promise<JoinCodePreview> {
    const normalized = joinCode.trim().toUpperCase();
    const trip = readLocalTrips().find((t) => t.joinCode.toUpperCase() === normalized);
    if (!trip) throw new ApiError('No trip found matching that join code.', 404);
    return toPreview(trip);
  },

  async createTrip(payload: Parameters<typeof buildNewTrip>[0]): Promise<{ trip: Trip; memberId: string }> {
    return withLocalLock(async () => {
      const userId = await getCurrentAuthUserId();
      const { trip, memberId } = buildNewTrip(payload, userId);
      const trips = readLocalTrips();
      trips.unshift(trip);
      writeLocalTrips(trips, trip);
      return { trip, memberId };
    });
  },

  async mutateTrip(tripId: string, mutator: (trip: Trip) => Trip): Promise<Trip> {
    return withLocalLock(async () => {
      const trips = readLocalTrips();
      const idx = trips.findIndex((t) => t.id === tripId);
      if (idx === -1) throw new ApiError('Trip not found.', 404);
      const updated = mutator(structuredClone(trips[idx]));
      updated.version = (trips[idx].version ?? 1) + 1;
      updated.updatedAt = new Date().toISOString();
      trips[idx] = updated;
      writeLocalTrips(trips, updated);
      return updated;
    });
  },

  async joinTrip(payload: {
    joinCode: string;
    name: string;
    joinedAt?: string;
  }): Promise<{ trip: Trip; memberId: string }> {
    const preview = await this.lookupTripByCode(payload.joinCode);
    const userId = await getCurrentAuthUserId();
    let assignedMemberId = '';
    const updated = await this.mutateTrip(preview.id, (latest) => {
      const res = mutators.join(latest, { ...payload, userId });
      assignedMemberId = res.memberId;
      return res.trip;
    });
    return { trip: updated, memberId: assignedMemberId };
  },

  subscribeToTripUpdates(
    tripId: string,
    onUpdate: (trip: Trip) => void,
    onSyncWarning: (warn: boolean) => void
  ): () => void {
    onSyncWarning(false);
    const channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(BROADCAST_CHANNEL_NAME)
        : null;

    if (channel) {
      channel.onmessage = (event) => {
        const updated = event.data as Trip | undefined;
        if (updated?.id === tripId) {
          onUpdate(updated);
        }
      };
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== LOCAL_STORAGE_KEY || !event.newValue) return;
      try {
        const list = JSON.parse(event.newValue) as Trip[];
        const found = list.find((t) => t.id === tripId);
        if (found) onUpdate(found);
      } catch {
        // Ignore malformed storage frame
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      channel?.close();
      window.removeEventListener('storage', onStorage);
    };
  },
};
