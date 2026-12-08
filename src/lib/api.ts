import type {
  CurrencyCode,
  ExpenseCategory,
  MemberRole,
  SplitMode,
  StopSuggestion,
  TravelMode,
  Trip,
} from '../shared/types.ts';
import { ApiError } from './apiTypes.ts';
import type { JoinCodePreview } from './apiTypes.ts';
import { isSupabaseConfigured } from './supabase.ts';
import {
  getKnownTripIds,
  localFallbackRepository,
  mutators,
  saveKnownTripId,
  supabaseRepository,
} from './tripRepository.ts';

export { ApiError };
export type { JoinCodePreview };

let useLocalFallbackMode = false;

function shouldFallbackToLocal(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 404 || err.status === 405;
  }
  return err instanceof TypeError || (err instanceof Error && /fetch|network/i.test(err.message));
}

function urlLooksStaticFallback(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.message.startsWith('API endpoint unavailable');
  }
  return true;
}

async function request<T>(
  url: string,
  options?: RequestInit & { memberId?: string | null }
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string> | undefined),
  };
  if (options?.memberId) {
    headers['x-member-id'] = options.memberId;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError(`API endpoint unavailable (${res.status})`, res.status);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || `Request failed (${res.status})`,
      res.status,
      data.trip
    );
  }
  return data as T;
}

async function runWithBackend<T>(
  supabaseFn: () => Promise<T>,
  expressFn: () => Promise<T>,
  localFn: () => Promise<T>
): Promise<T> {
  if (isSupabaseConfigured()) {
    return supabaseFn();
  }
  if (useLocalFallbackMode) {
    return localFn();
  }
  try {
    return await expressFn();
  } catch (err) {
    if (shouldFallbackToLocal(err) && urlLooksStaticFallback(err)) {
      useLocalFallbackMode = true;
      return localFn();
    }
    throw err;
  }
}

export async function fetchTrips(userId?: string | null): Promise<Trip[]> {
  return runWithBackend(
    () => supabaseRepository.fetchTrips(userId),
    async () => {
      const ids = getKnownTripIds();
      const params = new URLSearchParams();
      if (ids.length > 0) params.set('ids', ids.join(','));
      if (userId) params.set('userId', userId);
      const query = params.toString();
      const data = await request<{ trips: Trip[] }>(query ? `/api/trips?${query}` : '/api/trips');
      return data.trips;
    },
    () => localFallbackRepository.fetchTrips(userId)
  );
}

export async function loadDemoTrip(): Promise<Trip> {
  return runWithBackend(
    () => supabaseRepository.loadDemoTrip(),
    async () => {
      const data = await request<{ trip: Trip }>('/api/trips/demo', { method: 'POST' });
      saveKnownTripId(data.trip.id);
      return data.trip;
    },
    () => localFallbackRepository.loadDemoTrip()
  );
}

export async function fetchTrip(tripId: string): Promise<Trip> {
  return runWithBackend(
    () => supabaseRepository.fetchTrip(tripId),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}`);
      return data.trip;
    },
    () => localFallbackRepository.fetchTrip(tripId)
  );
}

export async function lookupTripByCode(joinCode: string): Promise<JoinCodePreview> {
  return runWithBackend(
    () => supabaseRepository.lookupTripByCode(joinCode),
    async () => {
      const data = await request<{ trip: JoinCodePreview }>(
        `/api/trips/code/${encodeURIComponent(joinCode.trim())}`
      );
      return data.trip;
    },
    () => localFallbackRepository.lookupTripByCode(joinCode)
  );
}

export async function createTrip(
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
  userId?: string | null
): Promise<{ trip: Trip; memberId: string }> {
  return runWithBackend(
    () => supabaseRepository.createTrip(payload, userId),
    async () => {
      const res = await request<{ trip: Trip; memberId: string }>('/api/trips', {
        method: 'POST',
        body: JSON.stringify({ ...payload, ownerUserId: userId ?? null }),
      });
      saveKnownTripId(res.trip.id);
      return res;
    },
    () => localFallbackRepository.createTrip(payload, userId)
  );
}

export async function joinTrip(
  payload: {
    joinCode: string;
    name: string;
    joinedAt?: string;
  },
  userId?: string | null
): Promise<{ trip: Trip; memberId: string }> {
  return runWithBackend(
    () => supabaseRepository.joinTrip(payload, userId),
    async () => {
      const res = await request<{ trip: Trip; memberId: string }>('/api/trips/join', {
        method: 'POST',
        body: JSON.stringify({ ...payload, userId: userId ?? null }),
      });
      saveKnownTripId(res.trip.id);
      return res;
    },
    () => localFallbackRepository.joinTrip(payload, userId)
  );
}

export async function updateTripSettings(
  tripId: string,
  memberId: string,
  payload: {
    name?: string;
    origin?: string;
    destination?: string;
    startDate?: string;
    endDate?: string;
    baseCurrency?: CurrencyCode;
    expectedVersion?: number;
  }
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(tripId, (latest) =>
        mutators.updateSettings(latest, memberId, payload)
      ),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/settings`, {
        method: 'PATCH',
        memberId,
        body: JSON.stringify(payload),
      });
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.updateSettings(latest, memberId, payload)
      )
  );
}

