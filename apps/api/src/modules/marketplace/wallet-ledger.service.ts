import { Injectable, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';

export interface Wallet {
  id: string;
  tenantId: string;
  balance: number;
  creditLimit: number;
  currency: string;
  isLocked: boolean;
  lowBalanceThreshold: number;
}

export interface LedgerEntry {
  id: string;
  tenantId: string;
  walletId: string;
  txType: 'LEAD_SALE_CREDIT' | 'LEAD_PURCHASE_DEBIT' | 'REFUND_CREDIT' | 'TELEPHONY_MINUTE_DEBIT' | 'WALLET_TOPUP';
  amount: number; // positive = credit, negative = debit
  balanceAfter: number;
  referenceType: 'LEAD_SALE' | 'RETURN' | 'TELEPHONY_SESSION' | 'TOPUP';
  referenceId: string;
  idempotencyKey: string;
  description: string;
  createdAt: string;
}

@Injectable()
export class WalletLedgerService {
  private readonly inMemoryWallets: Map<string, Wallet> = new Map();
  private readonly inMemoryLedger: LedgerEntry[] = [];
  private readonly idempotencyKeys: Set<string> = new Set();

  constructor(private readonly db: DatabaseService) {
    this.seedDefaultWallets();
  }

  private seedDefaultWallets() {
    // No demo wallets: real balances live in the wallets table (see getWalletFromDb)
  }

  /** Real wallet of a tenant (wallets table). */
  public async getWalletFromDb(tenantId: string) {
    if (!isDatabaseConfigured()) return null;
    const res = await this.db.query(
      `SELECT w.id, w.tenant_id, w.balance, w.credit_limit, w.currency, w.is_locked, t.low_balance_threshold_eur
       FROM wallets w JOIN tenants t ON t.id = w.tenant_id WHERE w.tenant_id = $1`,
      [tenantId],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      tenantId: r.tenant_id,
      balance: Number(r.balance),
      creditLimit: Number(r.credit_limit),
      currency: r.currency,
      isLocked: r.is_locked,
      lowBalanceThreshold: Number(r.low_balance_threshold_eur),
    };
  }

  /** Real ledger (ledger_entries table). */
  public async getLedgerFromDb(tenantId: string) {
    if (!isDatabaseConfigured()) return [];
    const res = await this.db.query(
      `SELECT * FROM ledger_entries WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 500`,
      [tenantId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      tenantId: r.tenant_id,
      walletId: r.wallet_id,
      txType: r.tx_type,
      amount: Number(r.amount),
      balanceAfter: Number(r.balance_after),
      referenceType: r.reference_type,
      referenceId: r.reference_id,
      idempotencyKey: r.idempotency_key,
      description: r.description,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public getWallet(tenantOrWalletId: string): Wallet {
    let wallet = this.inMemoryWallets.get(tenantOrWalletId);
    if (!wallet) {
      // Find by tenantId
      for (const w of this.inMemoryWallets.values()) {
        if (w.tenantId === tenantOrWalletId) return w;
      }
      // Create on the fly
      wallet = {
        id: `wallet-${randomUUID()}`,
        tenantId: tenantOrWalletId,
        balance: 0,
        creditLimit: 0,
        currency: 'EUR',
        isLocked: false,
        lowBalanceThreshold: 10.0,
      };
      this.inMemoryWallets.set(tenantOrWalletId, wallet);
    }
    return wallet;
  }

  /**
   * Applies an immutable double-entry ledger entry to a wallet with strict idempotency.
   */
  public applyLedgerTransaction(params: {
    tenantId: string;
    walletId: string;
    txType: LedgerEntry['txType'];
    amount: number; // positive = add to wallet, negative = deduct from wallet
    referenceType: LedgerEntry['referenceType'];
    referenceId: string;
    idempotencyKey: string;
    description: string;
  }): LedgerEntry {
    if (this.idempotencyKeys.has(params.idempotencyKey)) {
      // Idempotency: return existing entry without reapplying
      const existing = this.inMemoryLedger.find((l) => l.idempotencyKey === params.idempotencyKey);
      if (existing) return existing;
    }

    const wallet = this.getWallet(params.walletId);

    // Overdraft protection check
    if (params.amount < 0 && wallet.balance + params.amount < -wallet.creditLimit) {
      throw new BadRequestException(
        `Guthaben unzureichend. Verfügbares Guthaben inkl. Kreditlinie: ${(
          wallet.balance + wallet.creditLimit
        ).toFixed(2)} €.`
      );
    }

    const newBalance = Number((wallet.balance + params.amount).toFixed(4));
    wallet.balance = newBalance;

    const entry: LedgerEntry = {
      id: `ledg-${randomUUID()}`,
      tenantId: params.tenantId,
      walletId: wallet.id,
      txType: params.txType,
      amount: params.amount,
      balanceAfter: newBalance,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      idempotencyKey: params.idempotencyKey,
      description: params.description,
      createdAt: new Date().toISOString(),
    };

    this.inMemoryLedger.unshift(entry);
    this.idempotencyKeys.add(params.idempotencyKey);

    return entry;
  }

  public getLedgerEntries(tenantId: string): LedgerEntry[] {
    return this.inMemoryLedger.filter((l) => l.tenantId === tenantId);
  }
}
