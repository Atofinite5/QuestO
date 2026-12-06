import React, { useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { ApiService } from '../services/api';

const IDLE_CUTOFF_MS = 15 * 60_000; // 15 minutes with zero clicks/keys/pointer/scroll -> Offline
const HEARTBEAT_INTERVAL_MS = 60_000; // Flush verified active seconds every 60s
const ACTIVE_WINDOW_MS = 30_000; // Input keeps the current 1s tick active for up to 30s

function collectClientHints(): { platform?: string; mobile?: boolean; model?: string; browser?: string } {
  if (typeof navigator === 'undefined') return {};
  const uaData = (navigator as any).userAgentData;
  if (uaData && typeof uaData === 'object') {
    const brands: Array<{ brand?: string }> = Array.isArray(uaData.brands) ? uaData.brands : [];
    const primaryBrand = brands.find((b) => b.brand && !/Not.*Brand|Chromium/i.test(b.brand))?.brand;
    return {
      platform: typeof uaData.platform === 'string' ? uaData.platform : undefined,
      mobile: typeof uaData.mobile === 'boolean' ? uaData.mobile : undefined,
      browser: primaryBrand,
    };
  }
  return {};
}

/**
 * Global browser security, capture telemetry, and genuine input-driven activity tracker.
 * - Logs detectable screenshot shortcuts, print/PDF capture events, and OS snipping heuristics.
 * - Counts active hours ONLY while genuine click/key/pointer/scroll input is occurring on a visible tab.
 * - Marks the device Offline after 15 minutes of zero input and automatically resumes Online on next input.
 */
export const SecurityWatcher: React.FC = () => {
  const { user, baseUser } = useAuth();
  const { addNotification } = useNotifications();
  const lastEventAtRef = useRef<Record<string, number>>({});
  const lastMetaShiftAtRef = useRef<number>(0);

  // Screenshot & print capture telemetry
  useEffect(() => {
    const emitCaptureEvent = (
      action: string,
      method: string,
      severity: 'WARN' | 'CRITICAL',
      extraMeta?: Record<string, unknown>
    ) => {
      const now = Date.now();
      const key = `${action}:${method}`;
      if (now - (lastEventAtRef.current[key] || 0) < 1800) {
        return;
      }
      lastEventAtRef.current[key] = now;

      const actorEmail = user?.email || 'anonymous@visitor';
      const actorName = user?.name || 'Unauthenticated Visitor';
      const actorRole = user?.role || 'ANON';

      void ApiService.recordSecurityEvent({
        category: 'SECURITY',
        action,
        severity,
        actorEmail,
        actorName,
        actorRole,
        companyId: user?.companyId || '',
        route: window.location.pathname,
        method,
        metadata: {
          title: document.title,
          ...extraMeta,
        },
      });

      addNotification({
        title: `🛡️ Screen Capture Detected (${actorName})`,
        message: `${action} (${method}) on ${window.location.pathname} — logged to Security Audit Stream.`,
        type: 'blocker',
        actionUrl: '/app/platform',
        targetRoles: ['SUPER_ADMIN'],
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const k = (e.key || '').toLowerCase();

      if ((e.metaKey || e.ctrlKey) && e.shiftKey) {
        lastMetaShiftAtRef.current = Date.now();
      }

      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        emitCaptureEvent('SCREENSHOT_ATTEMPT', 'printscreen-keydown', 'CRITICAL');
        return;
      }

      if (e.metaKey && e.shiftKey && ['3', '4', '5', '6'].includes(k)) {
        emitCaptureEvent('SCREENSHOT_ATTEMPT', `macos-cmd-shift-${k}`, 'CRITICAL');
        return;
      }

      if (e.metaKey && e.shiftKey && k === 's') {
        emitCaptureEvent('SCREENSHOT_ATTEMPT', 'os-snipping-shortcut', 'CRITICAL');
        return;
      }

      if ((e.metaKey || e.ctrlKey) && k === 'p') {
        emitCaptureEvent('PRINT_CAPTURE_ATTEMPT', 'print-shortcut', 'WARN');
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        emitCaptureEvent('SCREENSHOT_ATTEMPT', 'printscreen-keyup', 'CRITICAL');
      }
    };

    const handleBeforePrint = () => {
      emitCaptureEvent('PRINT_CAPTURE_ATTEMPT', 'window-beforeprint', 'WARN');
    };

    const handleWindowBlur = () => {
      if (Date.now() - lastMetaShiftAtRef.current <= 2000) {
        lastMetaShiftAtRef.current = 0;
        emitCaptureEvent('SCREEN_CAPTURE_SUSPECTED', 'meta-shift-focus-loss', 'WARN');
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [user?.email, user?.name, user?.role, user?.companyId, addNotification]);

  // Real input-driven session activity & 15-minute idle cutoff
  useEffect(() => {
    if (!baseUser?.email || !ApiService.getAuthToken()) return;
    if (typeof window === 'undefined') return;

    const LAST_INPUT_STORAGE_KEY = 'questo_last_input_at';
    const trackingOrgId =
      baseUser.role === 'SUPER_ADMIN'
        ? baseUser.companyId || 'questo-global-platform'
        : user?.companyId || baseUser.companyId || '';

    let lastInputMs = Date.now();
    try {
      localStorage.setItem(LAST_INPUT_STORAGE_KEY, String(lastInputMs));
    } catch {}
    let lastStorageSyncMs = lastInputMs;
    let pendingActiveSeconds = 0;
    let pendingInputEvents = 0;
    let isOffline = false;
    let idleCutoffMs = IDLE_CUTOFF_MS;
    let lastScrollThrottleMs = 0;
    const hints = collectClientHints();

    const getEffectiveLastInputMs = () => {
      try {
        const stored = Number(localStorage.getItem(LAST_INPUT_STORAGE_KEY) || 0);
        if (Number.isFinite(stored) && stored > lastInputMs) {
          lastInputMs = stored;
        }
      } catch {}
      return lastInputMs;
    };

    const flushActivity = async (status: 'active' | 'offline') => {
      const delta = pendingActiveSeconds;
      const count = pendingInputEvents;
      pendingActiveSeconds = 0;
      pendingInputEvents = 0;

      // Preserve any verified active seconds accumulated just before going idle/offline
      if (status === 'offline' && delta > 0 && count > 0) {
        await ApiService.sendActivityHeartbeat({
          activeSecondsDelta: delta,
          inputEventsCount: count,
          status: 'active',
          lastInputAt: new Date(lastInputMs).toISOString(),
          orgIdOverride: trackingOrgId,
          clientHints: hints,
        });
      }

      const res = await ApiService.sendActivityHeartbeat({
        activeSecondsDelta: status === 'active' ? delta : 0,
        inputEventsCount: status === 'active' ? count : 0,
        status,
        lastInputAt: new Date(lastInputMs).toISOString(),
        orgIdOverride: trackingOrgId,
        clientHints: hints,
      });
      if (res.idleCutoffMinutes && res.idleCutoffMinutes >= 15) {
        idleCutoffMs = res.idleCutoffMinutes * 60_000;
      }
    };

    const markInput = (isThrottled = false) => {
      const now = Date.now();
      if (isThrottled && now - lastScrollThrottleMs < 1500) return;
      if (isThrottled) lastScrollThrottleMs = now;

      lastInputMs = now;
      pendingInputEvents += 1;
      if (now - lastStorageSyncMs >= 2000) {
        lastStorageSyncMs = now;
        try {
          localStorage.setItem(LAST_INPUT_STORAGE_KEY, String(now));
        } catch {}
      }

      if (isOffline) {
        isOffline = false;
        void flushActivity('active');
      }
    };

    const onClickOrKey = () => markInput(false);
    const onPointerOrScroll = () => markInput(true);

    const onStorage = (e: StorageEvent) => {
      if (e.key === LAST_INPUT_STORAGE_KEY && e.newValue) {
        const val = Number(e.newValue);
        if (Number.isFinite(val) && val > lastInputMs) {
          lastInputMs = val;
          if (isOffline && Date.now() - val < idleCutoffMs) {
            isOffline = false;
          }
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - getEffectiveLastInputMs() <= idleCutoffMs) {
          markInput(false);
        }
      }
    };

    const onPageHide = () => {
      ApiService.sendActivityOfflineBeacon(trackingOrgId);
    };

    window.addEventListener('click', onClickOrKey, true);
    window.addEventListener('keydown', onClickOrKey, true);
    window.addEventListener('pointerdown', onClickOrKey, true);
    window.addEventListener('mousedown', onClickOrKey, true);
    window.addEventListener('wheel', onPointerOrScroll, { passive: true, capture: true });
    window.addEventListener('scroll', onPointerOrScroll, { passive: true, capture: true });
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);

    // Register initial sign-in / active presence
    pendingInputEvents = 1;
    void flushActivity('active');

    const secondTicker = window.setInterval(() => {
      const now = Date.now();
      const effectiveLast = getEffectiveLastInputMs();
      const idleElapsed = now - effectiveLast;
      if (idleElapsed >= idleCutoffMs) {
        if (!isOffline) {
          isOffline = true;
          void flushActivity('offline');
        }
        return;
      }
      if (document.visibilityState === 'visible' && now - lastInputMs <= ACTIVE_WINDOW_MS) {
        pendingActiveSeconds += 1;
      }
    }, 1000);

    const heartbeatTimer = window.setInterval(() => {
      if (isOffline) return;
      if (pendingActiveSeconds > 0 || pendingInputEvents > 0) {
        void flushActivity('active');
      }
    }, HEARTBEAT_INTERVAL_MS);

    return () => {
      window.removeEventListener('click', onClickOrKey, true);
      window.removeEventListener('keydown', onClickOrKey, true);
      window.removeEventListener('pointerdown', onClickOrKey, true);
      window.removeEventListener('mousedown', onClickOrKey, true);
      window.removeEventListener('wheel', onPointerOrScroll, true);
      window.removeEventListener('scroll', onPointerOrScroll, true);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      window.clearInterval(secondTicker);
      window.clearInterval(heartbeatTimer);
    };
  }, [baseUser?.email, baseUser?.role, baseUser?.companyId, user?.companyId]);

  return null;
};
