import {
  DomainError,
  buildNewTrip,
  toTripSummary,
  tripMutators,
} from '../shared/mutators.ts';
import type { CreateTripPayload } from '../shared/mutators.ts';
import { buildInitialSeedTrips } from '../shared/seedData.ts';
import type { Trip } from '../shared/types.ts';
import { ApiError } from './apiTypes.ts';
import type { JoinCodePreview } from './apiTypes.ts';
import { DEMO_TRIP_ID, getKnownTripIds, saveKnownTripId } from './tripAccessRegistry.ts';

const LOCAL_STORAGE_KEY = 'tripsplit_local_trips_v1';
const BROADCAST_CHANNEL_NAME = 'tripsplit_local_sync_v1';

let localWriteQueue: Promise<unknown> = Promise.resolve();

function withLocalLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = localWriteQueue.then(fn, fn);
  localWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function readAllLocalTrips(): Trip[] {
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

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof DomainError) {
    return new ApiError(err.message, err.status, err.latestTrip);
  }
  return new ApiError(err instanceof Error ? err.message : 'Unexpected local error', 500);
}

export const localFallbackRepository = {
  async fetchTrips(userId?: string | null): Promise<Trip[]> {
    const knownIds = new Set(getKnownTripIds());
    const cleanUserId = userId?.trim() || null;
    const all = readAllLocalTrips();
    return all.filter((trip) => {
      if (knownIds.has(trip.id)) return true;
      if (cleanUserId) {
        if (trip.ownerId === cleanUserId) return true;
        if (Array.isArray(trip.memberUserIds) && trip.memberUserIds.includes(cleanUserId)) {
          return true;
        }
      }
      return false;
    });
  },

  async loadDemoTrip(): Promise<Trip> {
    return withLocalLock(async () => {
      const trips = readAllLocalTrips();
      let demo = trips.find((t) => t.id === DEMO_TRIP_ID);
      if (!demo) {
        demo = buildInitialSeedTrips().find((t) => t.id === DEMO_TRIP_ID);
        if (!demo) throw new ApiError('Sample trip is unavailable.', 500);
        trips.unshift(demo);
        writeLocalTrips(trips, demo);
      }
      saveKnownTripId(demo.id);
      return demo;
    });
  },

  async fetchTrip(tripId: string): Promise<Trip> {
    const trip = readAllLocalTrips().find((t) => t.id === tripId);
    if (!trip) throw new ApiError('Trip not found.', 404);
    return trip;
  },

  async lookupTripByCode(joinCode: string): Promise<JoinCodePreview> {
    const normalized = joinCode.trim().toUpperCase();
    const trip = readAllLocalTrips().find((t) => t.joinCode.toUpperCase() === normalized);
    if (!trip) throw new ApiError('No trip found matching that join code.', 404);
    return toTripSummary(trip);
  },

  async createTrip(
    payload: Omit<CreateTripPayload, 'ownerUserId'>,
    userId?: string | null
  ): Promise<{ trip: Trip; memberId: string }> {
    return withLocalLock(async () => {
      let created: { trip: Trip; memberId: string };
      try {
        created = buildNewTrip({ ...payload, ownerUserId: userId ?? null });
      } catch (err) {
        throw toApiError(err);
      }
      const trips = readAllLocalTrips();
      trips.unshift(created.trip);
      writeLocalTrips(trips, created.trip);
      saveKnownTripId(created.trip.id);
      return created;
    });
  },

  async mutateTrip(tripId: string, mutator: (trip: Trip) => Trip): Promise<Trip> {
    return withLocalLock(async () => {
      const trips = readAllLocalTrips();
      const idx = trips.findIndex((t) => t.id === tripId);
      if (idx === -1) throw new ApiError('Trip not found.', 404);
      let updated: Trip;
      try {
        updated = mutator(structuredClone(trips[idx]));
      } catch (err) {
        throw toApiError(err);
      }
      updated.version = (trips[idx].version ?? 1) + 1;
      updated.updatedAt = new Date().toISOString();
      trips[idx] = updated;
      writeLocalTrips(trips, updated);
      return updated;
    });
  },

  async joinTrip(
    payload: { joinCode: string; name: string; joinedAt?: string },
    userId?: string | null
  ): Promise<{ trip: Trip; memberId: string }> {
    const preview = await this.lookupTripByCode(payload.joinCode);
    let assignedMemberId = '';
    const updated = await this.mutateTrip(preview.id, (latest) => {
      const res = tripMutators.join(latest, {
        ...payload,
        userId: userId ?? null,
      });
      assignedMemberId = res.memberId;
      return res.trip;
    });
    saveKnownTripId(updated.id);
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
