import React, { createContext, useContext, useState, useEffect } from 'react';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: 'blocker' | 'standup' | 'quest' | 'leave' | 'nudge' | 'directive';
  timestamp: string;
  read: boolean;
  actionUrl?: string;
}

interface NotificationContextType {
  notifications: AppNotification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  clearNotification: (id: string) => void;
  addNotification: (item: {
    title: string;
    message: string;
    type?: AppNotification['type'];
    actionUrl?: string;
  }) => void;
}

const STORAGE_KEY = 'questo_notifications_v2';

const INITIAL_NOTIFICATIONS: AppNotification[] = [
  {
    id: 'notif-1',
    title: '🚨 P0 Blocker Escalated',
    message: 'Rohan Sharma escalated an API gateway quota bottleneck requiring CTO unblocking.',
    type: 'blocker',
    timestamp: '12m ago',
    read: false,
    actionUrl: '/app/standups',
  },
  {
    id: 'notif-2',
    title: '⚡ Quest Bounty Completed',
    message: 'Ananya Verma merged CWE-1236 sanitization layer (+100 XP awarded).',
    type: 'quest',
    timestamp: '45m ago',
    read: false,
    actionUrl: '/app/tasks',
  },
  {
    id: 'notif-3',
    title: '🌴 Leave Request Submitted',
    message: 'Rohan Sharma requested 4 days Exam / Study leave (streak protection pending).',
    type: 'leave',
    timestamp: '2h ago',
    read: false,
    actionUrl: '/app/leaves',
  },
  {
    id: 'notif-4',
    title: '🎯 Strategic Milestone Progress',
    message: 'Multi-Agent Evaluation Framework initiative reached 68% deliverables completion.',
    type: 'directive',
    timestamp: '3h ago',
    read: true,
    actionUrl: '/app/roadmaps',
  },
];

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return INITIAL_NOTIFICATIONS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notifications));
    } catch {
      // ignore
    }
  }, [notifications]);

  const unreadCount = notifications.filter(n => !n.read).length;

  const markAsRead = (id: string) => {
    setNotifications(prev =>
      prev.map(n => (n.id === id ? { ...n, read: true } : n))
    );
  };

  const markAllAsRead = () => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  };

  const clearNotification = (id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  };

  const addNotification = ({
    title,
    message,
    type = 'standup',
    actionUrl,
  }: {
    title: string;
    message: string;
    type?: AppNotification['type'];
    actionUrl?: string;
  }) => {
    const newNotif: AppNotification = {
      id: `notif-${Date.now()}`,
      title,
      message,
      type,
      timestamp: 'Just now',
      read: false,
      actionUrl,
    };
    setNotifications(prev => [newNotif, ...prev]);
  };

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        markAsRead,
        markAllAsRead,
        clearNotification,
        addNotification,
      }}
    >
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
