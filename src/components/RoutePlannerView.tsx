import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Bus,
  Car,
  Clock,
  Edit2,
  Footprints,
  MapPin,
  Plane,
  Plus,
  Sparkles,
  Train,
  Trash2,
  X,
} from 'lucide-react';
import { fetchRouteSuggestions } from '../lib/api.ts';
import { TRAIN_WINDOW_PHOTO } from '../lib/travelMedia.ts';
import type { RouteStop, StopSuggestion, TravelMode, Trip } from '../shared/types.ts';
import { PlaceSearchInput } from './PlaceSearchInput.tsx';
import type { SelectedPlacePayload } from './PlaceSearchInput.tsx';
import { PolaroidMemoryCard, WashiTapeStrip } from './ScrapbookStickers.tsx';
import { TripRouteMap } from './TripRouteMap.tsx';

interface RoutePlannerViewProps {
  trip: Trip;
  onAddStop: (payload: {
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
  }) => Promise<unknown>;
  onUpdateStop: (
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
  ) => Promise<unknown>;
  onReorderStop: (stopId: string, direction: 'up' | 'down') => Promise<unknown>;
  onDeleteStop: (stopId: string) => Promise<unknown>;
}

export const TRAVEL_MODES: {
  id: TravelMode;
  label: string;
  icon: typeof Car;
}[] = [
  { id: 'car', label: 'Car / Cab', icon: Car },
  { id: 'bus', label: 'Bus', icon: Bus },
  { id: 'train', label: 'Train', icon: Train },
  { id: 'flight', label: 'Flight', icon: Plane },
  { id: 'bike', label: 'Bike / 2W', icon: Bike },
  { id: 'walk', label: 'Walking', icon: Footprints },
];

function computeStayDuration(arrivalAt: string, departureAt: string): string {
  const a = Date.parse(arrivalAt);
  const d = Date.parse(departureAt);
  if (Number.isNaN(a) || Number.isNaN(d) || d <= a) return '';
  const diffMins = Math.round((d - a) / 60000);
  const days = Math.floor(diffMins / (60 * 24));
  const hours = Math.floor((diffMins % (60 * 24)) / 60);
  const mins = diffMins % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (days === 0 && mins > 0) parts.push(`${mins}m`);
  return parts.join(' ');
}

function formatStopTime(value: string): string {
  if (!value) return 'Not set';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(dt);
}

