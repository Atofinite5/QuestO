import React, { useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { ApiService } from '../services/api';

/**
 * Global browser security & capture telemetry watcher.
 * Logs detectable screenshot shortcuts, print/PDF capture events, and
 * modifier+blur OS snipping heuristics across the entire application.
 */
export const SecurityWatcher: React.FC = () => {
  const { user } = useAuth();
  const { addNotification } = useNotifications();
  const lastEventAtRef = useRef<Record<string, number>>({});
  const lastMetaShiftAtRef = useRef<number>(0);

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

      // Track Cmd+Shift / Win+Shift hold so OS-level snipping overlays that steal focus on blur can be flagged
      if ((e.metaKey || e.ctrlKey) && e.shiftKey) {
        lastMetaShiftAtRef.current = Date.now();
      }

      // 1. PrintScreen key
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        emitCaptureEvent('SCREENSHOT_ATTEMPT', 'printscreen-keydown', 'CRITICAL');
        return;
      }

      // 2. macOS screenshot & screen-recording shortcuts (Cmd+Shift+3 / 4 / 5 / 6)
      if (e.metaKey && e.shiftKey && ['3', '4', '5', '6'].includes(k)) {
        emitCaptureEvent('SCREENSHOT_ATTEMPT', `macos-cmd-shift-${k}`, 'CRITICAL');
        return;
      }

      // 3. Windows Snipping Tool (Win+Shift+S) or Ctrl+Shift+S capture
      if (e.metaKey && e.shiftKey && k === 's') {
        emitCaptureEvent('SCREENSHOT_ATTEMPT', 'os-snipping-shortcut', 'CRITICAL');
        return;
      }

      // 4. Print / Export-to-PDF shortcut (Cmd/Ctrl + P)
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
      // Heuristic: if Meta+Shift was pressed right before OS stole window focus, an OS screenshot tool likely opened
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

  return null;
};
