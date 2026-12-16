import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { ExternalLink, Loader2, MapPin, RefreshCw, Search, X } from 'lucide-react';
import {
  isQuotaErrorText,
  sanitizeGoogleMapsErrorMessage,
} from '../lib/googleMapsLoader';
import type { EmsStation } from '../types/aed';
import {
  CHUMPHON_SEARCH_BOUNDS,
  type GoogleMapsDiscoveredPlace,
  inferDistrictIdFromPlace,
  inferLocationCategoryFromTypes,
  isWithinChumphonPlaceBounds,
} from '../utils/chumphonPlaceMatcher';
import {
  parseGoogleMapsCoordinatesInput,
  searchChumphonProvincialPlaces,
  type SearchableAedDevice,
} from '../utils/chumphonPlaceSearch';

const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

const PLACE_CACHE_TTL_MS = 30 * 60 * 1000;
const PLACE_DETAILS_TTL_MS = 30 * 60 * 1000;
const AED_SCAN_TTL_MS = 30 * 60 * 1000;
const PLACES_QUOTA_COOLDOWN_MS = 3 * 60 * 1000;
const MAX_TEXT_CACHE_ENTRIES = 60;
const MAX_DETAIL_CACHE_ENTRIES = 120;

const TEXT_SEARCH_STORAGE_KEY = 'chumphon_gmp_text_search_v1';
const PLACE_DETAILS_STORAGE_KEY = 'chumphon_gmp_place_details_v1';
const AED_SCAN_STORAGE_KEY = 'chumphon_gmp_aed_scan_v1';
const PLACES_COOLDOWN_STORAGE_KEY = 'chumphon_gmp_places_cooldown_until';

interface SuggestionItem {
  id: string;
  mainText: string;
  secondaryText: string;
  badgeText?: string;
  resolvedPlace: GoogleMapsDiscoveredPlace;
}

interface TextSearchCacheRecord {
  items: SuggestionItem[];
  expiresAt: number;
}

interface PlaceDetailCacheRecord {
  place: GoogleMapsDiscoveredPlace;
  expiresAt: number;
}

function readSessionJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeSessionJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore sessionStorage quota/privacy errors
  }
}

function loadInitialMap<T extends { expiresAt: number }>(storageKey: string): Map<string, T> {
  const map = new Map<string, T>();
  const raw = readSessionJson<Record<string, T>>(storageKey);
  if (!raw || typeof raw !== 'object') return map;
  const now = Date.now();
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v.expiresAt === 'number' && v.expiresAt > now) {
      map.set(k, v);
    }
  }
  return map;
}

function persistMapToSession<T extends { expiresAt: number }>(
  storageKey: string,
  map: Map<string, T>
): void {
  const now = Date.now();
  const obj: Record<string, T> = {};
  for (const [k, v] of map.entries()) {
    if (v.expiresAt > now) {
      obj[k] = v;
    } else {
      map.delete(k);
    }
  }
  writeSessionJson(storageKey, obj);
}

const textSearchCache = loadInitialMap<TextSearchCacheRecord>(TEXT_SEARCH_STORAGE_KEY);
const placeDetailsCache = loadInitialMap<PlaceDetailCacheRecord>(PLACE_DETAILS_STORAGE_KEY);

let aedScanCache: { places: GoogleMapsDiscoveredPlace[]; expiresAt: number } | null = (() => {
  const stored = readSessionJson<{ places: GoogleMapsDiscoveredPlace[]; expiresAt: number }>(
    AED_SCAN_STORAGE_KEY
  );
  if (stored && typeof stored.expiresAt === 'number' && stored.expiresAt > Date.now()) {
    return stored;
  }
  return null;
})();

function getPlacesCooldownUntil(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.sessionStorage.getItem(PLACES_COOLDOWN_STORAGE_KEY);
    const ts = raw ? Number(raw) : 0;
    if (!Number.isFinite(ts) || ts <= Date.now()) {
      if (raw) window.sessionStorage.removeItem(PLACES_COOLDOWN_STORAGE_KEY);
      return 0;
    }
    return ts;
  } catch {
    return 0;
  }
}

function setPlacesCooldown(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      PLACES_COOLDOWN_STORAGE_KEY,
      String(Date.now() + PLACES_QUOTA_COOLDOWN_MS)
    );
  } catch {
    // Ignore storage errors
  }
}

