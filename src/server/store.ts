import fs from 'node:fs/promises';
import path from 'node:path';
import type { Trip } from '../shared/types.ts';
import {
  COVER_IMAGES,
  MEMBER_COLORS,
  buildInitialSeedTrips,
} from '../shared/seedData.ts';

export { COVER_IMAGES, MEMBER_COLORS };

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'tripsplit.json');

interface DatabaseSchema {
  trips: Trip[];
}

let writeQueue: Promise<unknown> = Promise.resolve();

export function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function ensureDbFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DB_PATH);
  } catch {
    const initial: DatabaseSchema = { trips: buildInitialSeedTrips() };
    await fs.writeFile(DB_PATH, JSON.stringify(initial, null, 2), 'utf-8');
  }
}

export async function readAllTrips(): Promise<Trip[]> {
  await ensureDbFile();
  const raw = await fs.readFile(DB_PATH, 'utf-8');
  const parsed = JSON.parse(raw) as DatabaseSchema;
  return Array.isArray(parsed.trips) ? parsed.trips : [];
}

export async function writeAllTrips(trips: Trip[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${DB_PATH}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify({ trips }, null, 2), 'utf-8');
  await fs.rename(tempPath, DB_PATH);
}

export async function getTripById(tripId: string): Promise<Trip | null> {
  const trips = await readAllTrips();
  return trips.find((t) => t.id === tripId) ?? null;
}

export async function getTripByJoinCode(joinCode: string): Promise<Trip | null> {
  const normalized = joinCode.trim().toUpperCase();
  const trips = await readAllTrips();
  return trips.find((t) => t.joinCode.toUpperCase() === normalized) ?? null;
}

export async function mutateTrip(
  tripId: string,
  mutator: (trip: Trip) => Trip | Promise<Trip>
): Promise<Trip> {
  return withWriteLock(async () => {
    const trips = await readAllTrips();
    const index = trips.findIndex((t) => t.id === tripId);
    if (index === -1) {
      throw new Error('NOT_FOUND:Trip not found');
    }
    const updated = await mutator(structuredClone(trips[index]));
    updated.version = (trips[index].version ?? 1) + 1;
    updated.updatedAt = new Date().toISOString();
    trips[index] = updated;
    await writeAllTrips(trips);
    return updated;
  });
}

export async function createTripRecord(trip: Trip): Promise<Trip> {
  return withWriteLock(async () => {
    const trips = await readAllTrips();
    trips.unshift(trip);
    await writeAllTrips(trips);
    return trip;
  });
}

export async function deleteTripRecord(tripId: string): Promise<void> {
  return withWriteLock(async () => {
    const trips = await readAllTrips();
    const filtered = trips.filter((t) => t.id !== tripId);
    await writeAllTrips(filtered);
  });
}
