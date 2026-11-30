import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';

export interface Shift {
  id: string;
  tenantId: string;
  teamId?: string;
  teamName: string;
  userId: string;
  userName: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
  hasConflict?: boolean;
  conflictReason?: string;
}

export interface TimeEntry {
  id: string;
  tenantId: string;
  userId: string;
  userName: string;
  clockIn: string;
  clockOut?: string;
  breakMinutes: number;
  totalMinutes?: number;
  status: 'ACTIVE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  approvedBy?: string;
}

export interface LeaveRequest {
  id: string;
  tenantId: string;
  userId: string;
  userName: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  leaveType: 'URLAUB' | 'KRANK' | 'SONDERURLAUB';
  reason?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface BonusAward {
  id: string;
  tenantId: string;
  userId: string;
  userName: string;
  ruleName: string;
  amount: number;
  awardedAt: string;
  referenceId?: string;
}

export interface Announcement {
  id: string;
  tenantId: string;
  title: string;
  content: string;
  isPinned: boolean;
  authorName: string;
  readCount: number;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  tenantId: string;
  channelId: string;
  senderId: string;
  senderName: string;
  message: string;
  createdAt: string;
}

const TZ = 'Europe/Berlin';
const USER_NAME = `COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name))`;
const isUuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

/**
 * Rota, HR time, leave, bonuses, announcements and chat.
 * Stored in the database; without a configured database (local development / tests) the data is
 * kept in memory for the lifetime of the process. No demo records are created.
 */
@Injectable()
export class OperationsService {
  private readonly mem = {
    shifts: [] as Shift[],
    time: [] as TimeEntry[],
    leaves: [] as LeaveRequest[],
    bonuses: [] as BonusAward[],
    announcements: [] as Announcement[],
    messages: [] as ChatMessage[],
  };

  constructor(private readonly db: DatabaseService) {}

  private get useDb() {
    return isDatabaseConfigured();
  }

  private requireUser(userId: string) {
    if (!isUuid(userId) && this.useDb) {
      throw new BadRequestException('Unbekannter Mitarbeiter.');
    }
  }

  // ---------------------------------------------------------------- Shifts / Rota
  public async getShifts(tenantId: string): Promise<Shift[]> {
    if (!this.useDb) return this.mem.shifts.filter((s) => s.tenantId === tenantId);
    const res = await this.db.query(
      `SELECT s.id, s.tenant_id, s.user_id, s.status,
              to_char(s.start_time AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS date,
              to_char(s.start_time AT TIME ZONE '${TZ}', 'HH24:MI') AS start_t,
              to_char(s.end_time AT TIME ZONE '${TZ}', 'HH24:MI') AS end_t,
              ${USER_NAME} AS user_name, COALESCE(u.team, '—') AS team_name,
              (SELECT lr.leave_type || ' ' || lr.start_date || ' – ' || lr.end_date FROM leave_requests lr
                WHERE lr.tenant_id = s.tenant_id AND lr.user_id = s.user_id AND lr.status = 'APPROVED'
                  AND (s.start_time AT TIME ZONE '${TZ}')::date BETWEEN lr.start_date AND lr.end_date LIMIT 1) AS conflict
       FROM shifts s JOIN users u ON u.id = s.user_id
       WHERE s.tenant_id = $1 ORDER BY s.start_time DESC LIMIT 500`,
      [tenantId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      tenantId: r.tenant_id,
      teamName: r.team_name,
      userId: r.user_id,
      userName: r.user_name,
      date: r.date,
      startTime: r.start_t,
      endTime: r.end_t,
      status: r.status,
      hasConflict: !!r.conflict,
      conflictReason: r.conflict ? `Konflikt: Genehmigter Urlaub (${r.conflict}).` : undefined,
    }));
  }

