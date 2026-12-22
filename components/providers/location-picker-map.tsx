"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import type { LeafletEventHandlerFnMap, Map as LeafletMap, Marker as LeafletMarker, TileEvent, TileLayer } from "leaflet";

type MapCoordinates = {
  latitude: number;
  longitude: number;
};

type LocationPickerMapProps = {
  className?: string;
  coordinates: MapCoordinates | null;
  disabled?: boolean;
  onCoordinatesChange: (coordinates: MapCoordinates) => void;
  onUseAddressSearch: () => void;
};

type MapAvailability = "loading" | "ready" | "degraded" | "unavailable";
type TileAvailability = "pending" | "loaded" | "failed";

const SUPPORTED_AREA_CENTER: [number, number] = [56.1304, -106.3468];
const SUPPORTED_AREA_BOUNDS: [[number, number], [number, number]] = [
  [41.4, -141.5],
  [83.4, -52],
];
const SUPPORTED_AREA_ZOOM = 3;
const DEFAULT_LOCAL_CENTER: [number, number] = [43.6532, -79.3832];
const DEFAULT_LOCAL_ZOOM = 11;
const PRIMARY_AREA_CENTER: [number, number] = [50.0007, -85.0002];
const PRIMARY_AREA_ZOOM = 5;
const SELECTED_LOCATION_ZOOM = 13;
const DEFAULT_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const DEFAULT_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL?.trim() || DEFAULT_TILE_URL;
// Trusted deployment HTML, also supplied to Leaflet's attribution control.
const TILE_ATTRIBUTION = process.env.NEXT_PUBLIC_MAP_ATTRIBUTION?.trim() || DEFAULT_ATTRIBUTION;
const MAP_LOAD_TIMEOUT_MS = 12_000;

