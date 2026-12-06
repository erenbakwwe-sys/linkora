import type { DatabaseService } from './database.service.js';

export interface WalletBooking {
  /** positive = credit, negative = debit */
  amount: number;
  txType: string;
  referenceType: string;
  referenceId?: string | null;
  /** unique: the same booking is never made twice */
  idempotencyKey: string;
  description: string;
}

/**
 * Books an amount on a company's wallet with an immutable ledger entry, in one transaction.
 * Returns the new balance, or null when this booking was already made (same idempotency key).
 */
export async function bookWallet(db: DatabaseService, tenantId: string, b: WalletBooking): Promise<number | null> {
  const amount = Math.round(b.amount * 10000) / 10000;
  if (!Number.isFinite(amount) || amount === 0) return null;
  return db.withTenant(tenantId, async (client) => {
    const dup = await client.query(`SELECT 1 FROM ledger_entries WHERE idempotency_key = $1`, [b.idempotencyKey]);
    if (dup.rows.length) return null;
    const w = await client.query(`UPDATE wallets SET balance = balance + $2, updated_at = NOW() WHERE tenant_id = $1 RETURNING id, balance`, [
      tenantId,
      amount,
    ]);
    if (!w.rows[0]) {
      throw new Error('Kein Guthabenkonto für diese Firma gefunden.');
    }
    await client.query(
      `INSERT INTO ledger_entries (tenant_id, wallet_id, tx_type, amount, balance_after, reference_type, reference_id, idempotency_key, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [tenantId, w.rows[0].id, b.txType, amount, w.rows[0].balance, b.referenceType, b.referenceId || null, b.idempotencyKey, b.description.slice(0, 500)],
    );
    return Number(w.rows[0].balance);
  });
}

/** Balance plus credit line. */
export async function availableFunds(db: DatabaseService, tenantId: string): Promise<number> {
  const r = await db.query(`SELECT balance, credit_limit FROM wallets WHERE tenant_id = $1`, [tenantId]);
  return r.rows[0] ? Number(r.rows[0].balance) + Number(r.rows[0].credit_limit || 0) : 0;
}

/** German mobile numbers (015x, 016x, 017x) – they cost more per minute than landlines. */
export function destinationType(number: string | null | undefined): 'mobile' | 'landline' {
  const d = String(number || '').replace(/[^\d+]/g, '');
  const national = d.startsWith('+49') ? d.slice(3) : d.startsWith('0049') ? d.slice(4) : d.startsWith('0') ? d.slice(1) : d;
  return /^1[567]\d/.test(national) ? 'mobile' : 'landline';
}
