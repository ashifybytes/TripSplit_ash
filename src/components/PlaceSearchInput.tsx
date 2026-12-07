// Modern Places API (New) AutocompleteSuggestion + AutocompleteSessionToken + Place.fetchFields
// Docs: https://developers.google.com/maps/documentation/javascript/place-autocomplete-new?utm_campaign=gmp_mcp_codeassist_v1_aistudio
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, RotateCcw } from 'lucide-react';
import { hasGoogleMapsApiKey, notifyIfMapsQuotaError } from '../lib/mapsConfig.ts';

export interface SelectedPlacePayload {
  name: string;
  lat: number | null;
  lng: number | null;
  placeId: string | null;
  formattedAddress: string | null;
}

interface PlaceSearchInputProps {
  id: string;
  value: string;
  placeholder?: string;
  required?: boolean;
  onChangeName: (name: string) => void;
  onSelectPlace: (place: SelectedPlacePayload) => void;
}

function PlacesAutocompleteInner({
  id,
  value,
  placeholder,
  required,
  onChangeName,
  onSelectPlace,
}: PlaceSearchInputProps) {
  const placesLib = useMapsLibrary('places');

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const skipNextFetchRef = useRef(false);

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = value.trim();

  useEffect(() => {
    if (!placesLib) return;

    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setIsOpen((res.suggestions ?? []).length > 0);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          // Keep lastFetchedKeyRef latched so failed requests never auto-retry
          completed = true;
          notifyIfMapsQuotaError(err);
          setSuggestions([]);
          setIsOpen(false);
          setIsLoading(false);
          setError('Place suggestions unavailable right now — you can still enter any stop name manually.');
          console.error('Autocomplete request failed:', err);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, retryCount]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setSuggestions([]);
    setIsOpen(false);
    setError(null);
    setIsLoading(false);
  }, []);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const prediction = suggestion.placePrediction;
      const fallbackName = prediction.mainText?.text || prediction.text.text;
      const place = prediction.toPlace();

      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });

        const lat = place.location?.lat() ?? null;
        const lng = place.location?.lng() ?? null;
        const displayName = place.displayName || fallbackName;
        const formattedAddress = place.formattedAddress ?? null;
        const placeId = place.id || prediction.placeId || null;

        skipNextFetchRef.current = true;
        onSelectPlace({
          name: displayName,
          lat,
          lng,
          placeId,
          formattedAddress,
        });
        resetSession();
      } catch (err: unknown) {
        notifyIfMapsQuotaError(err);
        console.error('Place detail fetch halted:', err);
        skipNextFetchRef.current = true;
        onSelectPlace({
          name: fallbackName,
          lat: null,
          lng: null,
          placeId: prediction.placeId || null,
          formattedAddress: null,
        });
        resetSession();
      }
    },
    [placesLib, onSelectPlace, resetSession]
  );

  return (
    <div className="relative">
      <div className="relative">
        <MapPin
          className="w-4 h-4 text-[#857262] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          id={id}
          type="text"
          required={required}
          value={value}
          onChange={(e) => {
            onChangeName(e.target.value);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpen(true);
          }}
          placeholder={placeholder || 'Search for a stop or enter location'}
          autoComplete="off"
          className="w-full min-h-[44px] pl-9 pr-9 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
        />
        {isLoading && (
          <Loader2
            className="w-4 h-4 text-[#BD384B] animate-spin absolute right-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
        )}
      </div>

      {isOpen && suggestions.length > 0 && (
        <ul
          role="listbox"
          aria-label="Place suggestions"
          className="absolute z-30 mt-1.5 w-full rounded-xl border border-[#CBB799] bg-[#FFFDF8] shadow-xl max-h-56 overflow-y-auto divide-y divide-[#EAE0CE]"
        >
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            const mainText = pred.mainText?.text || pred.text.text;
            const secondaryText = pred.secondaryText?.text || '';
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => {
                    void handleSelectSuggestion(suggestion);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-[#F7EFE0] transition-colors flex items-start gap-2.5 cursor-pointer"
                >
                  <MapPin className="w-4 h-4 text-[#BD384B] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#261B15] truncate">{mainText}</div>
                    {secondaryText && (
                      <div className="text-xs text-[#66574C] truncate">{secondaryText}</div>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              lastFetchedKeyRef.current = null;
              setError(null);
              setRetryCount((c) => c + 1);
            }}
            className="inline-flex items-center gap-1 font-semibold underline shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function PlaceSearchInput(props: PlaceSearchInputProps) {
  if (!hasGoogleMapsApiKey()) {
    return (
      <input
        id={props.id}
        type="text"
        required={props.required}
        value={props.value}
        onChange={(e) => props.onChangeName(e.target.value)}
        placeholder={props.placeholder || 'e.g. Sorrento Marina'}
        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
      />
    );
  }

  return <PlacesAutocompleteInner {...props} />;
}
