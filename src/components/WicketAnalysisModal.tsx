import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell
} from 'recharts';
import { BarChart3, ShieldAlert, TrendingDown, X } from 'lucide-react';
import { MatchState, PlayerStats, getShortTeamName } from '../types';
import { formatCricketDismissal } from '../utils/batterStatsSync';

export type WicketCategoryKey =
  | 'Caught'
  | 'Bowled'
  | 'LBW'
  | 'Run Out'
  | 'Stumped'
  | 'Caught & Bowled'
  | 'Hit Wicket'
  | 'Retired Out'
  | 'Other';

export interface WicketCategoryRow {
  category: WicketCategoryKey;
  label: string;
  count: number;
  percentage: number;
  color: string;
  dismissals: WicketDismissalItem[];
}

export interface WicketDismissalItem {
  batterName: string;
  teamName: string;
  rawText: string;
  category: WicketCategoryKey;
}

const WICKET_CATEGORY_META: Record<
  WicketCategoryKey,
  { en: string; bn: string; color: string }
> = {
  Caught: { en: 'Caught', bn: 'ক্যাচ', color: '#ef4444' },
  Bowled: { en: 'Bowled', bn: 'বোল্ড', color: '#f97316' },
  LBW: { en: 'LBW', bn: 'এলবিডব্লিউ', color: '#f59e0b' },
  'Run Out': { en: 'Run Out', bn: 'রান আউট', color: '#ec4899' },
  Stumped: { en: 'Stumped', bn: 'স্টাম্পড', color: '#8b5cf6' },
  'Caught & Bowled': { en: 'C & B', bn: 'কট অ্যান্ড বোল্ড', color: '#06b6d4' },
  'Hit Wicket': { en: 'Hit Wkt', bn: 'হিট উইকেট', color: '#14b8a6' },
  'Retired Out': { en: 'Retired', bn: 'রিটায়ার্ড', color: '#64748b' },
  Other: { en: 'Other', bn: 'অন্যান্য', color: '#94a3b8' }
};

export function normalizeWicketCategory(raw?: string | null): WicketCategoryKey {
  const s = String(raw || '').trim();
  if (!s) return 'Other';
  const low = s.toLowerCase();

  if (
    /^c\s*&\s*b\b/i.test(low) ||
    low.includes('caught & bowled') ||
    low.includes('caught and bowled') ||
    low.includes('কট অ্যান্ড বোল্ড')
  ) {
    return 'Caught & Bowled';
  }
  if (
    low.includes('lbw') ||
    low.includes('leg before') ||
    low.includes('leg bye wicket') ||
    low.includes('এলবিডব্লিউ')
  ) {
    return 'LBW';
  }
  if (
    low.includes('run out') ||
    low.includes('runout') ||
    low.includes('run_out') ||
    low.includes('রান আউট') ||
    /^(?:ro|r)(?:\+\d+)?$/i.test(low)
  ) {
    return 'Run Out';
  }
  if (
    low.includes('stumped') ||
    /^st(?:\+\d+|\s|\.)/i.test(low) ||
    low === 'st' ||
    low.includes('স্টাম্প')
  ) {
    return 'Stumped';
  }
  if (
    low.includes('hit wicket') ||
    /^hw(?:\+\d+)?$/i.test(low) ||
    low.includes('হিট উইকেট') ||
    low.includes('হিট উই.')
  ) {
    return 'Hit Wicket';
  }
  if (
    low.includes('retired') ||
    /^ret$/i.test(low) ||
    low.includes('রিটায়ার্ড') ||
    low.includes('রিটায়ার')
  ) {
    return 'Retired Out';
  }
  if (
    low.includes('caught') ||
    /^c(?:\+\d+|\s|\.)/i.test(low) ||
    low === 'c' ||
    low.includes('ক্যাচ') ||
    low.includes('কট')
  ) {
    return 'Caught';
  }
  if (
    low.includes('bowled') ||
    /^b(?:\+\d+|\s|\.)/i.test(low) ||
    low === 'b' ||
    low.includes('বোল্ড')
  ) {
    return 'Bowled';
  }
  return 'Other';
}

