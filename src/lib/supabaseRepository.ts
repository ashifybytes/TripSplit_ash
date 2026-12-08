import {
  DomainError,
  buildNewTrip,
  toTripSummary,
  tripMutators,
} from '../shared/mutators.ts';
import type { CreateTripPayload } from '../shared/mutators.ts';
import { COVER_IMAGES, buildInitialSeedTrips } from '../shared/seedData.ts';
import type {
  CurrencyCode,
  Expense,
  RouteStop,
  Trip,
  TripMember,
} from '../shared/types.ts';
import { ApiError } from './apiTypes.ts';
import type { JoinCodePreview } from './apiTypes.ts';
import { getSupabaseClient } from './supabase.ts';
import { DEMO_TRIP_ID, getKnownTripIds, saveKnownTripId } from './tripAccessRegistry.ts';

interface SupabaseTripRow {
  id: string;
  owner_id?: string | null;
  member_user_ids?: string[] | null;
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
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  settled_transfers: Record<string, { settledAt: string; settledByMemberId: string }>;
}

function rowToTrip(row: SupabaseTripRow): Trip {
  return {
    id: row.id,
    ownerId: row.owner_id ?? null,
    memberUserIds: Array.isArray(row.member_user_ids) ? row.member_user_ids : [],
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
    members: Array.isArray(row.members) ? row.members : [],
    stops: Array.isArray(row.stops) ? row.stops : [],
    expenses: Array.isArray(row.expenses) ? row.expenses : [],
    settledTransfers: row.settled_transfers ?? {},
  };
}

function tripToRow(trip: Trip, includeOwnershipColumns = true): SupabaseTripRow {
  const base: SupabaseTripRow = {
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
    members: trip.members,
    stops: trip.stops,
    expenses: trip.expenses,
    settled_transfers: trip.settledTransfers,
  };
  if (includeOwnershipColumns) {
    base.owner_id = trip.ownerId ?? null;
    base.member_user_ids = Array.isArray(trip.memberUserIds) ? trip.memberUserIds : [];
  }
  return base;
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /owner_id|member_user_ids/i.test(error.message ?? '')
  );
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof DomainError) {
    return new ApiError(err.message, err.status, err.latestTrip);
  }
  return new ApiError(
    err instanceof Error ? err.message : 'Unexpected repository error',
    500
  );
}

