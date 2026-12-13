import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  ReferenceLine
} from 'recharts';
import { TrendingUp, TrendingDown, X } from 'lucide-react';
import { SavedSlipCard } from '../types/betslip';

interface BetSlipAnalyticsPanelProps {
  savedCards: SavedSlipCard[];
  lang?: 'en' | 'bn';
  onClose?: () => void;
}

function parseNumericAmount(raw?: string): number {
  const num = parseFloat(String(raw || '0').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

export const BetSlipAnalyticsPanel: React.FC<BetSlipAnalyticsPanelProps> = ({
  savedCards,
  lang = 'bn',
  onClose
}) => {
  const analytics = useMemo(() => {
    let totalStaked = 0;
    let settledStaked = 0;
    let totalReturned = 0;
    let wonSlips = 0;
    let lostSlips = 0;
    let pendingSlips = 0;
    let currency = 'BDT';

    const slipBars: Array<{ name: string; profit: number; stake: number; status: 'Win' | 'Lost' | 'Pending' }> = [];

    savedCards.forEach((card, idx) => {
      const sd = card.slipData;
      currency = card.currency || currency;
      const stake = parseNumericAmount(sd.stake || card.amount);
      const odds = parseNumericAmount(sd.overallOdds) || 1;
      const events = sd.events || [];
      const anyLost = events.some((e) => e.status === 'Lost');
      const allWon = events.length > 0 && events.every((e) => e.status === 'Win');

      totalStaked += stake;

      let profit = 0;
      let status: 'Win' | 'Lost' | 'Pending' = 'Pending';

      if (anyLost) {
        status = 'Lost';
        lostSlips += 1;
        settledStaked += stake;
        profit = -stake;
      } else if (allWon) {
        status = 'Win';
        wonSlips += 1;
        settledStaked += stake;
        const payout =
          parseNumericAmount(sd.wonPayout) ||
          parseNumericAmount(sd.potentialWinnings) ||
          parseNumericAmount(sd.overallPayout) ||
          stake * odds;
        totalReturned += payout;
        profit = payout - stake;
      } else {
        pendingSlips += 1;
        profit = 0;
      }

      slipBars.push({
        name: sd.slipNumber ? `#${sd.slipNumber.slice(-6)}` : `Slip #${idx + 1}`,
        profit: Number(profit.toFixed(2)),
        stake: Number(stake.toFixed(2)),
        status
      });
    });

    const netProfit = totalReturned - settledStaked;
    const settledCount = wonSlips + lostSlips;
    const winRate = settledCount > 0 ? (wonSlips / settledCount) * 100 : 0;
    const roi = settledStaked > 0 ? (netProfit / settledStaked) * 100 : 0;

    return {
      totalStaked,
      settledStaked,
      totalReturned,
      netProfit,
      wonSlips,
      lostSlips,
      pendingSlips,
      winRate,
      roi,
      currency,
      slipBars
    };
  }, [savedCards]);

  return (
    <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 p-4 shadow-lg space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          {analytics.netProfit >= 0 ? (
            <TrendingUp size={16} className="text-emerald-400" />
          ) : (
            <TrendingDown size={16} className="text-rose-400" />
          )}
          <div>
            <h4 className="text-sm font-bold text-white">
              {lang === 'bn' ? 'বেট স্লিপ লাভ-ক্ষতি ও ROI ড্যাশবোর্ড' : 'Bet Slip P&L & ROI Dashboard'}
            </h4>
            <p className="text-[11px] text-slate-400">
              {savedCards.length} {lang === 'bn' ? 'টি স্লিপ বিশ্লেষণ' : 'slips tracked'} · {analytics.wonSlips}W / {analytics.lostSlips}L / {analytics.pendingSlips} {lang === 'bn' ? 'চলমান' : 'Pending'}
            </p>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono tabular-nums">
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] font-sans text-slate-400">{lang === 'bn' ? 'মোট বিনিয়োগ' : 'Total Staked'}</div>
          <div className="text-base font-bold text-white mt-0.5">
            {analytics.totalStaked.toFixed(0)} <span className="text-[11px] text-slate-400">{analytics.currency}</span>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] font-sans text-slate-400">{lang === 'bn' ? 'নিট লাভ / ক্ষতি' : 'Net Profit / Loss'}</div>
          <div className={`text-base font-bold mt-0.5 ${analytics.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {analytics.netProfit >= 0 ? '+' : ''}
            {analytics.netProfit.toFixed(0)} <span className="text-[11px]">{analytics.currency}</span>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] font-sans text-slate-400">{lang === 'bn' ? 'উইন রেট' : 'Win Rate'}</div>
          <div className="text-base font-bold text-sky-400 mt-0.5">{analytics.winRate.toFixed(1)}%</div>
        </div>

        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] font-sans text-slate-400">ROI</div>
          <div className={`text-base font-bold mt-0.5 ${analytics.roi >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {analytics.roi >= 0 ? '+' : ''}
            {analytics.roi.toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Profit/Loss Per Slip Chart */}
      {analytics.slipBars.length > 0 && (
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
          <div className="text-xs font-medium text-slate-300">
            {lang === 'bn' ? 'প্রতি স্লিপ অনুযায়ী লাভ/ক্ষতি' : 'Slip-by-Slip Profit & Loss'}
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={analytics.slipBars} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                <ReferenceLine y={0} stroke="#475569" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#020617',
                    border: '1px solid #334155',
                    borderRadius: '10px',
                    fontSize: '11px',
                    color: '#f8fafc'
                  }}
                  formatter={(value: any) => [`${Number(value) >= 0 ? '+' : ''}${Number(value).toFixed(2)} ${analytics.currency}`, lang === 'bn' ? 'লাভ/ক্ষতি' : 'P&L']}
                />
                <Bar dataKey="profit" radius={[6, 6, 0, 0]} maxBarSize={36}>
                  {analytics.slipBars.map((entry, idx) => (
                    <Cell
                      key={`pnl-cell-${idx}`}
                      fill={entry.status === 'Win' ? '#10b981' : entry.status === 'Lost' ? '#f43f5e' : '#64748b'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
};