export async function changeTripCurrency(
  tripId: string,
  memberId: string,
  payload: {
    baseCurrency: CurrencyCode;
    convertAmounts: boolean;
    exchangeRate?: number;
    expectedVersion?: number;
  }
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(tripId, (latest) =>
        mutators.changeCurrency(latest, memberId, payload)
      ),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/currency`, {
        method: 'PATCH',
        memberId,
        body: JSON.stringify(payload),
      });
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.changeCurrency(latest, memberId, payload)
      )
  );
}

export async function closeTrip(tripId: string, memberId: string): Promise<Trip> {
  return runWithBackend(
    () => supabaseRepository.mutateWithCas(tripId, (latest) => mutators.close(latest, memberId)),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/close`, {
        method: 'POST',
        memberId,
      });
      return data.trip;
    },
    () => localFallbackRepository.mutateTrip(tripId, (latest) => mutators.close(latest, memberId))
  );
}

export async function reopenTrip(tripId: string, memberId: string): Promise<Trip> {
  return runWithBackend(
    () => supabaseRepository.mutateWithCas(tripId, (latest) => mutators.reopen(latest, memberId)),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/reopen`, {
        method: 'POST',
        memberId,
      });
      return data.trip;
    },
    () => localFallbackRepository.mutateTrip(tripId, (latest) => mutators.reopen(latest, memberId))
  );
}

export async function addMember(
  tripId: string,
  actorMemberId: string,
  payload: {
    name: string;
    role: MemberRole;
    joinedAt: string;
    leftAt: string | null;
  }
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(
        tripId,
        (latest) => mutators.addMember(latest, actorMemberId, payload),
        { retryOnConflict: true }
      ),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/members`, {
        method: 'POST',
        memberId: actorMemberId,
        body: JSON.stringify(payload),
      });
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.addMember(latest, actorMemberId, payload)
      )
  );
}

export async function updateMember(
  tripId: string,
  actorMemberId: string,
  targetMemberId: string,
  payload: {
    name?: string;
    role?: MemberRole;
    joinedAt?: string;
    leftAt?: string | null;
  }
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(tripId, (latest) =>
        mutators.updateMember(latest, actorMemberId, targetMemberId, payload)
      ),
    async () => {
      const data = await request<{ trip: Trip }>(
        `/api/trips/${tripId}/members/${targetMemberId}`,
        {
          method: 'PATCH',
          memberId: actorMemberId,
          body: JSON.stringify(payload),
        }
      );
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.updateMember(latest, actorMemberId, targetMemberId, payload)
      )
  );
}

export async function addStop(
  tripId: string,
  memberId: string,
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
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(
        tripId,
        (latest) => mutators.addStop(latest, memberId, payload),
        { retryOnConflict: true }
      ),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/stops`, {
        method: 'POST',
        memberId,
        body: JSON.stringify(payload),
      });
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.addStop(latest, memberId, payload)
      )
  );
}

export async function updateStop(
  tripId: string,
  memberId: string,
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
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(tripId, (latest) =>
        mutators.updateStop(latest, memberId, stopId, payload)
      ),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/stops/${stopId}`, {
        method: 'PATCH',
        memberId,
        body: JSON.stringify(payload),
      });
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.updateStop(latest, memberId, stopId, payload)
      )
  );
}