  public async createShift(params: {
    tenantId: string;
    teamName: string;
    userId: string;
    userName: string;
    date: string;
    startTime: string;
    endTime: string;
  }): Promise<Shift> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date || '') || !/^\d{2}:\d{2}$/.test(params.startTime || '') || !/^\d{2}:\d{2}$/.test(params.endTime || '')) {
      throw new BadRequestException('Datum (YYYY-MM-DD) und Uhrzeiten (HH:MM) sind erforderlich.');
    }
    if (!this.useDb) {
      const leave = this.mem.leaves.find(
        (l) => l.tenantId === params.tenantId && l.userId === params.userId && l.status === 'APPROVED' &&
          params.date >= l.startDate && params.date <= l.endDate,
      );
      const shift: Shift = {
        id: randomUUID(),
        tenantId: params.tenantId,
        teamName: params.teamName,
        userId: params.userId,
        userName: params.userName,
        date: params.date,
        startTime: params.startTime,
        endTime: params.endTime,
        status: 'SCHEDULED',
        hasConflict: !!leave,
        conflictReason: leave
          ? `Konflikt: Genehmigter Urlaub (${leave.leaveType}) für ${params.userName} von ${leave.startDate} bis ${leave.endDate}.`
          : undefined,
      };
      this.mem.shifts.push(shift);
      return shift;
    }
    this.requireUser(params.userId);
    const ins = await this.db.query(
      `INSERT INTO shifts (tenant_id, user_id, start_time, end_time, status)
       VALUES ($1, $2, ($3 || ' ' || $4)::timestamp AT TIME ZONE '${TZ}', ($3 || ' ' || $5)::timestamp AT TIME ZONE '${TZ}', 'SCHEDULED')
       RETURNING id`,
      [params.tenantId, params.userId, params.date, params.startTime, params.endTime],
    );
    const all = await this.getShifts(params.tenantId);
    return all.find((s) => s.id === ins.rows[0].id)!;
  }

  // ---------------------------------------------------------------- HR time
  private mapTime(r: any): TimeEntry {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      userName: r.user_name,
      clockIn: new Date(r.clock_in).toISOString(),
      clockOut: r.clock_out ? new Date(r.clock_out).toISOString() : undefined,
      breakMinutes: r.break_minutes,
      totalMinutes: r.total_minutes ?? undefined,
      status: r.status,
      approvedBy: r.approved_by_name || undefined,
    };
  }

  private async dbTimeEntries(tenantId: string, where = '', params: any[] = []) {
    const res = await this.db.query(
      `SELECT t.*, ${USER_NAME} AS user_name,
              (SELECT COALESCE(a.display_name, TRIM(a.first_name || ' ' || a.last_name)) FROM users a WHERE a.id = t.approved_by) AS approved_by_name
       FROM time_entries t JOIN users u ON u.id = t.user_id
       WHERE t.tenant_id = $1 ${where} ORDER BY t.clock_in DESC LIMIT 500`,
      [tenantId, ...params],
    );
    return res.rows.map((r: any) => this.mapTime(r));
  }

  public async getTimeEntries(tenantId: string): Promise<TimeEntry[]> {
    if (!this.useDb) return this.mem.time.filter((t) => t.tenantId === tenantId);
    return this.dbTimeEntries(tenantId);
  }

  public async clockIn(tenantId: string, userId: string, userName: string): Promise<TimeEntry> {
    if (!this.useDb) {
      if (this.mem.time.find((t) => t.tenantId === tenantId && t.userId === userId && t.status === 'ACTIVE')) {
        throw new BadRequestException('Mitarbeiter ist bereits eingestempelt.');
      }
      const entry: TimeEntry = { id: randomUUID(), tenantId, userId, userName, clockIn: new Date().toISOString(), breakMinutes: 0, status: 'ACTIVE' };
      this.mem.time.unshift(entry);
      return entry;
    }
    this.requireUser(userId);
    const active = await this.dbTimeEntries(tenantId, `AND t.user_id = $2 AND t.status = 'ACTIVE'`, [userId]);
    if (active.length) throw new BadRequestException('Mitarbeiter ist bereits eingestempelt.');
    const ins = await this.db.query(
      `INSERT INTO time_entries (tenant_id, user_id, clock_in, status) VALUES ($1, $2, NOW(), 'ACTIVE') RETURNING id`,
      [tenantId, userId],
    );
    return (await this.dbTimeEntries(tenantId, `AND t.id = $2`, [ins.rows[0].id]))[0];
  }

  public async clockOut(tenantId: string, userId: string, breakMinutes = 30): Promise<TimeEntry> {
    const brk = Math.max(0, Math.min(600, Number(breakMinutes) || 0));
    if (!this.useDb) {
      const entry = this.mem.time.find((t) => t.tenantId === tenantId && t.userId === userId && t.status === 'ACTIVE');
      if (!entry) throw new BadRequestException('Keine aktive Einstempelung gefunden.');
      const diff = Math.max(0, Math.floor((Date.now() - new Date(entry.clockIn).getTime()) / 60000));
      Object.assign(entry, { clockOut: new Date().toISOString(), breakMinutes: brk, totalMinutes: Math.max(0, diff - brk), status: 'PENDING' });
      return entry;
    }
    this.requireUser(userId);
    const upd = await this.db.query(
      `UPDATE time_entries
       SET clock_out = NOW(), break_minutes = $3,
           total_minutes = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - clock_in)) / 60)::int - $3),
           status = 'PENDING'
       WHERE tenant_id = $1 AND user_id = $2 AND status = 'ACTIVE' RETURNING id`,
      [tenantId, userId, brk],
    );
    if (!upd.rows[0]) throw new BadRequestException('Keine aktive Einstempelung gefunden.');
    return (await this.dbTimeEntries(tenantId, `AND t.id = $2`, [upd.rows[0].id]))[0];
  }

  public async approveTimeEntry(tenantId: string, entryId: string, approvedBy: string): Promise<TimeEntry> {
    if (!this.useDb) {
      const entry = this.mem.time.find((t) => t.id === entryId && t.tenantId === tenantId);
      if (!entry) throw new NotFoundException(`Zeiteintrag ${entryId} nicht gefunden.`);
      entry.status = 'APPROVED';
      entry.approvedBy = approvedBy;
      return entry;
    }
    if (!isUuid(entryId)) throw new NotFoundException(`Zeiteintrag ${entryId} nicht gefunden.`);
    const upd = await this.db.query(
      `UPDATE time_entries SET status = 'APPROVED', approved_by = $3 WHERE id = $1 AND tenant_id = $2 RETURNING id`,
      [entryId, tenantId, isUuid(approvedBy) ? approvedBy : null],
    );
    if (!upd.rows[0]) throw new NotFoundException(`Zeiteintrag ${entryId} nicht gefunden.`);
    return (await this.dbTimeEntries(tenantId, `AND t.id = $2`, [entryId]))[0];
  }

  // ---------------------------------------------------------------- Leave
  private mapLeave(r: any): LeaveRequest {
    const d = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
    return {
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      userName: r.user_name,
      startDate: d(r.start_date),
      endDate: d(r.end_date),
      leaveType: r.leave_type,
      reason: r.reason || undefined,
      status: r.status,
    };
  }

  public async getLeaves(tenantId: string): Promise<LeaveRequest[]> {
    if (!this.useDb) return this.mem.leaves.filter((l) => l.tenantId === tenantId);
    const res = await this.db.query(
      `SELECT l.id, l.tenant_id, l.user_id, to_char(l.start_date, 'YYYY-MM-DD') AS start_date,
              to_char(l.end_date, 'YYYY-MM-DD') AS end_date, l.leave_type, l.reason, l.status, ${USER_NAME} AS user_name
       FROM leave_requests l JOIN users u ON u.id = l.user_id
       WHERE l.tenant_id = $1 ORDER BY l.start_date DESC LIMIT 500`,
      [tenantId],
    );
    return res.rows.map((r: any) => this.mapLeave(r));
  }

  public async requestLeave(params: {
    tenantId: string;
    userId: string;
    userName: string;
    startDate: string;
    endDate: string;
    leaveType: LeaveRequest['leaveType'];
    reason?: string;
  }): Promise<LeaveRequest> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(params.startDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(params.endDate || '')) {
      throw new BadRequestException('Start- und Enddatum (YYYY-MM-DD) sind erforderlich.');
    }
    if (params.endDate < params.startDate) throw new BadRequestException('Enddatum liegt vor dem Startdatum.');
    const type = ['URLAUB', 'KRANK', 'SONDERURLAUB'].includes(params.leaveType) ? params.leaveType : 'URLAUB';
    if (!this.useDb) {
      const leave: LeaveRequest = { id: randomUUID(), tenantId: params.tenantId, userId: params.userId, userName: params.userName, startDate: params.startDate, endDate: params.endDate, leaveType: type, reason: params.reason, status: 'PENDING' };
      this.mem.leaves.push(leave);
      return leave;
    }
    this.requireUser(params.userId);
    const ins = await this.db.query(
      `INSERT INTO leave_requests (tenant_id, user_id, start_date, end_date, leave_type, reason, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING') RETURNING id`,
      [params.tenantId, params.userId, params.startDate, params.endDate, type, params.reason || null],
    );
    return (await this.getLeaves(params.tenantId)).find((l) => l.id === ins.rows[0].id)!;
  }

  public async updateLeaveStatus(tenantId: string, leaveId: string, status: 'APPROVED' | 'REJECTED', approvedBy?: string): Promise<LeaveRequest> {
    if (status !== 'APPROVED' && status !== 'REJECTED') throw new BadRequestException('Ungültiger Status.');
    if (!this.useDb) {
      const leave = this.mem.leaves.find((l) => l.id === leaveId && l.tenantId === tenantId);
      if (!leave) throw new NotFoundException(`Urlaubsantrag ${leaveId} nicht gefunden.`);
      leave.status = status;
      return leave;
    }
    if (!isUuid(leaveId)) throw new NotFoundException(`Urlaubsantrag ${leaveId} nicht gefunden.`);
    const upd = await this.db.query(
      `UPDATE leave_requests SET status = $3, approved_by = $4 WHERE id = $1 AND tenant_id = $2 RETURNING id`,
      [leaveId, tenantId, status, isUuid(approvedBy) ? approvedBy : null],
    );
    if (!upd.rows[0]) throw new NotFoundException(`Urlaubsantrag ${leaveId} nicht gefunden.`);
    return (await this.getLeaves(tenantId)).find((l) => l.id === leaveId)!;
  }

  // ---------------------------------------------------------------- Bonuses
  public async getBonusAwards(tenantId: string): Promise<BonusAward[]> {
    if (!this.useDb) return this.mem.bonuses.filter((b) => b.tenantId === tenantId);
    const res = await this.db.query(
      `SELECT b.id, b.tenant_id, b.user_id, b.amount, b.awarded_at, b.reference_id, r.name AS rule_name, ${USER_NAME} AS user_name
       FROM bonus_awards b JOIN bonus_rules r ON r.id = b.bonus_rule_id JOIN users u ON u.id = b.user_id
       WHERE b.tenant_id = $1 ORDER BY b.awarded_at DESC LIMIT 500`,
      [tenantId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      userName: r.user_name,
      ruleName: r.rule_name,
      amount: Number(r.amount),
      awardedAt: new Date(r.awarded_at).toISOString(),
      referenceId: r.reference_id || undefined,
    }));
  }

  public async awardBonus(params: {
    tenantId: string;
    userId: string;
    userName: string;
    ruleName: string;
    amount: number;
    referenceId?: string;
  }): Promise<BonusAward> {
    const amount = Number(params.amount);
    const ruleName = String(params.ruleName || '').trim();
    if (!ruleName || !Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Prämienname und positiver Betrag sind erforderlich.');
    }
    if (!this.useDb) {
      const award: BonusAward = { id: randomUUID(), tenantId: params.tenantId, userId: params.userId, userName: params.userName, ruleName, amount, awardedAt: new Date().toISOString(), referenceId: params.referenceId };
      this.mem.bonuses.unshift(award);
      return award;
    }
    this.requireUser(params.userId);
    let rule = await this.db.query(`SELECT id FROM bonus_rules WHERE tenant_id = $1 AND name = $2 LIMIT 1`, [params.tenantId, ruleName]);
    if (!rule.rows[0]) {
      rule = await this.db.query(
        `INSERT INTO bonus_rules (tenant_id, name, event_type, reward_amount) VALUES ($1, $2, 'MANUAL', $3) RETURNING id`,
        [params.tenantId, ruleName, amount],
      );
    }
    const ins = await this.db.query(
      `INSERT INTO bonus_awards (tenant_id, user_id, bonus_rule_id, amount, reference_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [params.tenantId, params.userId, rule.rows[0].id, amount, isUuid(params.referenceId) ? params.referenceId : null],
    );
    return (await this.getBonusAwards(params.tenantId)).find((b) => b.id === ins.rows[0].id)!;
  }

  // ---------------------------------------------------------------- Announcements
  public async getAnnouncements(tenantId: string): Promise<Announcement[]> {
    if (!this.useDb) return this.mem.announcements.filter((a) => a.tenantId === tenantId);
    const res = await this.db.query(
      `SELECT a.id, a.tenant_id, a.title, a.content, a.is_pinned, a.created_at,
              COALESCE(${USER_NAME}, 'Geschäftsleitung') AS author_name,
              (SELECT COUNT(*)::int FROM announcement_reads r WHERE r.announcement_id = a.id) AS read_count
       FROM announcements a LEFT JOIN users u ON u.id = a.created_by
       WHERE a.tenant_id = $1 ORDER BY a.is_pinned DESC, a.created_at DESC LIMIT 200`,
      [tenantId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      tenantId: r.tenant_id,
      title: r.title,
      content: r.content,
      isPinned: r.is_pinned,
      authorName: r.author_name,
      readCount: r.read_count,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public async createAnnouncement(params: {
    tenantId: string;
    title: string;
    content: string;
    isPinned: boolean;
    authorName: string;
    authorId?: string;
  }): Promise<Announcement> {
    const title = String(params.title || '').trim();
    const content = String(params.content || '').trim();
    if (!title || !content) throw new BadRequestException('Titel und Inhalt sind erforderlich.');
    if (!this.useDb) {
      const a: Announcement = { id: randomUUID(), tenantId: params.tenantId, title, content, isPinned: !!params.isPinned, authorName: params.authorName, readCount: 0, createdAt: new Date().toISOString() };
      this.mem.announcements.unshift(a);
      return a;
    }
    const ins = await this.db.query(
      `INSERT INTO announcements (tenant_id, title, content, is_pinned, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [params.tenantId, title, content, !!params.isPinned, isUuid(params.authorId) ? params.authorId : null],
    );
    return (await this.getAnnouncements(params.tenantId)).find((a) => a.id === ins.rows[0].id)!;
  }

  // ---------------------------------------------------------------- Chat
  private async channelId(tenantId: string, name: string): Promise<string> {
    const channel = (name || 'general').slice(0, 100);
    const found = await this.db.query(`SELECT id FROM chat_channels WHERE tenant_id = $1 AND name = $2 LIMIT 1`, [tenantId, channel]);
    if (found.rows[0]) return found.rows[0].id;
    const ins = await this.db.query(
      `INSERT INTO chat_channels (tenant_id, name, type) VALUES ($1, $2, 'GROUP') RETURNING id`,
      [tenantId, channel],
    );
    return ins.rows[0].id;
  }

  public async getMessages(tenantId: string, channelId = 'general'): Promise<ChatMessage[]> {
    if (!this.useDb) return this.mem.messages.filter((m) => m.tenantId === tenantId && m.channelId === channelId);
    const res = await this.db.query(
      `SELECT m.id, m.tenant_id, m.sender_id, m.message, m.created_at, ${USER_NAME} AS sender_name
       FROM chat_messages m JOIN chat_channels c ON c.id = m.channel_id JOIN users u ON u.id = m.sender_id
       WHERE m.tenant_id = $1 AND c.name = $2
       ORDER BY m.created_at DESC LIMIT 200`,
      [tenantId, channelId || 'general'],
    );
    return res.rows.reverse().map((r: any) => ({
      id: r.id,
      tenantId: r.tenant_id,
      channelId: channelId || 'general',
      senderId: r.sender_id,
      senderName: r.sender_name,
      message: r.message,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public async sendMessage(params: {
    tenantId: string;
    channelId: string;
    senderId: string;
    senderName: string;
    message: string;
  }): Promise<ChatMessage> {
    const text = String(params.message || '').trim();
    if (!text) throw new BadRequestException('Nachricht ist leer.');
    if (text.length > 4000) throw new BadRequestException('Nachricht ist zu lang (max. 4000 Zeichen).');
    if (!this.useDb) {
      const msg: ChatMessage = { id: randomUUID(), tenantId: params.tenantId, channelId: params.channelId || 'general', senderId: params.senderId, senderName: params.senderName, message: text, createdAt: new Date().toISOString() };
      this.mem.messages.push(msg);
      return msg;
    }
    this.requireUser(params.senderId);
    const channelId = await this.channelId(params.tenantId, params.channelId);
    const ins = await this.db.query(
      `INSERT INTO chat_messages (channel_id, tenant_id, sender_id, message) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
      [channelId, params.tenantId, params.senderId, text],
    );
    return {
      id: ins.rows[0].id,
      tenantId: params.tenantId,
      channelId: params.channelId || 'general',
      senderId: params.senderId,
      senderName: params.senderName,
      message: text,
      createdAt: new Date(ins.rows[0].created_at).toISOString(),
    };
  }
}
