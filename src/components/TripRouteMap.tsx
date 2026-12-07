// Modern Google Maps Platform Route.computeRoutes + AdvancedMarker + Pin + InfoWindow
// Docs: https://developers.google.com/maps/documentation/javascript/routes?utm_campaign=gmp_mcp_codeassist_v1_aistudio
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  InfoWindow,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, Loader2, Map as MapIcon, Navigation, RotateCcw } from 'lucide-react';
import { hasGoogleMapsApiKey, notifyIfMapsQuotaError } from '../lib/mapsConfig.ts';
import type { RouteStop, TravelMode } from '../shared/types.ts';

interface TripRouteMapProps {
  stops: RouteStop[];
  tripName: string;
}

interface ResolvedStopMarker {
  stop: RouteStop;
  index: number;
  position: google.maps.LatLngLiteral;
  legDistanceText?: string;
  legDurationText?: string;
}

interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
  effectiveModeLabel: string;
  modeNote: string | null;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }
  return `${Math.round(meters)} m`;
}

function formatDuration(ms: number): string {
  const totalMins = Math.round(ms / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

function resolveComputeTravelMode(stops: RouteStop[]): {
  sdkMode: google.maps.TravelModeString;
  label: string;
  modeNote: string | null;
} {
  const legModes = stops
    .slice(0, -1)
    .map((s) => s.travelModeToNext)
    .filter((m): m is TravelMode => Boolean(m));

  if (stops.length === 2 && legModes.length === 1) {
    const m = legModes[0];
    if (m === 'walk') return { sdkMode: 'WALKING', label: 'Walking', modeNote: null };
    if (m === 'bike') return { sdkMode: 'BICYCLING', label: 'Cycling', modeNote: null };
    if (m === 'bus' || m === 'train') {
      return { sdkMode: 'TRANSIT', label: m === 'train' ? 'Rail / Transit' : 'Bus / Transit', modeNote: null };
    }
    if (m === 'flight') {
      return {
        sdkMode: 'DRIVING',
        label: 'Multi-stop route',
        modeNote: 'Flight leg shown via ground route overview.',
      };
    }
    return { sdkMode: 'DRIVING', label: 'Driving', modeNote: null };
  }

  if (legModes.length > 0 && legModes.every((m) => m === 'walk')) {
    return { sdkMode: 'WALKING', label: 'Walking', modeNote: null };
  }
  if (legModes.length > 0 && legModes.every((m) => m === 'bike')) {
    return { sdkMode: 'BICYCLING', label: 'Cycling', modeNote: null };
  }

  const hasMixedNonDriving = legModes.some((m) => m === 'flight' || m === 'train' || m === 'bus');
  return {
    sdkMode: 'DRIVING',
    label: 'Multi-stop route',
    modeNote: hasMixedNonDriving
      ? 'Multi-stop path rendered across waypoints; check per-leg badges below for train, bus, or flight legs.'
      : null,
  };
}

function serializeStopEndpoint(stop: RouteStop): string {
  if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
    return `${stop.lat.toFixed(6)},${stop.lng.toFixed(6)}`;
  }
  return stop.formattedAddress?.trim() || stop.name.trim();
}

function toRouteEndpoint(stop: RouteStop): string | google.maps.LatLngLiteral {
  if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
    return { lat: stop.lat, lng: stop.lng };
  }
  return stop.formattedAddress?.trim() || stop.name.trim();
}

