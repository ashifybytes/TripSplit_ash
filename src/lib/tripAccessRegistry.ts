export const DEMO_TRIP_ID = 'trip_amalfi_2026';

const KNOWN_TRIP_IDS_KEY = 'tripsplit_known_trip_ids_v1';
const LEGACY_TRIP_IDS_KEY = 'tripsplit_user_trip_ids_v1';

function hasWindowStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function getKnownTripIds(): string[] {
  if (!hasWindowStorage()) return [];
  try {
    const raw =
      window.localStorage.getItem(KNOWN_TRIP_IDS_KEY) ??
      window.localStorage.getItem(LEGACY_TRIP_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim())
      )
    );
  } catch {
    return [];
  }
}

export function saveKnownTripId(tripId: string): void {
  if (!hasWindowStorage()) return;
  const cleanId = tripId.trim();
  if (!cleanId) return;
  try {
    const current = getKnownTripIds().filter((id) => id !== cleanId);
    const updated = [cleanId, ...current].slice(0, 50);
    window.localStorage.setItem(KNOWN_TRIP_IDS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore localStorage quota or privacy mode errors
  }
}

export function removeKnownTripId(tripId: string): void {
  if (!hasWindowStorage()) return;
  try {
    const filtered = getKnownTripIds().filter((id) => id !== tripId);
    window.localStorage.setItem(KNOWN_TRIP_IDS_KEY, JSON.stringify(filtered));
  } catch {
    // Ignore storage errors
  }
}
