import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

// Module-level store so `beforeinstallprompt` is never missed regardless of mount timing
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedInstalled = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

if (typeof window !== 'undefined') {
  const mediaQuery = window.matchMedia('(display-mode: standalone)');
  sharedInstalled =
    mediaQuery.matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    sharedInstalled = true;
    sharedDeferredPrompt = null;
    notifyListeners();
  });

  mediaQuery.addEventListener?.('change', (e: MediaQueryListEvent) => {
    if (e.matches) {
      sharedInstalled = true;
      notifyListeners();
    }
  });
}

export function buildExternalBrowserInstallHref(
  targetUrl: string,
  options: { isAndroid: boolean; isInAppBrowser: boolean }
): string {
  let cleanHttpsUrl = targetUrl;
  try {
    const parsed = new URL(targetUrl);
    parsed.searchParams.set('install', '1');
    parsed.searchParams.set('openExternalBrowser', '1');
    cleanHttpsUrl = parsed.toString();
  } catch {
    cleanHttpsUrl = `${targetUrl.replace(/\/+$/, '')}?install=1&openExternalBrowser=1`;
  }

  // On Android in-app browsers (LINE / Facebook / Messenger), `intent://` opens Chrome directly in 1 tap
  if (options.isAndroid && options.isInAppBrowser) {
    try {
      const parsed = new URL(cleanHttpsUrl);
      const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}`;
      return `intent://${hostAndPath}#Intent;scheme=${parsed.protocol.replace(':', '')};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(cleanHttpsUrl)};end`;
    } catch {
      return cleanHttpsUrl;
    }
  }

  return cleanHttpsUrl;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(sharedDeferredPrompt);
  const [isInstalled, setIsInstalled] = useState(sharedInstalled);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);
  const [isNonSafariIOS, setIsNonSafariIOS] = useState(false);

  useEffect(() => {
    const sync = () => {
      setDeferredPrompt(sharedDeferredPrompt);
      setIsInstalled(sharedInstalled);
    };
    listeners.add(sync);
    sync();

    const ua = window.navigator.userAgent || '';
    const lowerUa = ua.toLowerCase();

    const iosMatch =
      /iphone|ipad|ipod/.test(lowerUa) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    const androidMatch = /android/.test(lowerUa);
    const mobileMatch = iosMatch || androidMatch || /mobile/.test(lowerUa);
    const inAppMatch = /line\/|fban|fbav|instagram|micromessenger|messenger/.test(lowerUa);
    const nonSafariIosMatch =
      iosMatch && /crios|fxios|edgios|opios|line\/|fban|fbav/.test(lowerUa);

    setIsIOS(iosMatch);
    setIsAndroid(androidMatch);
    setIsMobile(mobileMatch);
    setIsInAppBrowser(inAppMatch);
    setIsNonSafariIOS(nonSafariIosMatch);

    return () => {
      listeners.delete(sync);
    };
  }, []);

  const install = useCallback(async () => {
    const promptEvent = sharedDeferredPrompt ?? deferredPrompt;
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        sharedInstalled = true;
        sharedDeferredPrompt = null;
        notifyListeners();
        return true;
      }
    } catch {
      // Prompt might have already been consumed or cancelled
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    isAndroid,
    isMobile,
    isInAppBrowser,
    isNonSafariIOS,
    install,
  };
}
