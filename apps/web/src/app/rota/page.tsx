'use client';

import React, { useState, useEffect } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import Link from 'next/link';
import {
  CalendarDays,
  Clock,
  AlertTriangle,
  User,
  Plus,
  CheckCircle2,
  Calendar,
  ArrowLeft,
  Users,
  Filter,
  Sparkles,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

interface Shift {
  id: string;
  teamName: string;
  userId: string;
  userName: string;
  date: string;
  startTime: string;
  endTime: string;
  status: string;
  hasConflict?: boolean;
  conflictReason?: string;
}

interface StaffMember {
  id: string;
  name: string;
  team: string;
  isActive: boolean;
}

const today = () => new Date().toISOString().slice(0, 10);

export default function RotaPage() {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [date, setDate] = useState(today());
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:30');
  const [userId, setUserId] = useState('');
  const [teamFilter, setTeamFilter] = useState('ALL');
  const [conflictAlert, setConflictAlert] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const fetchShifts = () => {
    fetch('/api/operations/shifts')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setShifts(Array.isArray(data) ? data : []))
      .catch((err) => {
        console.error('Failed to load shifts:', err);
        setShifts([]);
      });
  };

  useEffect(() => {
    fetchShifts();
    fetch('/api/users')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        const list: StaffMember[] = (Array.isArray(data) ? data : [])
          .filter((u: any) => u.isActive !== false)
          .map((u: any) => ({ id: u.id, name: u.name || u.username, team: u.team && u.team !== '—' ? u.team : '', isActive: true }));
        setStaff(list);
        if (list[0]) setUserId(list[0].id);
      })
      .catch(() => setStaff([]));
  }, []);

  const teamTabs = [
    { id: 'ALL', label: 'Alle Teams' },
    ...Array.from(new Set(shifts.map((s) => s.teamName).filter((t) => t && t !== '—'))).map((t) => ({ id: t, label: t })),
  ];

  const handleCreateShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const member = staff.find((m) => m.id === userId);
    if (!member) {
      setFormError('Bitte einen Mitarbeiter auswählen.');
      return;
    }
    try {
      const res = await fetch('/api/operations/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: member.id,
          userName: member.name,
          teamName: member.team || undefined,
          date,
          startTime,
          endTime,
        }),
      });
      const created = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = created?.message;
        setFormError((Array.isArray(msg) ? msg[0] : msg) || 'Schicht konnte nicht gespeichert werden.');
        return;
      }
      if (created?.hasConflict) {
        setConflictAlert(created.conflictReason);
      }
      setShowAddModal(false);
      fetchShifts();
    } catch (err: any) {
      console.error('Failed to create shift:', err);
      setFormError('Schicht konnte nicht gespeichert werden (Netzwerkfehler).');
    }
  };

  const filteredShifts = shifts.filter((s) => {
    if (teamFilter === 'ALL') return true;
    return s.teamName === teamFilter;
  });

  return (
    <AppShell>
      <div className="space-y-6 max-w-7xl mx-auto">
        {/* Header with Breadcrumb & Back to Dashboard */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200/80 pb-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="p-2.5 rounded-xl bg-white border border-slate-200/90 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition shadow-xs flex items-center gap-2 group"
              title="Zurück zum Dashboard"
            >
              <ArrowLeft className="w-4 h-4 text-amber-500 transition-transform group-hover:-translate-x-1" />
              <span className="text-xs font-semibold hidden sm:inline">Dashboard</span>
            </Link>

            <div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900 flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-white flex items-center justify-center shadow-md shadow-amber-500/20">
                  <CalendarDays className="w-5 h-5" />
                </div>
                <span>Rota-Tafel (Schichtplaner)</span>
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Wochenplan & Schichtbelegung mit KI-gestützter automatischer Urlaubskonflikt-Prüfung.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200/80 text-xs font-semibold text-slate-600">
              <Clock className="w-3.5 h-3.5 text-amber-500" />
              <span>{shifts.length} Schichten geplant</span>
            </div>

            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-md shadow-amber-500/25 hover:shadow-lg transition-all duration-200 active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Neue Schicht eintragen</span>
            </button>
          </div>
        </div>

        {/* Conflict Alert Banner */}
        {conflictAlert && (
          <div className="p-4 bg-rose-50/90 border border-rose-200 text-rose-900 text-xs rounded-2xl flex items-start justify-between gap-3 shadow-sm animate-fade-in-up">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-sm">Schichtkonflikt entdeckt!</div>
                <p className="mt-0.5 text-rose-700">{conflictAlert}</p>
              </div>
            </div>
            <button
              onClick={() => setConflictAlert(null)}
              className="text-rose-500 hover:text-rose-800 text-xs font-bold px-2 py-1"
            >
              Schließen
            </button>
          </div>
        )}

        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white/90 backdrop-blur-md p-3 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider mr-1 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" /> Team:
            </span>
            {teamTabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setTeamFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  teamFilter === tab.id
                    ? 'bg-amber-500 text-white shadow-xs shadow-amber-500/30'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Genehmigt ({shifts.filter(s => !s.hasConflict).length})
            </span>
            <span className="flex items-center gap-1 ml-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span> Konflikt ({shifts.filter(s => s.hasConflict).length})
            </span>
          </div>
        </div>

        {/* Shifts Grid */}
        {filteredShifts.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-sm text-slate-500">
            Noch keine Schichten eingetragen.
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 stagger-items">
          {filteredShifts.map((s) => (
            <div
              key={s.id}
              className={`card-elegant p-5 rounded-2xl border transition-all duration-300 relative overflow-hidden ${
                s.hasConflict
                  ? 'bg-gradient-to-br from-rose-50/80 via-white to-rose-50/30 border-rose-300 ring-2 ring-rose-200/50 shadow-rose-100'
                  : 'bg-white border-slate-200/90 hover:border-amber-300'
              }`}
            >
              {s.hasConflict && (
                <div className="absolute top-0 right-0 w-16 h-16 pointer-events-none">
                  <div className="absolute transform rotate-45 bg-rose-500 text-white font-bold text-[9px] py-0.5 right-[-35px] top-[18px] w-[120px] text-center shadow-xs">
                    KONFLIKT
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs ${
                    s.hasConflict
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-gradient-to-br from-amber-400 to-amber-600 text-white shadow-xs'
                  }`}>
                    {s.userName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <span className="font-bold text-slate-900 text-sm block">
                      {s.userName}
                    </span>
                    <span className="text-[11px] text-slate-400 font-medium">
                      {s.teamName}
                    </span>
                  </div>
                </div>

                {!s.hasConflict && (
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Bestätigt
                  </span>
                )}
              </div>

              <div className="space-y-2 text-xs border-t border-slate-100 pt-3 mt-3">
                <div className="flex items-center justify-between text-slate-700">
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <Calendar className="w-3.5 h-3.5 text-amber-500" /> Datum:
                  </span>
                  <strong className="font-mono text-slate-800">{s.date}</strong>
                </div>

                <div className="flex items-center justify-between text-slate-700">
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <Clock className="w-3.5 h-3.5 text-amber-500" /> Schicht:
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono font-bold text-slate-800 text-[11px]">
                    {s.startTime} - {s.endTime} Uhr
                  </span>
                </div>
              </div>

              {s.hasConflict && (
                <div className="mt-3 text-[11px] font-semibold text-rose-900 bg-rose-100/80 border border-rose-200/80 p-2.5 rounded-xl flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{s.conflictReason}</span>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Create Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 modal-overlay">
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 max-w-md w-full space-y-5">
              <div className="flex items-center justify-between border-b pb-3">
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <CalendarDays className="w-5 h-5 text-amber-500" />
                  Neue Schicht einteilen
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="text-slate-400 hover:text-slate-600 text-sm font-bold"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleCreateShift} className="space-y-4 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Mitarbeiter / Agent</label>
                  <select
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  >
                    {staff.length === 0 && <option value="">Keine aktiven Mitarbeiter</option>}
                    {staff.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}{m.team ? ` (${m.team})` : ''}
                      </option>
                    ))}
                  </select>
                  {formError && <p className="text-rose-600 font-semibold mt-1.5">{formError}</p>}
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Datum</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Startzeit</label>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Endzeit</label>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 font-mono"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-xl font-bold"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl shadow-md shadow-amber-500/20 active:scale-95 transition"
                  >
                    Schicht speichern
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
