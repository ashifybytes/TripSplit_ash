import type { TravelMode } from './types.ts';

export const VALID_TRAVEL_MODES: TravelMode[] = [
  'car',
  'bus',
  'train',
  'flight',
  'bike',
  'walk',
];

export const TRAVEL_MODE_OPTIONS: { id: TravelMode; label: string }[] = [
  { id: 'car', label: 'Car / Cab' },
  { id: 'bus', label: 'Bus' },
  { id: 'train', label: 'Train' },
  { id: 'flight', label: 'Flight' },
  { id: 'bike', label: 'Bike / 2W' },
  { id: 'walk', label: 'Walking' },
];