function buildGoogleMapsDirectionsUrl(stops: RouteStop[]): string {
  if (stops.length < 2) return 'https://www.google.com/maps';
  const origin = encodeURIComponent(serializeStopEndpoint(stops[0]));
  const destination = encodeURIComponent(serializeStopEndpoint(stops[stops.length - 1]));
  const intermediates = stops.slice(1, -1).map(serializeStopEndpoint);
  const base = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}`;
  if (intermediates.length === 0) return base;
  return `${base}&waypoints=${encodeURIComponent(intermediates.join('|'))}`;
}

function StopMarkerWithInfo({
  item,
  totalStops,
  isSelected,
  onSelect,
  onClose,
}: {
  item: ResolvedStopMarker;
  totalStops: number;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const isOrigin = item.index === 0;
  const isDestination = item.index === totalStops - 1;

  const pinColors = isOrigin
    ? { background: '#4F46E5', borderColor: '#312E81', glyphColor: '#FFFFFF' }
    : isDestination
      ? { background: '#0D9488', borderColor: '#115E59', glyphColor: '#FFFFFF' }
      : { background: '#F97316', borderColor: '#9A3412', glyphColor: '#FFFFFF' };

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={item.position}
        title={`${item.index + 1}. ${item.stop.name}`}
        onClick={onSelect}
      >
        <Pin
          background={pinColors.background}
          borderColor={pinColors.borderColor}
          glyphColor={pinColors.glyphColor}
          glyphText={String(item.index + 1)}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={240} onCloseClick={onClose}>
          <div className="space-y-1 text-slate-900 p-0.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {isOrigin ? 'Origin' : isDestination ? 'Destination' : `Stop ${item.index}`}
            </div>
            <div className="text-sm font-bold text-slate-900">{item.stop.name}</div>
            {item.stop.formattedAddress && (
              <div className="text-xs text-slate-600">{item.stop.formattedAddress}</div>
            )}
            {(item.legDistanceText || item.legDurationText) && (
              <div className="text-xs font-medium text-indigo-700 pt-0.5">
                Next leg: {[item.legDistanceText, item.legDurationText].filter(Boolean).join(' · ')}
              </div>
            )}
            {item.stop.notes && (
              <div className="text-xs text-slate-600 pt-0.5 border-t border-slate-100">
                {item.stop.notes}
              </div>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function TripRouteController({
  stops,
  retryNonce,
  onSummary,
  onMarkers,
  onLoading,
  onError,
}: {
  stops: RouteStop[];
  retryNonce: number;
  onSummary: (summary: RouteSummary | null) => void;
  onMarkers: (markers: ResolvedStopMarker[]) => void;
  onLoading: (loading: boolean) => void;
  onError: (error: string | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ComputeRoutesPromise;
  } | null>(null);
  const stopsRef = useRef(stops);
  const callbacksRef = useRef({ onSummary, onMarkers, onLoading, onError });

  useEffect(() => {
    stopsRef.current = stops;
    callbacksRef.current = { onSummary, onMarkers, onLoading, onError };
  });

  const { sdkMode, label: modeLabel, modeNote } = useMemo(
    () => resolveComputeTravelMode(stops),
    [stops]
  );

  const serializedStops = useMemo(
    () => stops.map((s) => `${s.id}:${serializeStopEndpoint(s)}`).join('|'),
    [stops]
  );

  useEffect(() => {
    const {
      onSummary: setSummary,
      onMarkers: setMarkers,
      onLoading: setLoading,
      onError: setErr,
    } = callbacksRef.current;

    if (stops.length < 2) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      setSummary(null);
      setMarkers([]);
      setErr(null);
      setLoading(false);
      return;
    }

    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      setLoading(false);
      return;
    }

    const requestKey = `${serializedStops}::${sdkMode}::${retryNonce}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      setLoading(false);
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const currentStops = stopsRef.current;
      const originEndpoint = toRouteEndpoint(currentStops[0]);
      const destEndpoint = toRouteEndpoint(currentStops[currentStops.length - 1]);
      const intermediateStops = currentStops.slice(1, -1);

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: originEndpoint,
        destination: destEndpoint,
        ...(intermediateStops.length > 0 && sdkMode !== 'TRANSIT'
          ? {
              intermediates: intermediateStops.map((s) => ({
                location: toRouteEndpoint(s),
              })),
            }
          : {}),
        travelMode: sdkMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    setErr(null);
    setLoading(true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        setLoading(false);

        if (!routes || routes.length === 0) {
          setSummary(null);
          setErr('Google Maps could not find a drivable/transit path between these exact stops. Try refining a stop name.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#4F46E5',
            strokeWeight: 5,
            strokeOpacity: 0.9,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const currentStops = stopsRef.current;
        const legs = primaryRoute.legs ?? [];
        const resolved: ResolvedStopMarker[] = [];

        currentStops.forEach((stop, idx) => {
          let position: google.maps.LatLngLiteral | null = null;
          if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
            position = { lat: stop.lat, lng: stop.lng };
          } else if (idx < legs.length && legs[idx]?.startLocation) {
            const loc = legs[idx].startLocation!;
            position = { lat: loc.lat, lng: loc.lng };
          } else if (idx === currentStops.length - 1 && legs.length > 0) {
            const lastLeg = legs[legs.length - 1];
            if (lastLeg?.endLocation) {
              position = { lat: lastLeg.endLocation.lat, lng: lastLeg.endLocation.lng };
            }
          }

          if (position) {
            const nextLeg = idx < legs.length ? legs[idx] : undefined;
            resolved.push({
              stop,
              index: idx,
              position,
              legDistanceText: nextLeg?.localizedValues?.distance ?? undefined,
              legDurationText: nextLeg?.localizedValues?.duration ?? undefined,
            });
          }
        });

        setMarkers(resolved);
        setSummary({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          effectiveModeLabel: modeLabel,
          modeNote,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        // Keep lastFetchedKeyRef latched on error to prevent automatic retry loops
        lastFetchedKeyRef.current = requestKey;
        setLoading(false);
        setSummary(null);
        notifyIfMapsQuotaError(err);
        console.error('Error computing routes:', err);

        // Fallback markers for stops that already have coordinates
        const coordMarkers: ResolvedStopMarker[] = stopsRef.current
          .map((stop, index) =>
            typeof stop.lat === 'number' && typeof stop.lng === 'number'
              ? { stop, index, position: { lat: stop.lat, lng: stop.lng } }
              : null
          )
          .filter((x): x is ResolvedStopMarker => x !== null);
        setMarkers(coordMarkers);

        setErr('Unable to calculate route polyline for these stop labels right now.');
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, serializedStops, sdkMode, modeLabel, modeNote, retryNonce, stops.length]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

export function TripRouteMap({ stops }: TripRouteMapProps) {
  const mapsEnabled = hasGoogleMapsApiKey();
  const [summary, setSummary] = useState<RouteSummary | null>(null);
  const [markers, setMarkers] = useState<ResolvedStopMarker[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const defaultCenter = useMemo<google.maps.LatLngLiteral>(() => {
    const withCoord = stops.find(
      (s) => typeof s.lat === 'number' && typeof s.lng === 'number'
    );
    if (withCoord && typeof withCoord.lat === 'number' && typeof withCoord.lng === 'number') {
      return { lat: withCoord.lat, lng: withCoord.lng };
    }
    return { lat: 40.6333, lng: 14.6029 };
  }, [stops]);

  const handleRetry = useCallback(() => {
    setError(null);
    setRetryNonce((n) => n + 1);
  }, []);

  const externalMapsUrl = useMemo(() => buildGoogleMapsDirectionsUrl(stops), [stops]);

  if (!mapsEnabled) {
    return (
      <section className="scrapbook-paper rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F7EFE0] border border-[#CBB799] text-[#BD384B] flex items-center justify-center shrink-0">
            <MapIcon className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-[#261B15]">
              Interactive Route Map
            </h2>
            <p className="text-xs text-[#66574C] mt-0.5">
              Connect a Google Maps Platform API key in environment secrets to preview live routes and place pins here.
            </p>
          </div>
        </div>
        <a
          href={externalMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-kraft-tag min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
        >
          <span>Open in Google Maps</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </section>
    );
  }

  return (
    <section
      aria-label="Interactive Google Maps route preview"
      className="scrapbook-paper rounded-2xl overflow-hidden"
    >
      {/* Map Summary Strip */}
      <div className="px-5 py-3.5 border-b border-[#EAE0CE] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <Navigation className="w-4 h-4 text-[#BD384B] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-sm sm:text-base font-semibold text-[#261B15]">
              Live Google Maps Route
            </h2>
          </div>

          {loading ? (
            <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" aria-hidden="true" />
              Calculating route...
            </span>
          ) : summary ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-mono-num font-semibold text-slate-900">
                {formatDistance(summary.distanceMeters)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {formatDuration(summary.durationMillis)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{summary.effectiveModeLabel}</span>
            </div>
          ) : null}
        </div>

        <a
          href={externalMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-rose-glass min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <span>Open in Google Maps</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>

      {summary?.modeNote && (
        <div className="px-5 py-2 bg-[#FAF7F2] border-b border-[#EFECE6] text-xs text-slate-600">
          {summary.modeNote}
        </div>
      )}

      {error && (
        <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1 font-semibold underline shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Map Canvas with Explicit Height */}
      <div className="w-full h-[320px] sm:h-[380px] relative bg-slate-100">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={defaultCenter}
          defaultZoom={7}
          gestureHandling="greedy"
          mapTypeControl={false}
          streetViewControl={false}
          fullscreenControl={true}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        >
          <TripRouteController
            stops={stops}
            retryNonce={retryNonce}
            onSummary={setSummary}
            onMarkers={setMarkers}
            onLoading={setLoading}
            onError={setError}
          />

          {markers.map((item) => (
            <StopMarkerWithInfo
              key={item.stop.id}
              item={item}
              totalStops={stops.length}
              isSelected={selectedStopId === item.stop.id}
              onSelect={() => setSelectedStopId(item.stop.id)}
              onClose={() => setSelectedStopId(null)}
            />
          ))}
        </GoogleMap>
      </div>
    </section>
  );
}
