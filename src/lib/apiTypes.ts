import type { CurrencyCode, Trip } from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  latestTrip?: Trip;

  constructor(message: string, status: number, latestTrip?: Trip) {
    super(message);
    this.status = status;
    this.latestTrip = latestTrip;
  }
}

export interface JoinCodePreview {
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
