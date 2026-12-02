import React, { useMemo, useState, useEffect } from 'react';
import { X, CloudRain, Calculator, Users, Flame, RotateCcw } from 'lucide-react';
import { MatchState } from '../types';

interface DlsCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  match: MatchState;
  lang: 'bn' | 'en';
  onApplyRevisedTarget?: (newTarget: number) => void;
}

// ICC-inspired exponential resource curve Z(u, w) = Z0(w) * (1 - exp(-b(w) * u))
// Gives exact percentage of innings resources remaining given overs left `u` (scaled to 50-over equivalent) and wickets lost `w`.
const Z0_BY_WICKETS = [1.0, 0.961, 0.902, 0.828, 0.735, 0.625, 0.498, 0.362, 0.228, 0.108, 0.0];
const B_BY_WICKETS = [0.036, 0.041, 0.047, 0.055, 0.066, 0.081, 0.104, 0.141, 0.205, 0.35, 1.0];

function computeDlsResourceRemainingPct(oversRemaining: number, wicketsLost: number, formatOvers: number): number {
  const safeWickets = Math.max(0, Math.min(10, Math.floor(wicketsLost)));
  if (safeWickets >= 10 || oversRemaining <= 0) return 0;

  const baseMaxOvers = Math.max(5, formatOvers || 20);
  // Scale format overs smoothly to 50-over equivalent curve + compute at format start
  const scaledTotal = 50;
  const maxFraction = 1 - Math.exp(-B_BY_WICKETS[0] * scaledTotal);
  const ratio = Math.min(1, Math.max(0, oversRemaining / baseMaxOvers));
  const uScaled = ratio * scaledTotal;

  const rawCurve = Z0_BY_WICKETS[safeWickets] * (1 - Math.exp(-B_BY_WICKETS[safeWickets] * uScaled));
  const fullCurve = Z0_BY_WICKETS[0] * maxFraction;
  if (fullCurve <= 0) return 0;
  return Math.max(0, Math.min(100, (rawCurve / fullCurve) * 100));
}