export const supabaseRepository = {
  async fetchTrips(userId?: string | null): Promise<Trip[]> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);

    const knownIds = getKnownTripIds();
    const cleanUserId = userId?.trim() || null;

    // Strict privacy: never fetch all rows unconditionally
    if (!cleanUserId && knownIds.length === 0) {
      return [];
    }

    if (cleanUserId) {
      const filters = [
        `owner_id.eq.${cleanUserId}`,
        `member_user_ids.cs.{${cleanUserId}}`,
      ];
      if (knownIds.length > 0) {
        const quotedIds = knownIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
        filters.push(`id.in.(${quotedIds})`);
      }

      const { data, error } = await client
        .from('trips')
        .select('*')
        .or(filters.join(','))
        .order('updated_at', { ascending: false });

      if (!error) {
        return ((data as SupabaseTripRow[]) ?? []).map(rowToTrip);
      }

      // Graceful fallback if owner_id/member_user_ids migration hasn't been applied yet
      if (!isMissingColumnError(error)) {
        throw new ApiError(error.message, 500);
      }
      if (knownIds.length === 0) {
        return [];
      }
    }

    const { data, error } = await client
      .from('trips')
      .select('*')
      .in('id', knownIds)
      .order('updated_at', { ascending: false });

    if (error) throw new ApiError(error.message, 500);
    return ((data as SupabaseTripRow[]) ?? []).map(rowToTrip);
  },

  async loadDemoTrip(): Promise<Trip> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);

    const { data: existing, error: fetchError } = await client
      .from('trips')
      .select('*')
      .eq('id', DEMO_TRIP_ID)
      .maybeSingle();

    if (fetchError) throw new ApiError(fetchError.message, 500);
    if (existing) {
      const trip = rowToTrip(existing as SupabaseTripRow);
      saveKnownTripId(trip.id);
      return trip;
    }

    const demoSeed = buildInitialSeedTrips().find((t) => t.id === DEMO_TRIP_ID);
    if (!demoSeed) throw new ApiError('Sample trip template is unavailable.', 500);

    let insertRes = await client
      .from('trips')
      .upsert([tripToRow(demoSeed, true)], { onConflict: 'id', ignoreDuplicates: true })
      .select('*')
      .maybeSingle();

    if (insertRes.error && isMissingColumnError(insertRes.error)) {
      insertRes = await client
        .from('trips')
        .upsert([tripToRow(demoSeed, false)], { onConflict: 'id', ignoreDuplicates: true })
        .select('*')
        .maybeSingle();
    }

    if (insertRes.error) {
      throw new ApiError(`Failed to load demo trip: ${insertRes.error.message}`, 500);
    }

    const finalTrip = insertRes.data ? rowToTrip(insertRes.data as SupabaseTripRow) : demoSeed;
    saveKnownTripId(finalTrip.id);
    return finalTrip;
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

    const rpc = await client.rpc('lookup_trip_by_code', { p_join_code: normalized });
    if (!rpc.error) {
      const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
      if (!row) throw new ApiError('No trip found matching that join code.', 404);
      return {
        id: row.id,
        name: row.name,
        origin: row.origin,
        destination: row.destination,
        startDate: row.start_date,
        endDate: row.end_date,
        baseCurrency: row.base_currency,
        joinCode: row.join_code,
        memberCount: row.member_count,
        status: row.status,
      };
    }

    const { data, error } = await client
      .from('trips')
      .select('*')
      .ilike('join_code', normalized)
      .maybeSingle();
    if (error) throw new ApiError(error.message, 500);
    if (!data) throw new ApiError('No trip found matching that join code.', 404);
    return toTripSummary(rowToTrip(data as SupabaseTripRow));
  },

  async createTrip(
    payload: Omit<CreateTripPayload, 'ownerUserId'>,
    userId?: string | null
  ): Promise<{ trip: Trip; memberId: string }> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);

    let created: { trip: Trip; memberId: string };
    try {
      created = buildNewTrip({ ...payload, ownerUserId: userId ?? null });
    } catch (err) {
      throw toApiError(err);
    }

    let res = await client
      .from('trips')
      .insert(tripToRow(created.trip, true))
      .select('*')
      .single();

    if (res.error && isMissingColumnError(res.error)) {
      res = await client
        .from('trips')
        .insert(tripToRow(created.trip, false))
        .select('*')
        .single();
    }

    if (res.error) throw new ApiError(res.error.message, 500);
    const savedTrip = rowToTrip(res.data as SupabaseTripRow);
    saveKnownTripId(savedTrip.id);
    return { trip: savedTrip, memberId: created.memberId };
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
      let next: Trip;
      try {
        next = mutator(current);
      } catch (err) {
        throw toApiError(err);
      }
      next.version = current.version + 1;
      next.updatedAt = new Date().toISOString();

      let updateRes = await client
        .from('trips')
        .update(tripToRow(next, true))
        .eq('id', tripId)
        .eq('version', current.version)
        .select('*')
        .maybeSingle();

      if (updateRes.error && isMissingColumnError(updateRes.error)) {
        updateRes = await client
          .from('trips')
          .update(tripToRow(next, false))
          .eq('id', tripId)
          .eq('version', current.version)
          .select('*')
          .maybeSingle();
      }

      if (updateRes.error) {
        throw new ApiError(updateRes.error.message, 500);
      }
      if (updateRes.data) {
        return rowToTrip(updateRes.data as SupabaseTripRow);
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

  async joinTrip(
    payload: { joinCode: string; name: string; joinedAt?: string },
    userId?: string | null
  ): Promise<{ trip: Trip; memberId: string }> {
    const client = getSupabaseClient();
    if (!client) throw new ApiError('Supabase client is not configured.', 500);

    const normalized = payload.joinCode.trim().toUpperCase();
    const rpc = await client.rpc('join_trip_by_code', {
      p_join_code: normalized,
      p_member_name: payload.name,
      p_joined_at: payload.joinedAt ?? null,
    });

    if (!rpc.error) {
      const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
      if (!row?.trip || !row?.member_id) {
        throw new ApiError('Unable to join trip with that code.', 400);
      }
      const joinedTrip = rowToTrip(row.trip as SupabaseTripRow);
      saveKnownTripId(joinedTrip.id);
      return { trip: joinedTrip, memberId: row.member_id as string };
    }

    // If the RPC exists and raised a domain validation error, surface it cleanly
    const isMissingRpc =
      rpc.error.code === 'PGRST202' ||
      rpc.error.code === '42883' ||
      /function .*join_trip_by_code/i.test(rpc.error.message ?? '');

    if (!isMissingRpc) {
      throw new ApiError(rpc.error.message, 400);
    }

    const preview = await this.lookupTripByCode(payload.joinCode);
    let assignedMemberId = '';
    const updated = await this.mutateWithCas(
      preview.id,
      (latest) => {
        const res = tripMutators.join(latest, {
          ...payload,
          userId: userId ?? null,
        });
        assignedMemberId = res.memberId;
        return res.trip;
      },
      { retryOnConflict: true }
    );
    saveKnownTripId(updated.id);
    return { trip: updated, memberId: assignedMemberId };
  },

  subscribeToTripUpdates(
    tripId: string,
    onUpdate: (trip: Trip) => void,
    onSyncWarning: (warn: boolean) => void
  ): () => void {
    const client = getSupabaseClient();
    if (!client) return () => {};

    let lastVersionSeen = 0;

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
            const incoming = rowToTrip(payload.new as SupabaseTripRow);
            if (incoming.version <= lastVersionSeen) return;
            lastVersionSeen = incoming.version;
            onUpdate(incoming);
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