function isWicketTokenFromRecent(token?: string): boolean {
  const s = String(token || '').trim();
  if (!s) return false;
  return (
    /^(?:W|C|B|LBW|RO|R|ST|HW|RET|WD\+W|NB\+W)(?:\+\d+)?$/i.test(s) ||
    /^(?:Wkt|Wicket|Wickets|Caught|Bowled|Run Out|Stumped|Hit Wicket|Retired Out)(?:\+\d+)?$/i.test(s)
  );
}

export function buildWicketBreakdown(
  match: MatchState,
  scope: 'all' | 'team1' | 'team2',
  lang: 'en' | 'bn' = 'en'
): { rows: WicketCategoryRow[]; dismissals: WicketDismissalItem[]; totalWickets: number } {
  const t1 = (match.team1 || 'Team 1').trim();
  const t2 = (match.team2 || 'Team 2').trim();
  const batTeam = (match.battingTeam || t1).trim();
  const isT2Batting = Boolean(batTeam && t2 && batTeam.toLowerCase() === t2.toLowerCase() && batTeam.toLowerCase() !== t1.toLowerCase());

  const collectTeamDismissals = (teamNum: 1 | 2): WicketDismissalItem[] => {
    const teamName = teamNum === 1 ? t1 : t2;
    const isBattingNow = teamNum === 1 ? !isT2Batting : isT2Batting;
    const dedicated = teamNum === 1 ? match.team1BattingStats : match.team2BattingStats;
    const list: PlayerStats[] =
      Array.isArray(dedicated) && dedicated.length > 0
        ? dedicated
        : isBattingNow && Array.isArray(match.battingStats)
          ? match.battingStats
          : [];

    const items: WicketDismissalItem[] = [];
    const seenNames = new Set<string>();

    for (const p of list) {
      if (!p || !p.isOut) continue;
      const cleanName = String(p.name || '').replace(/\*+$/, '').trim();
      const key = cleanName.toLowerCase();
      if (key && seenNames.has(key)) continue;
      if (key) seenNames.add(key);

      const dism = formatCricketDismissal(p.wicketType, lang);
      const rawText = dism.detail || dism.badge;
      items.push({
        batterName: cleanName || (lang === 'bn' ? 'ব্যাটসম্যান' : 'Batter'),
        teamName,
        rawText,
        category: normalizeWicketCategory(rawText)
      });
    }

    // Supplement from active match.history & match.wickets if scorecard outs are incomplete
    if (isBattingNow) {
      const historyWkts = Array.isArray(match.history)
        ? [...match.history].reverse().filter(ev => ev && ev.isWicket)
        : [];

      if (historyWkts.length > items.length) {
        const missing = historyWkts.slice(items.length);
        missing.forEach((ev, idx) => {
          const rawText = String(ev.wicketType || '').trim() || (lang === 'bn' ? 'উইকেট' : 'Wicket');
          items.push({
            batterName: lang === 'bn' ? `ব্যাটসম্যান #${items.length + idx + 1}` : `Batter #${items.length + idx + 1}`,
            teamName,
            rawText,
            category: normalizeWicketCategory(rawText)
          });
        });
      }

      const targetWktCount = Math.max(items.length, match.wickets || 0);
      if (items.length < targetWktCount) {
        const recentWktTokens = (match.liveRecentBalls || []).filter(isWicketTokenFromRecent);
        const startIdx = items.length;
        for (let i = startIdx; i < targetWktCount; i++) {
          const token = recentWktTokens[i - startIdx];
          const rawText = token || (lang === 'bn' ? 'উইকেট' : 'Wicket');
          items.push({
            batterName: lang === 'bn' ? `উইকেট #${i + 1}` : `Wicket #${i + 1}`,
            teamName,
            rawText,
            category: normalizeWicketCategory(rawText)
          });
        }
      }
    }

    return items;
  };

  const dismissals: WicketDismissalItem[] =
    scope === 'team1'
      ? collectTeamDismissals(1)
      : scope === 'team2'
        ? collectTeamDismissals(2)
        : [...collectTeamDismissals(1), ...collectTeamDismissals(2)];

  const totalWickets = dismissals.length;
  const order: WicketCategoryKey[] = [
    'Caught',
    'Bowled',
    'LBW',
    'Run Out',
    'Stumped',
    'Caught & Bowled',
    'Hit Wicket',
    'Retired Out',
    'Other'
  ];

  const grouped = new Map<WicketCategoryKey, WicketDismissalItem[]>();
  for (const key of order) grouped.set(key, []);
  for (const item of dismissals) {
    grouped.get(item.category)?.push(item);
  }

  const rows: WicketCategoryRow[] = [];
  for (const key of order) {
    const items = grouped.get(key) || [];
    if (items.length === 0) continue;
    const meta = WICKET_CATEGORY_META[key];
    rows.push({
      category: key,
      label: lang === 'bn' ? meta.bn : meta.en,
      count: items.length,
      percentage: totalWickets > 0 ? Math.round((items.length / totalWickets) * 100) : 0,
      color: meta.color,
      dismissals: items
    });
  }

  rows.sort((a, b) => b.count - a.count);
  return { rows, dismissals, totalWickets };
}

