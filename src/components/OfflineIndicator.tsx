import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  getOfflineSyncState,
  subscribeOfflineSyncState,
} from '../services/offlineStore';

interface OfflineIndicatorProps {
  onSyncNow?: () => void;
}

export function OfflineIndicator({ onSyncNow }: OfflineIndicatorProps) {
  const isOnline = useOnlineStatus();
  const [syncState, setSyncState] = useState(() => getOfflineSyncState());

  useEffect(() => {
    return subscribeOfflineSyncState(setSyncState);
  }, []);

  if (isOnline && syncState.pendingCount === 0 && !syncState.isSyncing) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 left-4 z-50 flex flex-wrap items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-lg border ${
        isOnline
          ? 'bg-blue-700 border-blue-600'
          : 'bg-amber-600 border-amber-500'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            โหมดออฟไลน์ — ค้นหา ดูแผนที่ และนำทาง GPS ได้ตามปกติ
            {syncState.pendingCount > 0 ? ` (รอบันทึกขึ้นระบบ ${syncState.pendingCount} รายการ)` : ''}
          </span>
        </>
      ) : (
        <>
          <RefreshCw
            className={`w-4 h-4 shrink-0 ${syncState.isSyncing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>
            {syncState.isSyncing
              ? 'กำลังส่งข้อมูลออฟไลน์ขึ้นเซิร์ฟเวอร์...'
              : `มีข้อมูลที่บันทึกขณะออฟไลน์รอส่ง ${syncState.pendingCount} รายการ`}
          </span>
          {!syncState.isSyncing && onSyncNow && (
            <button
              type="button"
              onClick={onSyncNow}
              className="ml-1 px-2.5 py-1 rounded-lg bg-white text-blue-800 hover:bg-sky-50 font-bold"
            >
              ซิงค์ทันที
            </button>
          )}
        </>
      )}
    </div>
  );
}