export async function reorderStop(
  tripId: string,
  memberId: string,
  stopId: string,
  direction: 'up' | 'down'
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(
        tripId,
        (latest) => mutators.reorderStop(latest, memberId, stopId, direction),
        { retryOnConflict: true }
      ),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/stops/reorder`, {
        method: 'PATCH',
        memberId,
        body: JSON.stringify({ stopId, direction }),
      });
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.reorderStop(latest, memberId, stopId, direction)
      )
  );
}

export async function deleteStop(
  tripId: string,
  memberId: string,
  stopId: string
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(tripId, (latest) =>
        mutators.deleteStop(latest, memberId, stopId)
      ),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/stops/${stopId}`, {
        method: 'DELETE',
        memberId,
      });
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.deleteStop(latest, memberId, stopId)
      )
  );
}

export async function addExpense(
  tripId: string,
  memberId: string,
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
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(
        tripId,
        (latest) => mutators.addExpense(latest, memberId, payload),
        { retryOnConflict: true }
      ),
    async () => {
      const data = await request<{ trip: Trip }>(`/api/trips/${tripId}/expenses`, {
        method: 'POST',
        memberId,
        body: JSON.stringify(payload),
      });
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.addExpense(latest, memberId, payload)
      )
  );
}

export async function updateExpense(
  tripId: string,
  memberId: string,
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
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(tripId, (latest) =>
        mutators.updateExpense(latest, memberId, expenseId, payload)
      ),
    async () => {
      const data = await request<{ trip: Trip }>(
        `/api/trips/${tripId}/expenses/${expenseId}`,
        {
          method: 'PATCH',
          memberId,
          body: JSON.stringify(payload),
        }
      );
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.updateExpense(latest, memberId, expenseId, payload)
      )
  );
}

export async function deleteExpense(
  tripId: string,
  memberId: string,
  expenseId: string
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(tripId, (latest) =>
        mutators.deleteExpense(latest, memberId, expenseId)
      ),
    async () => {
      const data = await request<{ trip: Trip }>(
        `/api/trips/${tripId}/expenses/${expenseId}`,
        {
          method: 'DELETE',
          memberId,
        }
      );
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.deleteExpense(latest, memberId, expenseId)
      )
  );
}

export async function toggleSettlement(
  tripId: string,
  memberId: string,
  transferKey: string
): Promise<Trip> {
  return runWithBackend(
    () =>
      supabaseRepository.mutateWithCas(
        tripId,
        (latest) => mutators.toggleSettlement(latest, memberId, transferKey),
        { retryOnConflict: true }
      ),
    async () => {
      const data = await request<{ trip: Trip }>(
        `/api/trips/${tripId}/settlements/toggle`,
        {
          method: 'POST',
          memberId,
          body: JSON.stringify({ transferKey }),
        }
      );
      return data.trip;
    },
    () =>
      localFallbackRepository.mutateTrip(tripId, (latest) =>
        mutators.toggleSettlement(latest, memberId, transferKey)
      )
  );
}

export function subscribeToTripUpdates(
  tripId: string,
  onUpdate: (trip: Trip) => void,
  onSyncWarning: (warn: boolean) => void
): () => void {
  if (isSupabaseConfigured()) {
    return supabaseRepository.subscribeToTripUpdates(tripId, onUpdate, onSyncWarning);
  }
  if (useLocalFallbackMode) {
    return localFallbackRepository.subscribeToTripUpdates(tripId, onUpdate, onSyncWarning);
  }

  onSyncWarning(false);
  const es = new EventSource(`/api/trips/${encodeURIComponent(tripId)}/stream`);
  es.addEventListener('trip_updated', (event) => {
    try {
      const updated = JSON.parse((event as MessageEvent).data) as Trip;
      onUpdate(updated);
      onSyncWarning(false);
    } catch {
      // Ignore malformed frame
    }
  });
  es.addEventListener('connected', () => {
    onSyncWarning(false);
  });
  es.onerror = () => {
    onSyncWarning(true);
  };

  return () => {
    es.close();
  };
}

export async function fetchRouteSuggestions(payload: {
  origin: string;
  destination: string;
  currentStops: string[];
  focus: string;
}): Promise<StopSuggestion[]> {
  try {
    const data = await request<{ suggestions: StopSuggestion[] }>('/api/suggestions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.suggestions;
  } catch (err) {
    if (err instanceof ApiError && err.message.startsWith('API endpoint unavailable')) {
      throw new ApiError(
        'Optional AI stop suggestions require the backend API endpoint. All route planning and expense tools continue working normally.',
        503
      );
    }
    throw err;
  }
}