export const DlsCalculatorModal: React.FC<DlsCalculatorModalProps> = ({
  isOpen,
  onClose,
  match,
  lang,
  onApplyRevisedTarget
}) => {
  const bpo = match.format === '100' ? 5 : 6;
  const defaultOvers = match.maxOvers || 20;
  const ballsPlayed = match.balls || 0;
  const oversPlayedDecimal = ballsPlayed / bpo;

  const inferredTeam1Score =
    match.target && match.target > 1
      ? match.target - 1
      : parseInt(String(match.firstInningsScore || match.team1Score || '').split('/')[0], 10) || match.score || 160;

  const [team1Score, setTeam1Score] = useState<number>(inferredTeam1Score);
  const [team1MaxOvers, setTeam1MaxOvers] = useState<number>(defaultOvers);
  const [team2MaxOvers, setTeam2MaxOvers] = useState<number>(defaultOvers);
  const [team2OversBowled, setTeam2OversBowled] = useState<number>(Number(oversPlayedDecimal.toFixed(1)));
  const [team2WicketsLost, setTeam2WicketsLost] = useState<number>(match.wickets || 0);
  const [team2CurrentScore, setTeam2CurrentScore] = useState<number>(match.score || 0);

  useEffect(() => {
    if (!isOpen) return;
    setTeam1Score(inferredTeam1Score);
    setTeam1MaxOvers(defaultOvers);
    setTeam2MaxOvers(defaultOvers);
    setTeam2OversBowled(Number((ballsPlayed / bpo).toFixed(1)));
    setTeam2WicketsLost(match.wickets || 0);
    setTeam2CurrentScore(match.score || 0);
  }, [isOpen, match.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const dlsResult = useMemo(() => {
    const r1Total = computeDlsResourceRemainingPct(team1MaxOvers, 0, defaultOvers);
    const r2Start = computeDlsResourceRemainingPct(team2MaxOvers, 0, defaultOvers);
    const oversLeftNow = Math.max(0, team2MaxOvers - team2OversBowled);
    const r2RemainingNow = computeDlsResourceRemainingPct(oversLeftNow, team2WicketsLost, defaultOvers);
    const r2UsedPct = Math.max(0, r2Start - r2RemainingNow);

    // G50 benchmark scaled proportionally for T20/ODI
    const g50 = defaultOvers >= 45 ? 245 : defaultOvers >= 20 ? 168 : 95;

    let revisedTarget = team1Score + 1;
    if (r2Start < r1Total) {
      revisedTarget = Math.floor(team1Score * (r2Start / Math.max(1, r1Total))) + 1;
    } else if (r2Start > r1Total) {
      revisedTarget = Math.floor(team1Score + g50 * ((r2Start - r1Total) / 100)) + 1;
    }

    const parScore = Math.floor((revisedTarget - 1) * (r2UsedPct / Math.max(1, r2Start)));
    const diff = team2CurrentScore - parScore;

    return {
      r1Total: r1Total.toFixed(1),
      r2Start: r2Start.toFixed(1),
      r2UsedPct: r2UsedPct.toFixed(1),
      revisedTarget: Math.max(1, revisedTarget),
      parScore: Math.max(0, parScore),
      diff
    };
  }, [team1Score, team1MaxOvers, team2MaxOvers, team2OversBowled, team2WicketsLost, team2CurrentScore, defaultOvers]);

  // Compute Innings Phase Breakdown & Current Partnership from match state + history
  const matchInsights = useMemo(() => {
    const chrono = [...(match.history || [])].reverse();
    const maxOv = match.maxOvers || 20;
    const ppEndOver = maxOv <= 10 ? 3 : maxOv <= 20 ? 6 : 10;
    const deathStartOver = maxOv <= 10 ? 8 : maxOv <= 20 ? 16 : 41;

    const phases = {
      powerplay: { runs: 0, balls: 0, wickets: 0 },
      middle: { runs: 0, balls: 0, wickets: 0 },
      death: { runs: 0, balls: 0, wickets: 0 }
    };

    chrono.forEach((ev) => {
      const bNum = Math.max(1, ev.totalBallsAtEvent || ev.balls || 1);
      const ovIdx = Math.ceil(bNum / bpo);
      const bucket = ovIdx <= ppEndOver ? phases.powerplay : ovIdx >= deathStartOver ? phases.death : phases.middle;
      bucket.runs += ev.runs || 0;
      if (!ev.isWide && !ev.isNoBall) bucket.balls += 1;
      if (ev.isWicket) bucket.wickets += 1;
    });

    // Current unbroken partnership since last wicket
    let partRuns = 0;
    let partBalls = 0;
    for (const ev of match.history || []) {
      if (ev.isWicket) break;
      partRuns += ev.runs || 0;
      if (!ev.isWide && !ev.isNoBall) partBalls += 1;
    }

    const stats = match.battingStats || [];
    const b1 = typeof match.activeBatsman1Idx === 'number' ? stats[match.activeBatsman1Idx] : null;
    const b2 = typeof match.activeBatsman2Idx === 'number' ? stats[match.activeBatsman2Idx] : null;

    return { phases, partRuns, partBalls, b1, b2, ppEndOver, deathStartOver };
  }, [match.history, match.battingStats, match.activeBatsman1Idx, match.activeBatsman2Idx, match.maxOvers, bpo]);

  if (!isOpen) return null;

  const formatPhaseRR = (r: number, b: number) => (b > 0 ? ((r / b) * bpo).toFixed(2) : '0.00');

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-900/90">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <CloudRain size={18} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                {lang === 'bn' ? 'ডিএলএস (DLS) ক্যালকুলেটর ও ম্যাচ ইনসাইটস' : 'DLS Calculator & Match Insights'}
              </h3>
              <p className="text-xs text-slate-400">
                {match.team1} vs {match.team2} · {defaultOvers} {lang === 'bn' ? 'ওভার' : 'Overs'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5 overflow-y-auto">
          {/* Output KPI Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] font-medium text-slate-400">
                {lang === 'bn' ? 'সংশোধিত DLS টার্গেট' : 'Revised DLS Target'}
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-sky-400 mt-1">
                {dlsResult.revisedTarget}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                {lang === 'bn' ? `সম্পদ: ${dlsResult.r2Start}% বনাম ${dlsResult.r1Total}%` : `Res: ${dlsResult.r2Start}% vs ${dlsResult.r1Total}%`}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] font-medium text-slate-400">
                {lang === 'bn' ? 'বর্তমান DLS পার স্কোর' : 'Current DLS Par Score'}
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-400 mt-1">
                {dlsResult.parScore}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                {lang === 'bn' ? `ব্যবহৃত সম্পদ: ${dlsResult.r2UsedPct}%` : `Used: ${dlsResult.r2UsedPct}%`}
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] font-medium text-slate-400">
                {lang === 'bn' ? 'DLS অবস্থান' : 'DLS Margin'}
              </div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                  dlsResult.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {dlsResult.diff >= 0
                  ? (lang === 'bn' ? `+${dlsResult.diff} এগিয়ে` : `Ahead by ${dlsResult.diff}`)
                  : (lang === 'bn' ? `${Math.abs(dlsResult.diff)} পিছিয়ে` : `Behind by ${Math.abs(dlsResult.diff)}`)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {lang === 'bn' ? `স্কোর ${team2CurrentScore}/${team2WicketsLost}` : `Score ${team2CurrentScore}/${team2WicketsLost}`}
              </div>
            </div>
          </div>

          {/* Interactive DLS Inputs */}
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Calculator size={14} className="text-sky-400" />
                <span>{lang === 'bn' ? 'বৃষ্টি / ওভার কর্তন সিমুলেটর' : 'Rain Interruption & Over Simulator'}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setTeam1Score(inferredTeam1Score);
                  setTeam1MaxOvers(defaultOvers);
                  setTeam2MaxOvers(defaultOvers);
                  setTeam2OversBowled(Number((ballsPlayed / bpo).toFixed(1)));
                  setTeam2WicketsLost(match.wickets || 0);
                  setTeam2CurrentScore(match.score || 0);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={11} />
                <span>{lang === 'bn' ? 'ম্যাচ ডাটা নিন' : 'Sync Live'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-slate-400 block">{lang === 'bn' ? '১ম ইনিংস রান' : '1st Innings Score'}</span>
                <input
                  type="number"
                  min={0}
                  value={team1Score}
                  onChange={(e) => setTeam1Score(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 font-mono tabular-nums text-white"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-slate-400 block">{lang === 'bn' ? '১ম ইনিংস ওভার' : '1st Innings Overs'}</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={team1MaxOvers}
                  onChange={(e) => setTeam1MaxOvers(Math.max(1, Number(e.target.value) || 20))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 font-mono tabular-nums text-white"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-slate-400 block">{lang === 'bn' ? '২য় ইনিংস নির্ধারিত ওভার' : '2nd Inn. Max Overs'}</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={team2MaxOvers}
                  onChange={(e) => setTeam2MaxOvers(Math.max(1, Number(e.target.value) || 20))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 font-mono tabular-nums text-white"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-slate-400 block">{lang === 'bn' ? '২য় ইনিংস বর্তমান রান' : '2nd Inn. Score'}</span>
                <input
                  type="number"
                  min={0}
                  value={team2CurrentScore}
                  onChange={(e) => setTeam2CurrentScore(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 font-mono tabular-nums text-white"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-slate-400 block">{lang === 'bn' ? 'খেলা হয়েছে (ওভার)' : 'Overs Bowled'}</span>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  max={team2MaxOvers}
                  value={team2OversBowled}
                  onChange={(e) => setTeam2OversBowled(Math.max(0, Math.min(team2MaxOvers, Number(e.target.value) || 0)))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 font-mono tabular-nums text-white"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-slate-400 block">{lang === 'bn' ? 'পতন হওয়া উইকেট' : 'Wickets Lost'}</span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={team2WicketsLost}
                  onChange={(e) => setTeam2WicketsLost(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 font-mono tabular-nums text-white"
                />
              </label>
            </div>

            {onApplyRevisedTarget && (
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onApplyRevisedTarget(dlsResult.revisedTarget);
                    onClose();
                  }}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
                >
                  {lang === 'bn'
                    ? `ম্যাচে ${dlsResult.revisedTarget} টার্গেট সেট করুন`
                    : `Apply ${dlsResult.revisedTarget} as Match Target`}
                </button>
              </div>
            )}
          </div>

          {/* Live Batting Partnership & Phase Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                <Users size={14} />
                <span>{lang === 'bn' ? 'বর্তমান ব্যাটিং পার্টনারশিপ' : 'Current Partnership'}</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold font-mono tabular-nums text-white">{matchInsights.partRuns}</span>
                <span className="text-xs font-mono text-slate-400">
                  ({matchInsights.partBalls} {lang === 'bn' ? 'বল' : 'balls'})
                </span>
              </div>
              <div className="text-xs text-slate-400 flex items-center justify-between pt-1 border-t border-slate-800">
                <span className="truncate">{matchInsights.b1?.name || (lang === 'bn' ? 'ব্যাটার ১' : 'Batter 1')}: {matchInsights.b1?.runs ?? 0}({matchInsights.b1?.balls ?? 0})</span>
                <span className="truncate text-right">{matchInsights.b2?.name || (lang === 'bn' ? 'ব্যাটার ২' : 'Batter 2')}: {matchInsights.b2?.runs ?? 0}({matchInsights.b2?.balls ?? 0})</span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                <Flame size={14} />
                <span>{lang === 'bn' ? 'ইনিংস ফেজ অ্যানালাইসিস' : 'Innings Phase Breakdown'}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums text-xs">
                <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-400 font-sans">PP (1-{matchInsights.ppEndOver})</div>
                  <div className="font-bold text-white mt-0.5">{matchInsights.phases.powerplay.runs}/{matchInsights.phases.powerplay.wickets}</div>
                  <div className="text-[10px] text-emerald-400">RR {formatPhaseRR(matchInsights.phases.powerplay.runs, matchInsights.phases.powerplay.balls)}</div>
                </div>
                <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-400 font-sans">Mid</div>
                  <div className="font-bold text-white mt-0.5">{matchInsights.phases.middle.runs}/{matchInsights.phases.middle.wickets}</div>
                  <div className="text-[10px] text-sky-400">RR {formatPhaseRR(matchInsights.phases.middle.runs, matchInsights.phases.middle.balls)}</div>
                </div>
                <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-400 font-sans">Death ({matchInsights.deathStartOver}+)</div>
                  <div className="font-bold text-white mt-0.5">{matchInsights.phases.death.runs}/{matchInsights.phases.death.wickets}</div>
                  <div className="text-[10px] text-amber-400">RR {formatPhaseRR(matchInsights.phases.death.runs, matchInsights.phases.death.balls)}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
