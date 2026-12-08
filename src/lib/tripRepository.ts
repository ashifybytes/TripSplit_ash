export {
  DomainError,
  buildNewTrip,
  toTripSummary,
  tripMutators as mutators,
} from '../shared/mutators.ts';
export { localFallbackRepository } from './localRepository.ts';
export { supabaseRepository } from './supabaseRepository.ts';
export {
  DEMO_TRIP_ID,
  getKnownTripIds,
  removeKnownTripId,
  saveKnownTripId,
} from './tripAccessRegistry.ts';