export function LocationPickerMap({
  className = "h-64",
  coordinates,
  disabled = false,
  onCoordinatesChange,
  onUseAddressSearch,
}: LocationPickerMapProps) {
  const statusId = useId();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const recoveryRef = useRef<HTMLDivElement | null>(null);
  const addressActionRef = useRef<HTMLButtonElement | null>(null);
  const focusRecoveryRef = useRef(false);
  const focusMapRef = useRef(false);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<LeafletMarker | null>(null);
  const lastCenteredCoordinatesRef = useRef<MapCoordinates | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const onCoordinatesChangeRef = useRef(onCoordinatesChange);
  const disabledRef = useRef(disabled);
  const unavailableRef = useRef(false);
  const availabilityRef = useRef<MapAvailability>("loading");
  const viewRef = useRef<{ center: [number, number]; zoom: number }>({
    center: DEFAULT_LOCAL_CENTER, zoom: DEFAULT_LOCAL_ZOOM,
  });
  const [availability, setAvailability] = useState<MapAvailability>("loading");
  const [hasRecovery, setHasRecovery] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [isMapReady, setIsMapReady] = useState(false);

  useEffect(() => {
    onCoordinatesChangeRef.current = onCoordinatesChange;
  }, [onCoordinatesChange]);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  useEffect(() => {
    const active = document.activeElement;
    if (availability === "unavailable" && focusRecoveryRef.current) {
      focusRecoveryRef.current = false;
      if (active === document.body || (active && frameRef.current?.contains(active))) {
        addressActionRef.current?.focus();
      }
    }
    if (availability === "ready" && focusMapRef.current) {
      focusMapRef.current = false;
      if (active === document.body) containerRef.current?.focus();
    }
  }, [availability]);

  useEffect(() => {
    let disposed = false;
    let terminal = false;
    let assessmentQueued = false;
    let layer: TileLayer | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const tiles = new Map<HTMLElement, TileAvailability>();

    function clearDeadline() {
      if (deadline !== undefined) clearTimeout(deadline);
      deadline = undefined;
    }

    function updateAvailability(next: MapAvailability) {
      if (disposed || terminal) return;
      if (next === "ready" && recoveryRef.current?.contains(document.activeElement)) {
        focusMapRef.current = true;
      }
      availabilityRef.current = next;
      setAvailability(next);
      if (next === "ready") setHasRecovery(false);
      else if (next === "degraded" || next === "unavailable") setHasRecovery(true);
    }

    function visibleTiles() {
      const counts = { pending: 0, loaded: 0, failed: 0 };
      const bounds = containerRef.current?.getBoundingClientRect();
      if (!bounds) return counts;
      for (const [tile, state] of tiles) {
        if (!tile.isConnected) { tiles.delete(tile); continue; }
        const rect = tile.getBoundingClientRect();
        if (rect.width && rect.height && rect.right > bounds.left && rect.left < bounds.right
          && rect.bottom > bounds.top && rect.top < bounds.bottom) counts[state]++;
      }
      return counts;
    }

    function unavailable() {
      if (disposed || terminal) return;
      focusRecoveryRef.current = Boolean(frameRef.current?.contains(document.activeElement));
      updateAvailability("unavailable");
      terminal = true;
      unavailableRef.current = true;
      clearDeadline();
      // Stop this failed layer; address edits must not keep requesting bad tiles.
      layer?.off(handlers);
      layer?.remove();
      tiles.clear();
      markerRef.current?.dragging?.disable();
    }

    function armDeadline() {
      if (deadline !== undefined || disposed || terminal) return;
      deadline = setTimeout(() => {
        deadline = undefined;
        if (disposed || terminal) return;
        if (visibleTiles().loaded > 0) updateAvailability("degraded");
        else unavailable();
      }, MAP_LOAD_TIMEOUT_MS);
    }

    function assessTiles() {
      if (disposed || terminal) return;
      const counts = visibleTiles();
      if (counts.pending) armDeadline();
      else if (counts.loaded || counts.failed) clearDeadline();
      if (counts.loaded) {
        updateAvailability(counts.failed ? "degraded" : counts.pending ? "loading" : "ready");
      } else if (counts.failed && !counts.pending) unavailable();
      else { updateAvailability("loading"); armDeadline(); }
    }

    function onTileStart(event: TileEvent) {
      if (disposed || terminal) return;
      tiles.set(event.tile, "pending");
      // Leaflet starts tiles inside a DocumentFragment. Wait until the batch is
      // attached before discarding detached tiles or measuring the viewport.
      if (!assessmentQueued) {
        assessmentQueued = true;
        queueMicrotask(() => {
          assessmentQueued = false;
          assessTiles();
        });
      }
    }
    function onTileLoad(event: TileEvent) {
      if (disposed || terminal) return;
      tiles.set(event.tile, "loaded");
      assessTiles();
    }
    function onTileError(event: TileEvent) {
      if (disposed || terminal) return;
      tiles.set(event.tile, "failed");
      assessTiles();
    }
    const handlers: LeafletEventHandlerFnMap = {
      loading: armDeadline, tileloadstart: onTileStart, tileload: onTileLoad,
      tileerror: onTileError, tileunload: (event) => { tiles.delete(event.tile); },
      // A completed grid batch may contain errors; it is not itself success.
      load: assessTiles,
    };

    function rememberView() {
      const map = mapRef.current;
      if (disposed || !map) return;
      const center = map.getCenter();
      viewRef.current = { center: [center.lat, center.lng], zoom: map.getZoom() };
      assessTiles();
    }

    armDeadline();

    async function initializeMap() {
      if (!containerRef.current || mapRef.current) {
        return;
      }

      try {
        const leaflet = await import("leaflet");

        if (disposed || terminal || !containerRef.current) {
          return;
        }

        leafletRef.current = leaflet;
        const map = leaflet
          .map(containerRef.current, {
            boxZoom: true,
            center: viewRef.current.center,
            doubleClickZoom: "center",
            dragging: true,
            inertia: true,
            keyboard: true,
            keyboardPanDelta: 120,
            maxBounds: SUPPORTED_AREA_BOUNDS,
            maxBoundsViscosity: 0.65,
            minZoom: SUPPORTED_AREA_ZOOM,
            scrollWheelZoom: "center",
            touchZoom: "center",
            wheelDebounceTime: 30,
            wheelPxPerZoomLevel: 90,
            worldCopyJump: true,
            zoom: viewRef.current.zoom,
            zoomAnimation: true,
            zoomControl: false,
            zoomDelta: 0.5,
            zoomSnap: 0.5,
          })
          .setView(viewRef.current.center, viewRef.current.zoom);
        mapRef.current = map;
        map.attributionControl.setPrefix(false).addAttribution(
          '<a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a>',
        );

        layer = leaflet
          .tileLayer(TILE_URL, {
            attribution: TILE_ATTRIBUTION,
            crossOrigin: true,
            // Client navigation can retain an auth page's no-referrer policy.
            // Identify the site to the tile service without sharing paths/queries.
            referrerPolicy: "strict-origin",
            maxZoom: 19,
            updateWhenIdle: true,
            updateWhenZooming: false,
          })
          .on(handlers)
          .addTo(map);

        map.on("click", (event) => {
          if (disabledRef.current || unavailableRef.current) {
            return;
          }

          onCoordinatesChangeRef.current({
            latitude: event.latlng.lat,
            longitude: event.latlng.lng,
          });
        });

        map.on("moveend", rememberView);
        setIsMapReady(true);
      } catch {
        unavailable();
      }
    }

    void initializeMap();

    return () => {
      disposed = true;
      clearDeadline();
      layer?.off(handlers);
      tiles.clear();
      markerRef.current = null;
      leafletRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [attempt]);

  useEffect(() => {
    const map = mapRef.current;
    const leaflet = leafletRef.current;

    if (!map || !leaflet) {
      return;
    }

    if (!coordinates) {
      lastCenteredCoordinatesRef.current = null;
      if (markerRef.current) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
      return;
    }

    const point: [number, number] = [
      coordinates.latitude,
      coordinates.longitude,
    ];

    if (!markerRef.current) {
      const icon = leaflet.divIcon({
        className: "myrealhub-map-pin-container",
        html: '<span class="myrealhub-map-pin" aria-hidden="true"></span>',
        iconAnchor: [16, 38],
        iconSize: [32, 40],
      });
      const marker = leaflet
        .marker(point, {
          alt: "Selected property location",
          autoPan: true,
          draggable: !disabled && !unavailableRef.current,
          icon,
          keyboard: true,
          title: "Drag to change the property location",
        })
        .addTo(map);

      marker.on("dragend", () => {
        const nextPoint = marker.getLatLng();

        onCoordinatesChangeRef.current({
          latitude: nextPoint.lat,
          longitude: nextPoint.lng,
        });
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng(point);
      if (disabled || unavailableRef.current) {
        markerRef.current.dragging?.disable();
      } else {
        markerRef.current.dragging?.enable();
      }
    }

    // A new location centers the map. Recreating the renderer on retry (or
    // toggling controls) must retain a view the user has moved away from it.
    if (lastCenteredCoordinatesRef.current !== coordinates) {
      lastCenteredCoordinatesRef.current = coordinates;
      map.flyTo(point, Math.max(map.getZoom(), SELECTED_LOCATION_ZOOM), {
        animate: true,
        duration: 0.6,
      });
    }
  }, [coordinates, disabled, isMapReady]);

  function stopMapControlPropagation(event: PointerEvent<HTMLDivElement>) {
    event.stopPropagation();
  }

  function retryMap() {
    if (availabilityRef.current === "loading") return;
    availabilityRef.current = "loading";
    unavailableRef.current = false;
    focusRecoveryRef.current = false;
    setAvailability("loading");
    setIsMapReady(false);
    setAttempt((current) => current + 1);
  }

  function zoomIn() {
    mapRef.current?.zoomIn(0.5);
  }

  function zoomOut() {
    mapRef.current?.zoomOut(0.5);
  }

  function resetToSupportedArea() {
    mapRef.current?.setView(SUPPORTED_AREA_CENTER, SUPPORTED_AREA_ZOOM, {
      animate: true,
    });
  }

  function resetToDefaultLocalArea() {
    mapRef.current?.setView(DEFAULT_LOCAL_CENTER, DEFAULT_LOCAL_ZOOM, {
      animate: true,
    });
  }

  function resetToPrimaryArea() {
    mapRef.current?.setView(PRIMARY_AREA_CENTER, PRIMARY_AREA_ZOOM, {
      animate: true,
    });
  }

  function recenterSelectedLocation() {
    if (!coordinates) {
      resetToDefaultLocalArea();
      return;
    }

    const map = mapRef.current;

    if (!map) {
      return;
    }

    map.setView(
      [coordinates.latitude, coordinates.longitude],
      Math.max(map.getZoom(), SELECTED_LOCATION_ZOOM),
      {
        animate: true,
      },
    );
  }

  const controlButtonClassName =
    "min-h-9 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 shadow-sm transition hover:border-stone-400 hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-50";

  const controlsDisabled = !isMapReady || availability === "unavailable";
  const message = availability === "unavailable"
    ? "The map is temporarily unavailable. You can still search by address or postal code, or choose a region in the filters."
    : availability === "degraded"
      ? "Some map tiles could not load. You can still search by address or choose a region in the filters."
      : availability === "loading"
        ? "Loading map. Address search is available while it loads."
        : "Map loaded.";

  return (
    <div className="space-y-3">
    <div ref={frameRef} className="relative isolate overflow-hidden rounded-xl border border-stone-200 bg-stone-100">
      <div
        key={attempt}
        ref={containerRef}
        className={`myrealhub-location-map w-full ${className}`}
        role="region"
        aria-label="Map for choosing a property location"
        aria-describedby={statusId}
        aria-busy={availability === "loading"}
        aria-hidden={availability === "unavailable" || undefined}
        inert={availability === "unavailable" || undefined}
        style={availability === "unavailable" ? { visibility: "hidden" } : undefined}
      />
      <div
        className="absolute right-2 top-2 z-[500] flex max-w-[calc(100%-1rem)] flex-wrap justify-end gap-1.5"
        role="group"
        aria-label="Map controls"
        onPointerDown={stopMapControlPropagation}
      >
        <button
          type="button"
          className={`${controlButtonClassName} min-w-8 text-base leading-none`}
          onClick={zoomIn}
          disabled={controlsDisabled}
          aria-label="Zoom map in"
        >
          +
        </button>
        <button
          type="button"
          className={`${controlButtonClassName} min-w-8 text-base leading-none`}
          onClick={zoomOut}
          disabled={controlsDisabled}
          aria-label="Zoom map out"
        >
          −
        </button>
        <button
          type="button"
          className={controlButtonClassName}
          onClick={recenterSelectedLocation}
          disabled={controlsDisabled}
        >
          Recenter
        </button>
        <button
          type="button"
          className={controlButtonClassName}
          onClick={resetToPrimaryArea}
          disabled={controlsDisabled}
        >
          Primary area
        </button>
        <button
          type="button"
          className={controlButtonClassName}
          onClick={resetToSupportedArea}
          disabled={controlsDisabled}
        >
          All areas
        </button>
      </div>
      {availability === "unavailable" ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center bg-stone-100 p-6 text-center text-lg font-semibold text-stone-700">
          Map unavailable
        </div>
      ) : null}
    </div>
    <p id={statusId} role="status" aria-live="polite" aria-atomic="true"
      className={availability === "ready" ? "sr-only" : `rounded-xl px-3 py-2 text-sm leading-6 ${availability === "loading" ? "bg-stone-50 text-stone-600" : "border border-amber-200 bg-amber-50 text-amber-900"}`}>
      {message}
    </p>
    {hasRecovery ? (
      <div ref={recoveryRef} className="flex flex-wrap gap-2">
        <button ref={addressActionRef} type="button" onClick={onUseAddressSearch} className={controlButtonClassName}>
          Use address search
        </button>
        <button type="button" onClick={retryMap} aria-disabled={availability === "loading"}
          className={`${controlButtonClassName} ${availability === "loading" ? "cursor-wait opacity-60" : ""}`}>
          {availability === "loading" ? "Loading map…" : "Retry map"}
        </button>
      </div>
    ) : null}
    {availability === "unavailable" ? (
      <p className="text-xs leading-5 text-stone-600">
        <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="underline">Geoapify</a>
        {" · "}<span dangerouslySetInnerHTML={{ __html: TILE_ATTRIBUTION }} />
      </p>
    ) : null}
    </div>
  );
}