function clearPlacesCooldown(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PLACES_COOLDOWN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function readCachedTextSearch(key: string): SuggestionItem[] | null {
  const entry = textSearchCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    textSearchCache.delete(key);
    persistMapToSession(TEXT_SEARCH_STORAGE_KEY, textSearchCache);
    return null;
  }
  return entry.items;
}

function writeCachedTextSearch(key: string, items: SuggestionItem[]): void {
  if (textSearchCache.has(key)) {
    textSearchCache.delete(key);
  } else if (textSearchCache.size >= MAX_TEXT_CACHE_ENTRIES) {
    const oldest = textSearchCache.keys().next().value;
    if (oldest) textSearchCache.delete(oldest);
  }
  textSearchCache.set(key, { items, expiresAt: Date.now() + PLACE_CACHE_TTL_MS });
  persistMapToSession(TEXT_SEARCH_STORAGE_KEY, textSearchCache);
}

function cacheDiscoveredPlaces(places: GoogleMapsDiscoveredPlace[]): void {
  const expiresAt = Date.now() + PLACE_DETAILS_TTL_MS;
  for (const place of places) {
    if (placeDetailsCache.has(place.placeId)) {
      placeDetailsCache.delete(place.placeId);
    } else if (placeDetailsCache.size >= MAX_DETAIL_CACHE_ENTRIES) {
      const oldest = placeDetailsCache.keys().next().value;
      if (oldest) placeDetailsCache.delete(oldest);
    }
    placeDetailsCache.set(place.placeId, { place, expiresAt });
  }
  persistMapToSession(PLACE_DETAILS_STORAGE_KEY, placeDetailsCache);
}

function readLatLng(loc: google.maps.LatLng | null | undefined): { lat: number; lng: number } | null {
  if (!loc) return null;
  const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
  const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  return { lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) };
}

function toDiscoveredPlace(place: google.maps.places.Place): GoogleMapsDiscoveredPlace | null {
  const coords = readLatLng(place.location);
  if (!coords || !place.id) return null;

  const displayName = (place.displayName || '').trim() || 'จุดติดตั้งจาก Google Maps';
  const formattedAddress = (place.formattedAddress || '').trim();
  const types = Array.isArray(place.types) ? place.types : [];

  return {
    placeId: place.id,
    displayName,
    formattedAddress,
    lat: coords.lat,
    lng: coords.lng,
    types,
    googleMapsUri: place.googleMapsURI || null,
    inferredDistrictId: inferDistrictIdFromPlace(
      displayName,
      formattedAddress,
      coords.lat,
      coords.lng
    ),
    inferredCategory: inferLocationCategoryFromTypes(types, displayName),
    withinChumphon: isWithinChumphonPlaceBounds(coords.lat, coords.lng),
  };
}

export interface GooglePlaceSearchBoxProps {
  placeholder?: string;
  initialQuery?: string;
  localDevices?: SearchableAedDevice[];
  localEmsStations?: EmsStation[];
  onSelectPlace: (place: GoogleMapsDiscoveredPlace) => void;
}

