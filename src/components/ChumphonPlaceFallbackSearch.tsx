import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, MapPin, RefreshCw, Search, X } from 'lucide-react';
import type { EmsStation } from '../types/aed';
import type { GoogleMapsDiscoveredPlace } from '../utils/chumphonPlaceMatcher';
import {
  parseGoogleMapsCoordinatesInput,
  searchChumphonProvincialPlaces,
  type SearchableAedDevice,
} from '../utils/chumphonPlaceSearch';

interface ChumphonPlaceFallbackSearchProps {
  devices?: SearchableAedDevice[];
  emsStations?: EmsStation[];
  isOnline: boolean;
  hasGoogleKey: boolean;
  quotaExceeded: boolean;
  mapsErrorMessage: string | null;
  onRetryGoogleMaps?: () => void;
  onSelectPlace: (place: GoogleMapsDiscoveredPlace) => void;
  placeholder?: string;
}

export function ChumphonPlaceFallbackSearch({
  devices = [],
  emsStations = [],
  isOnline,
  hasGoogleKey,
  quotaExceeded,
  mapsErrorMessage,
  onRetryGoogleMaps,
  onSelectPlace,
  placeholder = 'พิมพ์ชื่อสถานที่ในชุมพร ตำบล/อำเภอ หรือวางลิงก์ / พิกัด Google Maps (เช่น 10.4932, 99.1806)...',
}: ChumphonPlaceFallbackSearchProps) {
  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const matches = useMemo(
    () => searchChumphonProvincialPlaces(query, devices, emsStations, 12),
    [query, devices, emsStations]
  );

  const handleApplyDirect = () => {
    const parsed = parseGoogleMapsCoordinatesInput(query);
    if (parsed) {
      setNotice(null);
      setDropdownOpen(false);
      setQuery(parsed.displayName);
      onSelectPlace(parsed);
      return;
    }
    if (matches.length > 0) {
      setNotice(null);
      setDropdownOpen(true);
    } else {
      setNotice(
        'ไม่พบชื่อสถานที่ในฐานข้อมูลจังหวัดชุมพร — ลองพิมพ์ชื่ออำเภอ/ตำบล หรือกด "ค้นหาใน Google Maps" แล้วคัดลอกลิงก์/พิกัดมาวางได้เลย'
      );
    }
  };

  const externalSearchQuery = query.trim()
    ? query.trim().includes('ชุมพร')
      ? query.trim()
      : `${query.trim()} ชุมพร`
    : 'จังหวัดชุมพร';
  const externalGoogleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    externalSearchQuery
  )}`;

  const showRetryButton =
    Boolean(onRetryGoogleMaps) && isOnline && hasGoogleKey && (quotaExceeded || Boolean(mapsErrorMessage));

  return (
    <div ref={containerRef} className="p-2.5 bg-white border border-sky-200 rounded-lg space-y-2 relative">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-[11px] font-semibold text-blue-900">
          ค้นหาสถานที่ใน จ.ชุมพร หรือวางลิงก์ / พิกัดจาก Google Maps (ใช้งานได้ต่อเนื่องทันที)
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          {showRetryButton && (
            <button
              type="button"
              onClick={onRetryGoogleMaps}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-blue-800 bg-sky-50 hover:bg-sky-100 border border-sky-300 rounded-md transition-colors"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>เชื่อมต่อ Google Maps Search อีกครั้ง</span>
            </button>
          )}
          <a
            href={externalGoogleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
          >
            <ExternalLink className="w-3 h-3 text-blue-600" aria-hidden="true" />
            <span>เปิด Google Maps ค้นหาสถานที่</span>
          </a>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              setNotice(null);
              setDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyDirect();
              }
            }}
            placeholder={placeholder}
            aria-label="ค้นหาชื่อสถานที่ในจังหวัดชุมพรหรือวางพิกัด Google Maps"
            className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm border border-sky-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setNotice(null);
                setDropdownOpen(false);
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
          onClick={handleApplyDirect}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Search className="w-3.5 h-3.5" aria-hidden="true" />
          <span>ค้นหาสถานที่</span>
        </button>
      </div>

      {dropdownOpen && matches.length > 0 && (
        <div className="absolute left-2.5 right-2.5 z-30 mt-0.5 bg-white border border-sky-200 rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
          {matches.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setQuery(item.displayName);
                setDropdownOpen(false);
                setNotice(null);
                onSelectPlace(item.place);
              }}
              className="w-full text-left px-3.5 py-2.5 hover:bg-sky-50 flex items-start gap-2.5 transition-colors"
            >
              <MapPin className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    {item.displayName}
                  </p>
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-sky-50 text-blue-800 border border-sky-200 rounded shrink-0">
                    {item.sourceLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate">{item.secondaryText}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {notice && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1">
          {notice}
        </p>
      )}
    </div>
  );
}
