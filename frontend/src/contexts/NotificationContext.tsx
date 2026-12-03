import React, { createContext, useCallback, useContext, useState, useEffect, useMemo } from 'react';
import { UserRole } from '../types';
import { useAuth } from './AuthContext';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: 'blocker' | 'standup' | 'quest' | 'leave' | 'nudge' | 'directive';
  timestamp: string;
  read: boolean;
  actionUrl?: string;
  companyId: string;
  targetRoles?: UserRole[];
  targetEmails?: string[];
  targetNames?: string[];
  readBy?: string[];
  dismissedBy?: string[];
}

export interface AddNotificationInput {
  title: string;
  message: string;
  type?: AppNotification['type'];
  actionUrl?: string;
  companyId?: string;
  targetRoles?: UserRole[];
  targetEmails?: string[];
  targetNames?: string[];
}

interface NotificationContextType {
  notifications: AppNotification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  clearNotification: (id: string) => void;
  addNotification: (item: AddNotificationInput) => void;
}

const STORAGE_KEY = 'questo_notifications_v3';
const LEGACY_STORAGE_KEY = 'questo_notifications_v2';

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();

  const [allNotifications, setAllNotifications] = useState<AppNotification[]>(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(allNotifications));
    } catch {
      // ignore
    }
  }, [allNotifications]);

  const userKey = (user?.email || user?.id || '').toLowerCase();

  const visibleNotifications = useMemo(() => {
    if (!user) return [];

    return allNotifications
      .filter((n) => {
        // Strict multi-tenant isolation
        if (n.companyId && user.companyId && n.companyId !== user.companyId) {
          return false;
        }
        // Per-user dismissal
        if (userKey && (n.dismissedBy || []).includes(userKey)) {
          return false;
        }

        const roleMatch = Boolean(n.targetRoles?.includes(user.role));
        const emailMatch = Boolean(
          n.targetEmails?.some((e) => e && e.toLowerCase() === user.email.toLowerCase())
        );
        const nameMatch = Boolean(
          n.targetNames?.some((nm) => nm && nm.toLowerCase() === user.name.toLowerCase())
        );

        // Require an explicit recipient match so notifications never leak across roles
        return roleMatch || emailMatch || nameMatch;
      })
      .map((n) => ({
        ...n,
        read: userKey ? (n.readBy || []).includes(userKey) || n.read : n.read,
      }));
  }, [allNotifications, user, userKey]);

  const unreadCount = useMemo(
    () => visibleNotifications.filter((n) => !n.read).length,
    [visibleNotifications]
  );

  const markAsRead = useCallback((id: string) => {
    if (!userKey) return;
    setAllNotifications((prev) =>
      prev.map((n) =>
        n.id === id
          ? { ...n, readBy: Array.from(new Set([...(n.readBy || []), userKey])) }
          : n
      )
    );
  }, [userKey]);

  const markAllAsRead = useCallback(() => {
    if (!userKey) return;
    const visibleIds = new Set(visibleNotifications.map((n) => n.id));
    setAllNotifications((prev) =>
      prev.map((n) =>
        visibleIds.has(n.id)
          ? { ...n, readBy: Array.from(new Set([...(n.readBy || []), userKey])) }
          : n
      )
    );
  }, [userKey, visibleNotifications]);

  const clearNotification = useCallback((id: string) => {
    if (!userKey) return;
    setAllNotifications((prev) =>
      prev.map((n) =>
        n.id === id
          ? { ...n, dismissedBy: Array.from(new Set([...(n.dismissedBy || []), userKey])) }
          : n
      )
    );
  }, [userKey]);

  const addNotification = useCallback(({
    title,
    message,
    type = 'standup',
    actionUrl,
    companyId,
    targetRoles,
    targetEmails,
    targetNames,
  }: AddNotificationInput) => {
    const resolvedCompany = companyId || user?.companyId || 'questo-technologies';
    const hasExplicitTarget =
      (targetRoles && targetRoles.length > 0) ||
      (targetEmails && targetEmails.length > 0) ||
      (targetNames && targetNames.length > 0);

    const newNotif: AppNotification = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      message,
      type,
      timestamp: 'Just now',
      read: false,
      actionUrl,
      companyId: resolvedCompany,
      targetRoles: hasExplicitTarget ? targetRoles : user ? [user.role] : undefined,
      targetEmails: targetEmails?.filter(Boolean),
      targetNames: targetNames?.filter(Boolean),
      readBy: [],
      dismissedBy: [],
    };
    setAllNotifications((prev) => [newNotif, ...prev].slice(0, 100));
  }, [user?.companyId, user?.role]);

  const contextValue = useMemo(
    () => ({
      notifications: visibleNotifications,
      unreadCount,
      markAsRead,
      markAllAsRead,
      clearNotification,
      addNotification,
    }),
    [visibleNotifications, unreadCount, markAsRead, markAllAsRead, clearNotification, addNotification]
  );

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};
