export type CurrencyCode =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'INR'
  | 'JPY'
  | 'CAD'
  | 'AUD'
  | 'THB'
  | 'SGD'
  | 'CHF'
  | 'AED';

export type TravelMode = 'car' | 'bus' | 'train' | 'flight' | 'bike' | 'walk';

export type ExpenseCategory =
  | 'Stay'
  | 'Food'
  | 'Transport'
  | 'Activities'
  | 'Shopping'
  | 'Other';

export type MemberRole = 'admin' | 'member';

export type SplitMode = 'equal' | 'exact';

export interface TripMember {
  id: string;
  userId?: string | null;
  name: string;
  role: MemberRole;
  joinedAt: string;
  leftAt: string | null;
  color: string;
  userId?: string | null;
}

export interface RouteStop {
  id: string;
  name: string;
  arrivalAt: string;
  departureAt: string;
  notes: string;
  travelModeToNext: TravelMode | null;
  legDurationText: string;
  lat?: number | null;
  lng?: number | null;
  placeId?: string | null;
  formattedAddress?: string | null;
}

export interface Expense {
  id: string;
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
  createdByMemberId: string;
  createdAt: string;
}

export interface SettlementStatus {
  settledAt: string;
  settledByMemberId: string;
}

export interface Trip {
  id: string;
  ownerId?: string | null;
  memberUserIds?: string[];
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: CurrencyCode;
  joinCode: string;
  coverImage: string;
  status: 'active' | 'closed';
  closedAt: string | null;
  version: number;
  updatedAt: string;
  ownerId?: string | null;
  memberUserIds?: string[];
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  settledTransfers: Record<string, SettlementStatus>;
}

export interface StopSuggestion {
  name: string;
  type: 'stop' | 'food' | 'activity';
  description: string;
  suggestedMode: TravelMode;
  estimatedDuration: string;
}