export function GooglePlaceSearchBox({
  placeholder = 'พิมพ์ชื่อสถานที่ใน จ.ชุมพร หรือวางพิกัด / ลิงก์ Google Maps (กด Enter เพื่อค้นหาบน Google)',
  initialQuery = '',
  localDevices = [],
  localEmsStations = [],
  onSelectPlace,
}: GooglePlaceSearchBoxProps) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState(initialQuery);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [showingGoogleResults, setShowingGoogleResults] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [quotaPaused, setQuotaPaused] = useState(false);

  const userInteractedRef = useRef<boolean>(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    userInteractedRef.current = false;
    setQuery(initialQuery);
    setSuggestions([]);
    setShowingGoogleResults(false);
    setDropdownOpen(false);
    setErrorNotice(null);
    setQuotaPaused(false);
  }, [initialQuery]);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const buildLocalFallbackItems = useCallback(
    (rawText: string): SuggestionItem[] => {
      return searchChumphonProvincialPlaces(rawText, localDevices, localEmsStations, 8).map(
        (entry) => ({
          id: entry.id,
          mainText: entry.displayName,
          secondaryText: entry.secondaryText,
          badgeText: entry.sourceLabel,
          resolvedPlace: entry.place,
        })
      );
    },
    [localDevices, localEmsStations]
  );

  const buildCachedGoogleItems = useCallback((rawText: string): SuggestionItem[] => {
    const q = rawText.trim().toLowerCase();
    if (q.length < 2) return [];

    const exact = readCachedTextSearch(q);
    if (exact && exact.length > 0) {
      return exact.map((item) => ({
        ...item,
        badgeText: item.badgeText || 'Google (แคช)',
      }));
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    const now = Date.now();
    const matched: SuggestionItem[] = [];

    for (const [placeId, entry] of placeDetailsCache.entries()) {
      if (entry.expiresAt <= now) {
        placeDetailsCache.delete(placeId);
        continue;
      }
      const haystack = `${entry.place.displayName} ${entry.place.formattedAddress}`.toLowerCase();
      if (tokens.every((t) => haystack.includes(t))) {
        matched.push({
          id: entry.place.placeId,
          mainText: entry.place.displayName,
          secondaryText: entry.place.formattedAddress,
          badgeText: 'Google (แคช)',
          resolvedPlace: entry.place,
        });
        if (matched.length >= 6) break;
      }
    }

    return matched;
  }, []);

  const buildInstantSuggestions = useCallback(
    (rawText: string): SuggestionItem[] => {
      const cached = buildCachedGoogleItems(rawText);
      const local = buildLocalFallbackItems(rawText);
      const combined: SuggestionItem[] = [];
      const seenKeys = new Set<string>();

      for (const item of [...cached, ...local]) {
        const nameKey = item.mainText.trim().toLowerCase();
        if (seenKeys.has(item.id) || seenKeys.has(nameKey)) continue;
        seenKeys.add(item.id);
        seenKeys.add(nameKey);
        combined.push(item);
        if (combined.length >= 10) break;
      }
      return combined;
    },
    [buildCachedGoogleItems, buildLocalFallbackItems]
  );

  // Instant zero-quota suggestions while typing (no automatic Google Places API calls per keystroke)
  useEffect(() => {
    const trimmed = query.trim();
    if (!userInteractedRef.current) {
      return;
    }

    if (trimmed.length < 2) {
      setSuggestions([]);
      setShowingGoogleResults(false);
      setDropdownOpen(false);
      return;
    }

    const parsedCoords = parseGoogleMapsCoordinatesInput(trimmed);
    if (parsedCoords) {
      setSuggestions([
        {
          id: parsedCoords.placeId,
          mainText: parsedCoords.displayName,
          secondaryText: `${parsedCoords.lat.toFixed(5)}, ${parsedCoords.lng.toFixed(5)} · ${parsedCoords.formattedAddress}`,
          badgeText: 'พิกัดจากลิงก์',
          resolvedPlace: parsedCoords,
        },
      ]);
      setShowingGoogleResults(false);
      setDropdownOpen(true);
      return;
    }

    const instant = buildInstantSuggestions(trimmed);
    setSuggestions(instant);
    setShowingGoogleResults(false);
    setDropdownOpen(instant.length > 0);
  }, [query, buildInstantSuggestions]);

  const handlePlacesError = useCallback(
    (err: unknown, rawText: string) => {
      const msg = sanitizeGoogleMapsErrorMessage(err);
      console.warn('Google Places API notice:', msg);
      const fallbackItems = buildInstantSuggestions(rawText);
      if (fallbackItems.length > 0) {
        setSuggestions(fallbackItems);
        setShowingGoogleResults(false);
        setDropdownOpen(true);
      }

      if (isQuotaErrorText(msg) || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        setPlacesCooldown();
        setQuotaPaused(true);
        setErrorNotice(
          fallbackItems.length > 0
            ? 'โควตาค้นหา Google Maps เต็มชั่วคราว — แสดงสถานที่ใน จ.ชุมพร ให้เลือกแทน หรือวางลิงก์ Google Maps ได้ทันที'
            : 'โควตาค้นหา Google Maps เต็มชั่วคราว — กด "เปิด Google Maps" ค้นหาแล้วคัดลอกลิงก์/พิกัดมาวางในช่องนี้ได้เลย (ใช้ได้ทันทีโดยไม่เสียโควตา)'
        );
      } else if (
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('REQUEST_DENIED') ||
        msg.includes('ApiNotActivated') ||
        msg.includes('403')
      ) {
        setQuotaPaused(false);
        setErrorNotice(
          fallbackItems.length > 0
            ? 'Places API ยังไม่เปิดใช้งาน — แสดงสถานที่ใน จ.ชุมพร หรือวางพิกัด/ลิงก์ Google Maps ได้ทันที'
            : 'ไม่สามารถเรียก Google Maps Places API (New) ได้ในขณะนี้ — สามารถกดปุ่ม GPS ปัจจุบัน ปักหมุดบนแผนที่ หรือวางพิกัด Google Maps ได้ทันที'
        );
      } else if (fallbackItems.length === 0) {
        setQuotaPaused(false);
        setErrorNotice('ไม่พบสถานที่จากการค้นหาชั่วคราว — ลองเปิด Google Maps แล้ววางลิงก์/พิกัดแทน');
      }
    },
    [buildInstantSuggestions]
  );

  const handleDirectTextSearch = useCallback(
    async (forceBypassCooldown = false) => {
      const trimmed = query.trim();
      if (trimmed.length < 2) return;

      const parsedCoords = parseGoogleMapsCoordinatesInput(trimmed);
      if (parsedCoords) {
        userInteractedRef.current = false;
        setQuery(parsedCoords.displayName);
        setDropdownOpen(false);
        setErrorNotice(null);
        setQuotaPaused(false);
        onSelectPlace(parsedCoords);
        return;
      }

      const textCacheKey = trimmed.toLowerCase();
      const cachedTextResults = readCachedTextSearch(textCacheKey);
      if (cachedTextResults && cachedTextResults.length > 0) {
        setSuggestions(cachedTextResults);
        setShowingGoogleResults(true);
        setDropdownOpen(true);
        setErrorNotice(null);
        setQuotaPaused(false);
        return;
      }

      if (!placesLib) {
        const fallbackItems = buildInstantSuggestions(trimmed);
        setSuggestions(fallbackItems);
        setShowingGoogleResults(false);
        setDropdownOpen(fallbackItems.length > 0);
        if (fallbackItems.length === 0) {
          setErrorNotice('Google Maps กำลังเชื่อมต่อ — ลองเลือกอำเภอ/ตำบล หรือวางพิกัด (Lat, Lng) ได้ทันที');
        }
        return;
      }

      if (!forceBypassCooldown && getPlacesCooldownUntil() > Date.now()) {
        const fallbackItems = buildInstantSuggestions(trimmed);
        setSuggestions(fallbackItems);
        setShowingGoogleResults(false);
        setDropdownOpen(fallbackItems.length > 0);
        setQuotaPaused(true);
        setErrorNotice(
          fallbackItems.length > 0
            ? 'พักการเรียก Google Search ชั่วคราวเนื่องจากโควตาเต็ม — เลือกจากรายชื่อใน จ.ชุมพร ด้านบน หรือวางลิงก์ Google Maps ได้ทันที'
            : 'โควตาค้นหา Google Maps เต็มชั่วคราว — กด "เปิด Google Maps" ค้นหาแล้ววางลิงก์/พิกัดในช่องนี้ได้ทันที (ไม่เสียโควตา)'
        );
        return;
      }

      if (forceBypassCooldown) {
        clearPlacesCooldown();
      }

      userInteractedRef.current = false;
      setLoading(true);
      setErrorNotice(null);
      setQuotaPaused(false);

      try {
        const searchQuery =
          trimmed.includes('ชุมพร') || trimmed.toLowerCase().includes('chumphon')
            ? trimmed
            : `${trimmed} ชุมพร`;

        const { places } = await placesLib.Place.searchByText({
          textQuery: searchQuery,
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'types',
            'googleMapsURI',
          ],
          locationBias: CHUMPHON_SEARCH_BOUNDS,
          language: 'th',
          region: 'TH',
          maxResultCount: 8,
          internalUsageAttributionIds: ATTRIBUTION_IDS,
        });

        clearPlacesCooldown();

        const discoveredPlaces: GoogleMapsDiscoveredPlace[] = [];
        const resolved: SuggestionItem[] = [];
        for (const p of places) {
          const parsed = toDiscoveredPlace(p);
          if (!parsed) continue;
          discoveredPlaces.push(parsed);
          resolved.push({
            id: parsed.placeId,
            mainText: parsed.displayName,
            secondaryText: parsed.formattedAddress,
            badgeText: 'Google Maps',
            resolvedPlace: parsed,
          });
        }

        if (resolved.length === 0) {
          const fallbackItems = buildInstantSuggestions(trimmed);
          setSuggestions(fallbackItems);
          setShowingGoogleResults(false);
          setDropdownOpen(fallbackItems.length > 0);
          if (fallbackItems.length === 0) {
            setErrorNotice('ไม่พบสถานที่นี้ใน Google Maps ลองพิมพ์ชื่อสั้นลงหรือระบุอำเภอเพิ่มเติม');
          }
        } else {
          cacheDiscoveredPlaces(discoveredPlaces);
          writeCachedTextSearch(textCacheKey, resolved);
          setSuggestions(resolved);
          setShowingGoogleResults(true);
          setDropdownOpen(true);
        }
      } catch (err) {
        handlePlacesError(err, trimmed);
      } finally {
        setLoading(false);
      }
    },
    [placesLib, query, handlePlacesError, buildInstantSuggestions, onSelectPlace]
  );

  const handlePickSuggestion = (item: SuggestionItem) => {
    userInteractedRef.current = false;
    setQuery(item.resolvedPlace.displayName);
    setDropdownOpen(false);
    setErrorNotice(null);
    onSelectPlace(item.resolvedPlace);
  };

  const externalSearchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    query.trim() ? `${query.trim()} ชุมพร` : 'จังหวัดชุมพร'
  )}`;

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onFocus={() => {
              if (suggestions.length > 0) setDropdownOpen(true);
            }}
            onChange={(e) => {
              userInteractedRef.current = true;
              setQuery(e.target.value);
              setErrorNotice(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleDirectTextSearch();
              }
            }}
            placeholder={placeholder}
            aria-label="ค้นหาชื่อสถานที่อ้างอิงจาก Google Maps"
            className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm border border-sky-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                userInteractedRef.current = false;
                setQuery('');
                setSuggestions([]);
                setShowingGoogleResults(false);
                setDropdownOpen(false);
                setErrorNotice(null);
                setQuotaPaused(false);
              }}
              aria-label="ล้างคำค้นหาสถานที่"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleDirectTextSearch()}
          disabled={loading || query.trim().length < 2}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>ค้นหาสถานที่</span>
        </button>
      </div>

      {dropdownOpen && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 z-30 mt-1 bg-white border border-sky-200 rounded-xl shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
          {suggestions.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handlePickSuggestion(item)}
              className="w-full text-left px-3.5 py-2.5 hover:bg-sky-50 flex items-start gap-2.5 transition-colors"
            >
              <MapPin className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    {item.mainText}
                  </p>
                  {item.badgeText && (
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-sky-50 text-blue-800 border border-sky-200 rounded shrink-0">
                      {item.badgeText}
                    </span>
                  )}
                </div>
                {item.secondaryText && (
                  <p className="text-[11px] text-slate-500 truncate">{item.secondaryText}</p>
                )}
              </div>
            </button>
          ))}
          {placesLib && !showingGoogleResults && !quotaPaused && query.trim().length >= 2 && (
            <button
              type="button"
              onClick={() => void handleDirectTextSearch()}
              className="w-full px-3.5 py-2 bg-sky-50/70 hover:bg-sky-100 text-[11px] font-semibold text-blue-800 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Search className="w-3 h-3" aria-hidden="true" />
              <span>กด Enter หรือคลิกที่นี่เพื่อค้นหาเพิ่มเติมบน Google Maps</span>
            </button>
          )}
        </div>
      )}

      {errorNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
          <span className="flex-1 min-w-[200px]">{errorNotice}</span>
          <div className="flex items-center gap-2 shrink-0">
            {quotaPaused && placesLib && (
              <button
                type="button"
                onClick={() => void handleDirectTextSearch(true)}
                className="inline-flex items-center gap-1 px-2 py-0.5 font-semibold text-blue-800 bg-white border border-sky-300 hover:bg-sky-50 rounded"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>ลองใหม่</span>
              </button>
            )}
            <a
              href={externalSearchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-blue-800 hover:underline whitespace-nowrap"
            >
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
              <span>เปิด Google Maps</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

const CHUMPHON_AED_SCAN_QUERIES = [
  'AED จังหวัดชุมพร',
  'เครื่องกระตุกหัวใจ ชุมพร',
];

export interface GoogleChumphonAedScannerPortalProps {
  scanTriggerId: number;
  onProgress: (completedQueries: number, totalQueries: number, currentQuery: string) => void;
  onComplete: (places: GoogleMapsDiscoveredPlace[]) => void;
  onError: (message: string) => void;
}

export function GoogleChumphonAedScannerPortal({
  scanTriggerId,
  onProgress,
  onComplete,
  onError,
}: GoogleChumphonAedScannerPortalProps) {
  const placesLib = useMapsLibrary('places');
  const lastHandledTriggerRef = useRef<number>(0);
  const callbacksRef = useRef({ onProgress, onComplete, onError });

  useEffect(() => {
    callbacksRef.current = { onProgress, onComplete, onError };
  }, [onProgress, onComplete, onError]);

  useEffect(() => {
    if (!placesLib || scanTriggerId <= 0 || lastHandledTriggerRef.current === scanTriggerId) {
      return;
    }
    lastHandledTriggerRef.current = scanTriggerId;

    if (aedScanCache && aedScanCache.expiresAt > Date.now()) {
      callbacksRef.current.onComplete(aedScanCache.places);
      return;
    }

    let cancelled = false;

    const runScan = async () => {
      const discovered = new Map<string, GoogleMapsDiscoveredPlace>();
      const total = CHUMPHON_AED_SCAN_QUERIES.length;
      let successfulQueries = 0;
      let lastErrorMsg = '';
      let hitQuota = false;

      for (let i = 0; i < total; i++) {
        if (cancelled) return;
        const q = CHUMPHON_AED_SCAN_QUERIES[i];
        callbacksRef.current.onProgress(i, total, q);

        try {
          const { places } = await placesLib.Place.searchByText({
            textQuery: q,
            fields: [
              'id',
              'displayName',
              'formattedAddress',
              'location',
              'types',
              'googleMapsURI',
            ],
            locationRestriction: CHUMPHON_SEARCH_BOUNDS,
            language: 'th',
            region: 'TH',
            maxResultCount: 20,
            internalUsageAttributionIds: ATTRIBUTION_IDS,
          });

          if (cancelled) return;
          successfulQueries += 1;

          for (const p of places) {
            const parsed = toDiscoveredPlace(p);
            if (!parsed || !parsed.withinChumphon) continue;
            if (!discovered.has(parsed.placeId)) {
              discovered.set(parsed.placeId, parsed);
            }
          }

          callbacksRef.current.onProgress(i + 1, total, q);
        } catch (err) {
          if (cancelled) return;
          const msg = sanitizeGoogleMapsErrorMessage(err);
          lastErrorMsg = msg;
          console.warn(`Chumphon AED scan query "${q}" error:`, msg);
          if (isQuotaErrorText(msg) || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
            setPlacesCooldown();
            hitQuota = true;
            break;
          }
        }
      }

      if (cancelled) return;

      if (successfulQueries > 0) {
        const list = Array.from(discovered.values());
        aedScanCache = {
          places: list,
          expiresAt: Date.now() + AED_SCAN_TTL_MS,
        };
        writeSessionJson(AED_SCAN_STORAGE_KEY, aedScanCache);
        cacheDiscoveredPlaces(list);
        callbacksRef.current.onComplete(list);
      } else if (hitQuota) {
        callbacksRef.current.onError(
          'โควตาการใช้งาน Google Maps Places API เต็มชั่วคราว กรุณาลองใหม่อีกครั้งภายหลัง'
        );
      } else {
        callbacksRef.current.onError(
          lastErrorMsg.includes('PERMISSION_DENIED') || lastErrorMsg.includes('ApiNotActivated')
            ? 'ยังไม่สามารถเชื่อมต่อ Places API (New) ของ Google Maps ได้ กรุณาตรวจสอบสิทธิ์ API Key'
            : 'ไม่สามารถดึงข้อมูล AED จาก Google Maps ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง'
        );
      }
    };

    void runScan();

    return () => {
      cancelled = true;
    };
  }, [placesLib, scanTriggerId]);

  return null;
}
