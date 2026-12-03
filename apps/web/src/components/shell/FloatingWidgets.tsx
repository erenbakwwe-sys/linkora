'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/context/I18nContext';
import { Compass, UserPlus, Bell, X } from 'lucide-react';

interface NotificationItem {
  id: string;
  leadId: string;
  type: string;
  tone: 'success' | 'danger' | 'warning' | 'info';
  title: string;
  body: string;
  createdAt: string;
  href?: string;
}

const SEEN_KEY = 'linkora_notifications_seen_at';
const POLL_MS = 20_000;
const TONE_DOT: Record<NotificationItem['tone'], string> = {
  success: 'bg-emerald-500',
  danger: 'bg-rose-500',
  warning: 'bg-amber-500',
  info: 'bg-sky-500',
};

function timeAgo(iso: string) {
  const sec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (sec < 60) return 'gerade eben';
  const min = Math.round(sec / 60);
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  if (h < 24) return `vor ${h} Std.`;
  return new Date(iso).toLocaleDateString('de-DE');
}

/** Polls the notification feed; the unread count is everything newer than the last time the bell was opened. */
function useNotifications() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const seenRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    const since = seenRef.current;
    if (!since) return;
    try {
      const res = await fetch(`/api/v1/dashboard/notifications?since=${encodeURIComponent(since)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setItems(Array.isArray(data?.items) ? data.items : []);
      setUnread(Number(data?.unread) || 0);
    } catch {
      /* offline – keep the last state */
    }
  }, []);

  useEffect(() => {
    // First visit: start counting from now, so old events do not show up as unread.
    let stored = localStorage.getItem(SEEN_KEY);
    if (!stored) {
      stored = new Date().toISOString();
      localStorage.setItem(SEEN_KEY, stored);
    }
    seenRef.current = stored;
    setSeenAt(stored);
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const markAllRead = useCallback(() => {
    const now = new Date().toISOString();
    localStorage.setItem(SEEN_KEY, now);
    seenRef.current = now;
    setUnread(0);
  }, []);

  return { items, unread, seenAt, markAllRead };
}

export const FloatingWidgets: React.FC = () => {
  const { t } = useI18n();
  const router = useRouter();
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const { items, unread, seenAt, markAllRead } = useNotifications();
  // The highlight for "new" items is frozen when the panel opens, the badge clears right away.
  const [openedSeenAt, setOpenedSeenAt] = useState<string | null>(null);

  const toggleNotifications = () => {
    if (!isNotificationsOpen) {
      setOpenedSeenAt(seenAt);
      markAllRead();
    }
    setIsNotificationsOpen(!isNotificationsOpen);
  };

  return (
    <div className="fixed bottom-6 right-6 flex items-center space-x-3 z-40 select-none">
      {/* 1. Guide / Rehber Button */}
      <button
        onClick={() => setIsHelpOpen(!isHelpOpen)}
        className="flex items-center space-x-2 bg-navy-800 hover:bg-navy-700 text-white px-4 py-2.5 rounded-full shadow-lg border border-navy-700 transition cursor-pointer group"
      >
        <div className="w-5 h-5 rounded-full bg-amber-400 flex items-center justify-center text-navy-950">
          <Compass className="w-3.5 h-3.5 fill-current" />
        </div>
        <span className="text-xs font-bold tracking-wide">{t('common.guide')}</span>
      </button>

      {/* 2. Green Add User FAB */}
      <button
        onClick={() => router.push('/users')}
        title={t('common.add_user')}
        className="w-12 h-12 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg transition transform hover:scale-105 cursor-pointer"
      >
        <UserPlus className="w-5 h-5" />
      </button>

      {/* 3. Notification Bell – real unread count, refreshed every 20 s */}
      <div className="relative">
        <button
          onClick={toggleNotifications}
          aria-label={unread > 0 ? `Benachrichtigungen, ${unread} ungelesen` : 'Benachrichtigungen'}
          className="w-12 h-12 rounded-full bg-navy-900 hover:bg-navy-800 text-slate-200 flex items-center justify-center shadow-lg border border-navy-700 transition cursor-pointer"
        >
          <Bell className="w-5 h-5" />
          {unread > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[22px] text-center bg-rose-600 text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-full border-2 border-white shadow">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>

        {isNotificationsOpen && (
          <div className="absolute right-0 bottom-14 w-[22rem] max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-slate-100 z-50 animate-in fade-in slide-in-from-bottom-2 text-slate-800">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <span className="font-bold text-sm">Benachrichtigungen</span>
              <button onClick={() => setIsNotificationsOpen(false)} className="text-slate-400 hover:text-slate-600" aria-label="Schließen">
                <X className="w-4 h-4" />
              </button>
            </div>
            {items.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">Noch keine Benachrichtigungen</div>
            ) : (
              <ul className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                {items.map((n) => {
                  const isNew = !!openedSeenAt && n.createdAt > openedSeenAt;
                  return (
                    <li key={n.id}>
                      <Link
                        href={n.href || `/leads?lead=${n.leadId}`}
                        onClick={() => {
                          setIsNotificationsOpen(false);
                          if (!n.href) window.dispatchEvent(new CustomEvent('linkora:open-lead', { detail: n.leadId }));
                        }}
                        className={`flex gap-3 px-4 py-3 hover:bg-slate-50 ${isNew ? 'bg-sky-50/60' : ''}`}
                      >
                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE_DOT[n.tone] || TONE_DOT.info}`} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold leading-snug">{n.title}</span>
                          <span className="block text-xs text-slate-600 truncate">{n.body}</span>
                          <span className="block text-[11px] text-slate-400 mt-0.5">{timeAgo(n.createdAt)}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Help Modal */}
      {isHelpOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4 modal-overlay">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 text-slate-900 border border-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center space-x-2">
                <Compass className="w-5 h-5 text-amber-500" />
                <h3 className="font-bold text-base">Rehber / Onboarding Guide</h3>
              </div>
              <button onClick={() => setIsHelpOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="py-4 space-y-3 text-xs text-slate-600">
              <p>
                Willkommen beim Linkora Call-Center & Lead-Portal. Hier finden Sie Schnelleinstiege für:
              </p>
              <ul className="list-disc pl-5 space-y-1">
                <li>Anruf-Bildschirm & Softphone starten</li>
                <li>Leads importieren & validieren</li>
                <li>Kampagnen-Tempo & AMD konfigurieren</li>
                <li>Guthaben aufladen & Rechnungen einsehen</li>
              </ul>
            </div>
            <button
              onClick={() => setIsHelpOpen(false)}
              className="w-full bg-navy-900 hover:bg-navy-800 text-white font-medium text-xs py-2.5 rounded-xl transition cursor-pointer"
            >
              Verstanden
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