export function RoutePlannerView({
  trip,
  onAddStop,
  onUpdateStop,
  onReorderStop,
  onDeleteStop,
}: RoutePlannerViewProps) {
  const [editingStop, setEditingStop] = useState<RouteStop | null>(null);
  const [insertAtIndex, setInsertAtIndex] = useState<number | null>(null);

  const [stopName, setStopName] = useState('');
  const [stopLat, setStopLat] = useState<number | null>(null);
  const [stopLng, setStopLng] = useState<number | null>(null);
  const [stopPlaceId, setStopPlaceId] = useState<string | null>(null);
  const [stopFormattedAddress, setStopFormattedAddress] = useState<string | null>(null);
  const [arrivalAt, setArrivalAt] = useState(`${trip.startDate}T12:00`);
  const [departureAt, setDepartureAt] = useState(`${trip.startDate}T16:00`);
  const [notes, setNotes] = useState('');
  const [travelModeToNext, setTravelModeToNext] = useState<TravelMode>('car');
  const [legDurationText, setLegDurationText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyStopId, setBusyStopId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Optional AI Suggestions state (isolated from financial math)
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionFocus, setSuggestionFocus] = useState('scenic stops, local food, and group activities');
  const [suggestions, setSuggestions] = useState<StopSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [suggestionError, setSuggestionError] = useState<string | null>(null);

  function openAddStopModal(atIndex: number) {
    const prevStop = atIndex > 0 ? trip.stops[atIndex - 1] : null;
    setEditingStop(null);
    setInsertAtIndex(atIndex);
    setStopName('');
    setStopLat(null);
    setStopLng(null);
    setStopPlaceId(null);
    setStopFormattedAddress(null);
    setArrivalAt(prevStop?.departureAt || `${trip.startDate}T12:00`);
    setDepartureAt(prevStop?.departureAt || `${trip.startDate}T16:00`);
    setNotes('');
    setTravelModeToNext('car');
    setLegDurationText('');
    setFormError(null);
  }

  function openEditStopModal(stop: RouteStop) {
    setInsertAtIndex(null);
    setEditingStop(stop);
    setStopName(stop.name);
    setStopLat(stop.lat ?? null);
    setStopLng(stop.lng ?? null);
    setStopPlaceId(stop.placeId ?? null);
    setStopFormattedAddress(stop.formattedAddress ?? null);
    setArrivalAt(stop.arrivalAt || `${trip.startDate}T12:00`);
    setDepartureAt(stop.departureAt || `${trip.startDate}T16:00`);
    setNotes(stop.notes);
    setTravelModeToNext(stop.travelModeToNext ?? 'car');
    setLegDurationText(stop.legDurationText || '');
    setFormError(null);
  }

  function closeStopModal() {
    setEditingStop(null);
    setInsertAtIndex(null);
    setFormError(null);
  }

  function handleSelectPlace(place: SelectedPlacePayload) {
    setStopName(place.name);
    setStopLat(place.lat);
    setStopLng(place.lng);
    setStopPlaceId(place.placeId);
    setStopFormattedAddress(place.formattedAddress);
  }

  async function handleSubmitStop(e: FormEvent) {
    e.preventDefault();
    if (!stopName.trim()) {
      setFormError('Please enter a stop location name.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      if (editingStop) {
        await onUpdateStop(editingStop.id, {
          name: stopName.trim(),
          arrivalAt,
          departureAt,
          notes: notes.trim(),
          travelModeToNext:
            trip.stops[trip.stops.length - 1]?.id === editingStop.id
              ? null
              : travelModeToNext,
          legDurationText: legDurationText.trim(),
          lat: stopLat,
          lng: stopLng,
          placeId: stopPlaceId,
          formattedAddress: stopFormattedAddress,
        });
      } else if (insertAtIndex !== null) {
        await onAddStop({
          name: stopName.trim(),
          arrivalAt,
          departureAt,
          notes: notes.trim(),
          travelModeToNext,
          legDurationText: legDurationText.trim(),
          insertAtIndex,
          lat: stopLat,
          lng: stopLng,
          placeId: stopPlaceId,
          formattedAddress: stopFormattedAddress,
        });
      }
      closeStopModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save stop.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLoadSuggestions() {
    setLoadingSuggestions(true);
    setSuggestionError(null);
    try {
      const items = await fetchRouteSuggestions({
        origin: trip.origin,
        destination: trip.destination,
        currentStops: trip.stops.map((s) => s.name),
        focus: suggestionFocus,
      });
      setSuggestions(items);
    } catch (err) {
      setSuggestionError(
        err instanceof Error ? err.message : 'Unable to fetch travel ideas right now.'
      );
    } finally {
      setLoadingSuggestions(false);
    }
  }

  async function handleQuickReorder(stopId: string, direction: 'up' | 'down') {
    setBusyStopId(stopId);
    try {
      await onReorderStop(stopId, direction);
    } catch {
      // Handled globally by actionError banner with retry
    } finally {
      setBusyStopId(null);
    }
  }

  async function handleQuickDelete(stopId: string) {
    setBusyStopId(stopId);
    try {
      await onDeleteStop(stopId);
    } catch {
      // Handled globally by actionError banner with retry
    } finally {
      setBusyStopId(null);
    }
  }

  async function handleQuickTravelMode(stopId: string, mode: TravelMode) {
    setBusyStopId(stopId);
    try {
      await onUpdateStop(stopId, { travelModeToNext: mode });
    } catch {
      // Handled globally by actionError banner with retry
    } finally {
      setBusyStopId(null);
    }
  }

  async function handleAddSuggestedStop(item: StopSuggestion) {
    const validModes: TravelMode[] = ['car', 'bus', 'train', 'flight', 'bike', 'walk'];
    const mode = validModes.includes(item.suggestedMode) ? item.suggestedMode : 'car';
    const insertIdx = Math.max(trip.stops.length - 1, 1);
    setBusyStopId('suggested');
    try {
      await onAddStop({
        name: item.name,
        arrivalAt: `${trip.startDate}T13:00`,
        departureAt: `${trip.startDate}T16:00`,
        notes: item.description,
        travelModeToNext: mode,
        legDurationText: item.estimatedDuration || '',
        insertAtIndex: insertIdx,
      });
    } catch {
      // Handled globally by actionError banner with retry
    } finally {
      setBusyStopId(null);
    }
  }

  const isModalOpen = editingStop !== null || insertAtIndex !== null;

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeStopModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen]);

  return (
    <div className="space-y-6">
      {/* Header Row with Polaroid Train-Window Memory Card */}
      <div className="relative scrapbook-paper rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <WashiTapeStrip tone="sage" className="hidden sm:block absolute -top-2 left-8 -rotate-2" />

        <div className="flex items-center gap-4 min-w-0">
          <div className="hidden sm:block">
            <PolaroidMemoryCard
              src={TRAIN_WINDOW_PHOTO}
              alt="Vintage train window framing mountain horizon"
              tilt="-rotate-2"
              tapeTone="ochre"
              sizeClass="w-14 h-16"
            />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#261B15]">
              Multi-Stop Route Planner
            </h1>
            <p className="text-sm text-[#66574C] mt-0.5">
              {trip.origin} to {trip.destination} · {trip.stops.length} stops · Customize travel
              modes per leg or insert stops mid-route.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowSuggestions((v) => !v)}
            className="btn-kraft-tag min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#0F766E]" aria-hidden="true" />
            <span>{showSuggestions ? 'Hide Ideas' : 'Stop Ideas'}</span>
          </button>

          <button
            type="button"
            onClick={() => openAddStopModal(Math.max(trip.stops.length - 1, 0))}
            className="btn-ticket-ink min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Stop</span>
          </button>
        </div>
      </div>

      {/* Interactive Google Maps Route Preview */}
      <TripRouteMap stops={trip.stops} tripName={trip.name} />

      {/* Optional Suggestions Drawer (Strictly isolated from accounting) */}
      {showSuggestions && (
        <section className="scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#261B15]">
                Optional Route &amp; Food Inspiration
              </h2>
              <p className="text-xs text-[#66574C]">
                Discover stops along {trip.origin} to {trip.destination}. Completely separate from
                trip expenses and math.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={suggestionFocus}
                onChange={(e) => setSuggestionFocus(e.target.value)}
                placeholder="e.g. scenic viewpoints, cafes"
                className="min-h-[44px] px-3 py-2 text-sm rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-[#261B15] w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
              <button
                type="button"
                onClick={handleLoadSuggestions}
                disabled={loadingSuggestions}
                className="btn-ticket-teal min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {loadingSuggestions ? 'Finding...' : 'Suggest'}
              </button>
            </div>
          </div>

          {suggestionError && (
            <div className="rounded-2xl bg-amber-50/90 border border-amber-200 px-4 py-3 text-sm text-amber-900 flex items-center justify-between gap-3">
              <span>{suggestionError}</span>
              <button
                type="button"
                onClick={handleLoadSuggestions}
                className="text-xs font-semibold underline shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {suggestions.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {suggestions.map((item, idx) => (
                <div
                  key={`${item.name}-${idx}`}
                  className="scrapbook-inset rounded-xl p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-[#66574C] capitalize">
                      {item.type} · {item.estimatedDuration || 'Flexible'}
                    </div>
                    <div className="font-semibold text-sm text-[#261B15]">{item.name}</div>
                    <p className="text-xs text-[#5E4E42]">{item.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddSuggestedStop(item)}
                    className="btn-kraft-tag min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    + Insert
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Multi-Stop Timeline */}
      <div className="space-y-0">
        {trip.stops.map((stop, idx) => {
          const isOrigin = idx === 0;
          const isDestination = idx === trip.stops.length - 1;
          const stayLabel = computeStayDuration(stop.arrivalAt, stop.departureAt);
          const roleLabel = isOrigin
            ? 'Origin'
            : isDestination
              ? 'Destination'
              : `Stop ${idx}`;

          return (
            <div key={stop.id} className="relative">
              {/* Stop Card */}
              <div className="scrapbook-paper rounded-2xl p-5 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-mono-num text-sm font-bold border ${
                        isOrigin
                          ? 'bg-[#BD384B] text-white border-[#9E2A48]'
                          : isDestination
                            ? 'bg-[#0F766E] text-white border-[#0D6B63]'
                            : 'bg-[#F7EFE0] text-[#261B15] border-[#CBB799]'
                      }`}
                    >
                      {idx + 1}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#66574C]">
                        <span className="font-semibold text-[#9E2A48]">{roleLabel}</span>
                        {stayLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">{stayLabel} stay</span>
                          </>
                        )}
                      </div>
                      <h3 className="font-display text-lg font-bold text-[#261B15]">
                        {stop.name}
                      </h3>
                      {stop.formattedAddress && stop.formattedAddress !== stop.name && (
                        <div className="text-xs text-[#66574C]">{stop.formattedAddress}</div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5E4E42]">
                        <span>Arrive: {formatStopTime(stop.arrivalAt)}</span>
                        <span>Depart: {formatStopTime(stop.departureAt)}</span>
                      </div>
                      {stop.notes && (
                        <p className="text-sm text-[#4A3B30] pt-1">{stop.notes}</p>
                      )}
                    </div>
                  </div>

                  {/* Stop Controls */}
                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
                    <button
                      type="button"
                      onClick={() => handleQuickReorder(stop.id, 'up')}
                      disabled={isOrigin || busyStopId === stop.id}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-[#261B15] hover:bg-[#F4E9D6] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      aria-label={`Move ${stop.name} earlier`}
                      title="Move earlier"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickReorder(stop.id, 'down')}
                      disabled={isDestination || busyStopId === stop.id}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-[#261B15] hover:bg-[#F4E9D6] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      aria-label={`Move ${stop.name} later`}
                      title="Move later"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditStopModal(stop)}
                      disabled={busyStopId === stop.id}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-[#261B15] hover:bg-[#F4E9D6] disabled:opacity-50 cursor-pointer"
                      aria-label={`Edit ${stop.name}`}
                      title="Edit stop"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    {trip.stops.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleQuickDelete(stop.id)}
                        disabled={busyStopId === stop.id}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-[#BE123C] hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                        aria-label={`Remove ${stop.name}`}
                        title="Remove stop"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Inter-Stop Travel Leg Selector + Mid-Route Insertion */}
              {!isDestination && (
                <div className="relative pl-10 sm:pl-12 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span
                    aria-hidden="true"
                    className="absolute left-5 top-0 bottom-0 w-px border-l border-dashed border-[#A68E71]"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TRAVEL_MODES.map((mode) => {
                      const Icon = mode.icon;
                      const active = stop.travelModeToNext === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          disabled={busyStopId === stop.id}
                          onClick={() => handleQuickTravelMode(stop.id, mode.id)}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 cursor-pointer ${
                            active
                              ? 'btn-ticket-ink'
                              : 'btn-kraft-tag'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{mode.label}</span>
                        </button>
                      );
                    })}
                    {stop.legDurationText && (
                      <span className="text-xs text-[#261B15] font-mono-num font-medium inline-flex items-center gap-1 ml-1 bg-[#FFFDF8]/92 border border-[#D2BE9E] px-2.5 py-1 rounded-lg">
                        <Clock className="w-3.5 h-3.5 text-[#BD384B]" aria-hidden="true" />
                        {stop.legDurationText}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openAddStopModal(idx + 1)}
                    className="btn-kraft-tag min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 self-start sm:self-auto whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                    <span>Insert stop here</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add / Edit Stop Modal (Notebook Spread Card) */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#211610]/58 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stop-modal-title"
        >
          <div className="w-full sm:max-w-lg bg-[#FDF9F0] rounded-t-3xl sm:rounded-2xl border border-[#CBB799] p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-[#BD384B]" aria-hidden="true" />
                <h2 id="stop-modal-title" className="font-display text-lg font-bold text-[#261B15]">
                  {editingStop ? 'Edit Route Stop' : 'Add Route Stop'}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeStopModal}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:bg-[#EFE4D2] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmitStop} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="stop-name" className="block text-xs font-semibold text-[#4A3B31]">
                  Location / Stop Search
                </label>
                <PlaceSearchInput
                  id="stop-name"
                  required
                  value={stopName}
                  placeholder="Search a place or enter stop name..."
                  onChangeName={(nextName) => {
                    setStopName(nextName);
                    setStopLat(null);
                    setStopLng(null);
                    setStopPlaceId(null);
                    setStopFormattedAddress(null);
                  }}
                  onSelectPlace={handleSelectPlace}
                />
                {stopFormattedAddress && (
                  <p className="text-[11px] text-[#0F766E] font-medium">
                    Pinned: {stopFormattedAddress}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="stop-arrival"
                    className="block text-xs font-semibold text-[#4A3B31]"
                  >
                    Planned Arrival
                  </label>
                  <input
                    id="stop-arrival"
                    type="datetime-local"
                    value={arrivalAt}
                    onChange={(e) => setArrivalAt(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="stop-departure"
                    className="block text-xs font-semibold text-[#4A3B31]"
                  >
                    Planned Departure
                  </label>
                  <input
                    id="stop-departure"
                    type="datetime-local"
                    value={departureAt}
                    onChange={(e) => setDepartureAt(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
                  />
                </div>
              </div>

              {!(editingStop && trip.stops[trip.stops.length - 1]?.id === editingStop.id) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="stop-mode"
                      className="block text-xs font-semibold text-[#4A3B31]"
                    >
                      Travel Mode to Next Stop
                    </label>
                    <select
                      id="stop-mode"
                      value={travelModeToNext}
                      onChange={(e) => setTravelModeToNext(e.target.value as TravelMode)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
                    >
                      {TRAVEL_MODES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="stop-leg-duration"
                      className="block text-xs font-semibold text-[#4A3B31]"
                    >
                      Leg Transit Time (optional)
                    </label>
                    <input
                      id="stop-leg-duration"
                      type="text"
                      value={legDurationText}
                      onChange={(e) => setLegDurationText(e.target.value)}
                      placeholder="e.g. 1h 20m"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="stop-notes" className="block text-xs font-semibold text-[#4A3B31]">
                  Trip Notes
                </label>
                <textarea
                  id="stop-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Hotel check-in code, ferry pier, lunch reservations..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeStopModal}
                  className="btn-kraft-tag min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-ticket-ink min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Saving...' : editingStop ? 'Save Changes' : 'Add Stop'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