interface WicketAnalysisModalProps {
  isOpen: boolean;
  onClose: () => void;
  match: MatchState;
  lang?: 'en' | 'bn';
}

export const WicketAnalysisModal: React.FC<WicketAnalysisModalProps> = ({
  isOpen,
  onClose,
  match,
  lang = 'en'
}) => {
  const [scope, setScope] = useState<'all' | 'team1' | 'team2'>('all');

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const { rows, dismissals, totalWickets } = useMemo(
    () => buildWicketBreakdown(match, scope, lang),
    [match, scope, lang]
  );

  const topMode = rows[0] || null;
  const t1Short = getShortTeamName(match.team1 || 'Team 1', 'T1');
  const t2Short = getShortTeamName(match.team2 || 'Team 2', 'T2');

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'bn' ? 'উইকেট বিশ্লেষণ' : 'Wicket Analysis'}
        >
          <motion.div
            initial={{ scale: 0.94, y: 18, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.95, y: 14, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-slate-900 border border-rose-500/30 shadow-[0_25px_70px_rgba(0,0,0,0.65)] text-slate-100"
          >
            {/* Header */}
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-4 sm:px-6 py-4 bg-slate-900/95 backdrop-blur-md border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-rose-400 shrink-0">
                  <BarChart3 size={18} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-black tracking-tight text-white truncate">
                    {lang === 'bn' ? 'উইকেট বিশ্লেষণ (Wicket Analysis)' : 'Wicket Type Breakdown'}
                  </h2>
                  <p className="text-[11px] font-medium text-slate-400 truncate">
                    {match.team1} vs {match.team2}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-5">
              {/* Team Scope Filter */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-slate-950 p-1 border border-white/10">
                  {[
                    { id: 'all' as const, label: lang === 'bn' ? 'উভয় দল' : 'All Innings' },
                    { id: 'team1' as const, label: t1Short },
                    { id: 'team2' as const, label: t2Short }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setScope(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                        scope === tab.id
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3 font-mono tabular-nums text-xs">
                  <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-white/10">
                    <span className="text-slate-400 mr-1.5 font-sans">
                      {lang === 'bn' ? 'মোট উইকেট:' : 'Total Wickets:'}
                    </span>
                    <span className="font-black text-rose-400 text-sm">{totalWickets}</span>
                  </div>
                  {topMode && (
                    <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-white/10 hidden sm:block">
                      <span className="text-slate-400 mr-1.5 font-sans">
                        {lang === 'bn' ? 'সর্বোচ্চ ধরন:' : 'Top Mode:'}
                      </span>
                      <span className="font-black text-amber-300">
                        {topMode.label} ({topMode.count})
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Bar Chart */}
              {rows.length === 0 ? (
                <div className="h-64 min-h-[256px] rounded-2xl bg-slate-950/70 border border-white/10 flex flex-col items-center justify-center gap-2 text-center p-6">
                  <ShieldAlert size={28} className="text-slate-500" />
                  <p className="text-sm font-bold text-slate-300">
                    {lang === 'bn'
                      ? 'এই ম্যাচে এখনও কোনো উইকেটের পতন ঘটেনি'
                      : 'No wickets recorded yet in this selection'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {lang === 'bn'
                      ? 'উইকেট পড়লে ক্যাচ, বোল্ড, এলবিডব্লিউ, রান আউট ইত্যাদি এখানে দেখাবে।'
                      : 'Caught, Bowled, LBW, Run Out, and other dismissals will appear here automatically.'}
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl bg-slate-950/80 border border-white/10 p-3 sm:p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      {lang === 'bn' ? 'আউটের ধরন অনুযায়ী সংখ্যা' : 'Dismissals by Type'}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {rows.length} {lang === 'bn' ? 'ধরন' : 'types'}
                    </span>
                  </div>
                  <div className="w-full h-64 min-h-[256px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <BarChart
                        data={rows}
                        margin={{ top: 10, right: 14, left: -12, bottom: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: '#cbd5e1', fontSize: 11, fontWeight: 700 }}
                          axisLine={{ stroke: 'rgba(148,163,184,0.25)' }}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fill: '#94a3b8', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                          contentStyle={{
                            backgroundColor: '#020617',
                            border: '1px solid rgba(244,63,94,0.4)',
                            borderRadius: '12px',
                            fontSize: '12px',
                            color: '#f8fafc'
                          }}
                          formatter={(value: any, _name: any, entry: any) => {
                            const pct = entry?.payload?.percentage ?? 0;
                            return [
                              `${value} ${lang === 'bn' ? 'উইকেট' : 'wickets'} (${pct}%)`,
                              entry?.payload?.label || ''
                            ];
                          }}
                        />
                        <Bar dataKey="count" radius={[8, 8, 0, 0]} maxBarSize={48}>
                          {rows.map((entry) => (
                            <Cell key={entry.category} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Quick Legend Breakdown Chips */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-white/10">
                    {rows.map((r) => (
                      <div
                        key={r.category}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-slate-900 border border-white/5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: r.color }}
                          />
                          <span className="font-bold text-slate-200 truncate">{r.label}</span>
                        </div>
                        <span className="font-mono font-black text-white tabular-nums ml-2">
                          {r.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Individual Dismissals Log */}
              {dismissals.length > 0 && (
                <div className="rounded-2xl bg-slate-950/60 border border-white/10 overflow-hidden">
                  <div className="px-4 py-2.5 bg-white/[0.03] border-b border-white/10 flex items-center gap-2">
                    <TrendingDown size={14} className="text-rose-400" />
                    <span className="text-xs font-black uppercase tracking-wider text-slate-300">
                      {lang === 'bn' ? 'আউট হওয়া ব্যাটসম্যান তালিকা' : 'Dismissed Batters Breakdown'}
                    </span>
                  </div>
                  <div className="max-h-52 overflow-y-auto divide-y divide-white/5">
                    {dismissals.map((d, idx) => {
                      const meta = WICKET_CATEGORY_META[d.category];
                      return (
                        <div
                          key={`${d.teamName}-${d.batterName}-${idx}`}
                          className="px-4 py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">{d.batterName}</div>
                            <div className="text-[11px] text-slate-400 whitespace-normal break-words">
                              {d.teamName} • {d.rawText}
                            </div>
                          </div>
                          <span
                            className="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase shrink-0 border"
                            style={{
                              color: meta.color,
                              borderColor: `${meta.color}55`,
                              backgroundColor: `${meta.color}1A`
                            }}
                          >
                            {lang === 'bn' ? meta.bn : meta.en}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
