'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/I18nContext';
import { AlertTriangle, X } from 'lucide-react';

export const LowBalanceBanner: React.FC = () => {
  const { user, tenant, isBannerDismissed, dismissBanner } = useAuth();
  const { t } = useI18n();
  const router = useRouter();

  const isAgent = user?.mode === 'AGENT' || user?.role === 'Agent' || user?.role === 'AGENT';
  // the platform company pays nothing from its own wallet: no warning there
  const isPlatform = (tenant?.id || user?.tenantId) === (process.env.NEXT_PUBLIC_PLATFORM_TENANT_ID || '11111111-1111-1111-1111-111111111111');
  if (isAgent || isPlatform || isBannerDismissed || !tenant?.lowBalanceWarning) {
    return null;
  }

  const balanceFormatted = Number(tenant.walletBalance ?? 0).toFixed(2);

  return (
    <div className="fixed top-16 md:top-auto md:bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-xl w-full px-3 sm:px-4 select-none animate-in fade-in slide-in-from-top-4 md:slide-in-from-bottom-4 duration-500">
      <div className="bg-rose-600 text-white rounded-2xl shadow-xl p-2.5 px-3.5 sm:p-3 sm:px-5 flex items-center justify-between gap-3 border border-rose-500">
        <div className="flex items-center gap-2.5 sm:gap-3 text-xs sm:text-sm font-semibold min-w-0">
          <AlertTriangle className="w-5 h-5 flex-shrink-0 fill-amber-300 text-rose-600" />
          <span>
            {t('common.low_balance_warning', { amount: balanceFormatted })}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
          <button
            onClick={() => router.push('/balance-costs')}
            className="bg-white hover:bg-slate-50 text-rose-700 font-bold text-xs px-3.5 py-1.5 rounded-xl shadow-xs transition cursor-pointer"
          >
            {t('common.top_up')}
          </button>
          <button
            onClick={dismissBanner}
            title="Schließen"
            className="text-rose-200 hover:text-white transition p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
