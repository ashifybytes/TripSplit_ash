import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { Trip } from '../shared/types.ts';

interface TripSwitcherProps {
  trips: Trip[];
  activeTripId: string | null;
  onSelectTrip: (tripId: string) => void;
}

export function TripSwitcher({
  trips,
  activeTripId,
  onSelectTrip,
}: TripSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) ?? trips[0] ?? null,
    [trips, activeTripId]
  );

  const filteredTrips = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = trips.filter((t) => {
      if (!q) return true;
      const statusText = t.status === 'closed' ? 'closed past settled' : 'active current';
      return (
        t.name.toLowerCase().includes(q) ||
        t.origin.toLowerCase().includes(q) ||
        t.destination.toLowerCase().includes(q) ||
        t.baseCurrency.toLowerCase().includes(q) ||
        statusText.includes(q)
      );
    });
    // Order active trips first, then past/closed trips, preserving relative order
    return [
      ...matches.filter((t) => t.status !== 'closed'),
      ...matches.filter((t) => t.status === 'closed'),
    ];
  }, [trips, query]);

  useEffect(() => {
    if (!open) return;
    setHighlightedIndex(0);
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function handleOutsidePointer(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsidePointer);
    return () => document.removeEventListener('mousedown', handleOutsidePointer);
  }, [open]);

  function selectAndClose(tripId: string) {
    onSelectTrip(tripId);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredTrips.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredTrips.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredTrips.length > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + filteredTrips.length) % filteredTrips.length
        );
      }
      return;
    }
    if (e.key === 'Enter' && document.activeElement === searchInputRef.current) {
      if (filteredTrips.length > 0) {
        e.preventDefault();
        const chosen = filteredTrips[highlightedIndex] ?? filteredTrips[0];
        if (chosen) selectAndClose(chosen.id);
      }
    }
  }

  if (!activeTrip) return null;

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      className="relative flex items-center gap-2"
    >
      <label
        htmlFor="trip-switcher-btn"
        className="text-xs font-medium text-[#5E4E42] whitespace-nowrap"
      >
        Trip
      </label>

      <button
        ref={triggerRef}
        id="trip-switcher-btn"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="trip-switcher-listbox"
        onClick={() => setOpen((v) => !v)}
        className="btn-kraft-tag min-h-[40px] px-3 py-1.5 rounded-xl text-sm font-semibold max-w-[230px] sm:max-w-[280px] inline-flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BD384B]"
      >
        <span className="truncate">
          {activeTrip.name} ({activeTrip.baseCurrency})
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#5E4E42] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id="trip-switcher-listbox"
          role="listbox"
          aria-label="Trips"
          className="absolute left-0 top-full mt-2 w-[310px] sm:w-[350px] max-w-[calc(100vw-2rem)] z-40 rounded-2xl bg-[#FFFDF8] border border-[#D2BE9E] shadow-xl overflow-hidden"
        >
          {/* Search Input */}
          <div className="p-2.5 border-b border-[#EAE0CE] bg-[#F7EFE0]">
            <div className="relative flex items-center">
              <Search
                className="w-4 h-4 text-[#7D6B5D] absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search trips by name or place..."
                aria-label="Search trips"
                className="w-full min-h-[38px] pl-9 pr-8 py-1.5 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#8E7C6D] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2 p-1 rounded-md text-[#7D6B5D] hover:text-[#261B15] hover:bg-[#EFE4D2] cursor-pointer"
                  aria-label="Clear trip search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Filtered Trip Options */}
          <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
            {filteredTrips.length === 0 ? (
              <div className="px-3 py-6 text-center space-y-2">
                <p className="text-xs text-[#66574C]">
                  No trips matching &ldquo;{query.trim()}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="btn-kraft-tag px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Show all trips
                </button>
              </div>
            ) : (
              filteredTrips.map((trip, idx) => {
                const isSelected = trip.id === activeTrip.id;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={trip.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => selectAndClose(trip.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#F4E6CE] text-[#261B15]'
                        : isHighlighted
                          ? 'bg-[#FAF2E4] text-[#261B15]'
                          : 'text-[#3D3027] hover:bg-[#FAF2E4]'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-semibold truncate">{trip.name}</div>
                      <div className="text-[11px] text-[#66574C] truncate">
                        {trip.origin} to {trip.destination} · {trip.baseCurrency} ·{' '}
                        {trip.status === 'closed' ? 'Past / Closed' : 'Active'}
                      </div>
                    </div>
                    {isSelected && (
                      <Check
                        className="w-4 h-4 text-[#9E2A48] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
