import React, { useMemo, useState } from 'react';
import { X, Trophy, Award, Target, User } from 'lucide-react';
import { MatchState, TournamentFolder } from '../types';

interface TournamentPointsModalProps {
  isOpen: boolean;
  onClose: () => void;
  matches: MatchState[];
  tournaments: TournamentFolder[];
  lang: 'bn' | 'en';
  onSelectPlayer?: (playerName: string, teamName?: string) => void;
}

interface CricketStandingRow {
  team: string;
  played: number;
  won: number;
  lost: number;
  noResult: number;
  points: number;
  runsFor: number;
  oversFaced: number;
  runsAgainst: number;
  oversBowled: number;
  nrr: number;
}

function parseScoreString(raw?: string | number): { runs: number; wickets: number } | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const m = String(raw).trim().match(/^(\d+)\s*(?:\/\s*(\d+))?/);
  if (!m) return null;
  return {
    runs: parseInt(m[1], 10) || 0,
    wickets: m[2] !== undefined ? parseInt(m[2], 10) || 0 : 0
  };
}

export const TournamentPointsModal: React.FC<TournamentPointsModalProps> = ({
  isOpen,
  onClose,
  matches,
  tournaments,
  lang,
  onSelectPlayer
}) => {
  const [selectedFolderId, setSelectedFolderId] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'standings' | 'leaders'>('standings');

  const selectedFolder = useMemo(
    () => tournaments.find((tf) => tf.id === selectedFolderId) || null,
    [tournaments, selectedFolderId]
  );

  const scopedMatches = useMemo(() => {
    const cricketMatches = matches.filter((m) => m.sport !== 'football');
    if (!selectedFolder || selectedFolder.teams.length === 0) return cricketMatches;
    const teamSet = new Set(selectedFolder.teams.map((t) => t.trim().toLowerCase()));
    return cricketMatches.filter(
      (m) =>
        teamSet.has((m.team1 || '').trim().toLowerCase()) ||
        teamSet.has((m.team2 || '').trim().toLowerCase())
    );
  }, [matches, selectedFolder]);

  const standings = useMemo(() => {
    const map = new Map<string, CricketStandingRow>();
    const getOrCreate = (teamName: string) => {
      const clean = teamName.trim();
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          team: clean,
          played: 0,
          won: 0,
          lost: 0,
          noResult: 0,
          points: 0,
          runsFor: 0,
          oversFaced: 0,
          runsAgainst: 0,
          oversBowled: 0,
          nrr: 0
        });
      }
      return map.get(key)!;
    };

    if (selectedFolder) {
      selectedFolder.teams.forEach((tn) => {
        if (tn.trim()) getOrCreate(tn);
      });
    }

    scopedMatches.forEach((m) => {
      const t1 = (m.team1 || '').trim();
      const t2 = (m.team2 || '').trim();
      if (!t1 || !t2 || m.isUpcoming) return;

      const bpo = m.format === '100' ? 5 : 6;
      const maxOv = m.maxOvers || 20;

      const p1 = parseScoreString(m.team1Score);
      const p2 = parseScoreString(m.team2Score);
      const t2Batting = (m.battingTeam || '').trim().toLowerCase() === t2.toLowerCase();

      const t1Runs = p1 ? p1.runs : !t2Batting ? m.score : m.target ? Math.max(0, m.target - 1) : 0;
      const t2Runs = p2 ? p2.runs : t2Batting ? m.score : 0;
      const t1Wkts = p1 ? p1.wickets : !t2Batting ? m.wickets : 0;
      const t2Wkts = p2 ? p2.wickets : t2Batting ? m.wickets : 0;

      // Skip matches with 0-0 score unless marked finished
      if (!m.isFinished && t1Runs === 0 && t2Runs === 0) return;

      const r1 = getOrCreate(t1);
      const r2 = getOrCreate(t2);

      const curOvers = (m.balls && m.balls > 0) ? (m.balls / bpo) : (m.isFinished ? maxOv : 0);
      const t1Overs = t1Wkts >= (m.maxWickets || 10) ? maxOv : !t2Batting ? Math.min(maxOv, curOvers) : maxOv;
      const t2Overs = t2Wkts >= (m.maxWickets || 10) ? maxOv : t2Batting ? Math.min(maxOv, curOvers) : maxOv;

      r1.played += 1;
      r2.played += 1;
      r1.runsFor += t1Runs;
      r1.oversFaced += t1Overs;
      r1.runsAgainst += t2Runs;
      r1.oversBowled += t2Overs;

      r2.runsFor += t2Runs;
      r2.oversFaced += t2Overs;
      r2.runsAgainst += t1Runs;
      r2.oversBowled += t1Overs;

      if (t1Runs > t2Runs) {
        r1.won += 1;
        r1.points += 2;
        r2.lost += 1;
      } else if (t2Runs > t1Runs) {
        r2.won += 1;
        r2.points += 2;
        r1.lost += 1;
      } else {
        r1.noResult += 1;
        r2.noResult += 1;
        r1.points += 1;
        r2.points += 1;
      }
    });

    const rows = Array.from(map.values()).map((row) => {
      const forRate = row.oversFaced > 0 ? row.runsFor / row.oversFaced : 0;
      const agRate = row.oversBowled > 0 ? row.runsAgainst / row.oversBowled : 0;
      return {
        ...row,
        nrr: row.oversFaced > 0 && row.oversBowled > 0 ? Number((forRate - agRate).toFixed(3)) : 0
      };
    });

    rows.sort((a, b) => b.points - a.points || b.nrr - a.nrr || b.won - a.won);
    return rows;
  }, [scopedMatches, selectedFolder]);

  const leaders = useMemo(() => {
    const batters = new Map<string, { name: string; team: string; runs: number; balls: number; innings: number }>();
    const bowlers = new Map<string, { name: string; team: string; wickets: number; runs: number }>();

    scopedMatches.forEach((m) => {
      const t1 = m.team1 || 'Team 1';
      const t2 = m.team2 || 'Team 2';
      const batPools: Array<[typeof m.team1BattingStats, string]> = [
        [m.team1BattingStats, t1],
        [m.team2BattingStats, t2],
        [m.battingStats, m.battingTeam || t1]
      ];
      const seenInMatchBat = new Set<string>();
      batPools.forEach(([pool, teamLabel]) => {
        if (!Array.isArray(pool)) return;
        pool.forEach((p) => {
          const clean = (p.name || '').trim();
          if (!clean || p.yetToBat || (p.runs === 0 && p.balls === 0)) return;
          const k = clean.toLowerCase();
          if (seenInMatchBat.has(k)) return;
          seenInMatchBat.add(k);
          const cur = batters.get(k) || { name: clean, team: teamLabel, runs: 0, balls: 0, innings: 0 };
          cur.runs += p.runs || 0;
          cur.balls += p.balls || 0;
          cur.innings += 1;
          batters.set(k, cur);
        });
      });

      const bowlPools: Array<[typeof m.team1BowlingStats, string]> = [
        [m.team1BowlingStats, t2],
        [m.team2BowlingStats, t1]
      ];
      const seenInMatchBowl = new Set<string>();
      bowlPools.forEach(([pool, teamLabel]) => {
        if (!Array.isArray(pool)) return;
        pool.forEach((bw) => {
          const clean = (bw.name || '').trim();
          if (!clean) return;
          const k = clean.toLowerCase();
          if (seenInMatchBowl.has(k)) return;
          seenInMatchBowl.add(k);
          const cur = bowlers.get(k) || { name: clean, team: teamLabel, wickets: 0, runs: 0 };
          cur.wickets += bw.wickets || 0;
          cur.runs += bw.runs || 0;
          bowlers.set(k, cur);
        });
      });
    });

    return {
      topRunScorers: Array.from(batters.values()).sort((a, b) => b.runs - a.runs).slice(0, 6),
      topWicketTakers: Array.from(bowlers.values()).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 6)
    };
  }, [scopedMatches]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 bg-slate-900 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Trophy size={18} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                {lang === 'bn' ? 'টুর্নামেন্ট পয়েন্ট টেবিল ও NRR' : 'Tournament Points Table & NRR'}
              </h3>
              <p className="text-xs text-slate-400">
                {scopedMatches.length} {lang === 'bn' ? 'টি ম্যাচ থেকে স্বয়ংক্রিয় হিসাব' : 'matches analyzed'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedFolderId}
              onChange={(e) => setSelectedFolderId(e.target.value)}
              className="h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-200 font-medium"
            >
              <option value="all">{lang === 'bn' ? 'সকল ম্যাচ (All)' : 'All Matches'}</option>
              {tournaments.map((tf) => (
                <option key={tf.id} value={tf.id}>
                  {tf.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Segmented Tabs */}
        <div className="px-5 pt-3 flex items-center gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('standings')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              activeTab === 'standings'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
            }`}
          >
            {lang === 'bn' ? 'পয়েন্ট টেবিল ও NRR' : 'Points & NRR Table'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('leaders')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              activeTab === 'leaders'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
            }`}
          >
            {lang === 'bn' ? 'সর্বোচ্চ রান ও উইকেট' : 'Top Run & Wicket Leaders'}
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1">
          {activeTab === 'standings' ? (
            standings.length === 0 ? (
              <div className="text-center py-10 text-sm text-slate-400">
                {lang === 'bn' ? 'পয়েন্ট টেবিল দেখানোর মতো ম্যাচ ডাটা নেই।' : 'No match results available yet to compute standings.'}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-900 text-slate-400 border-b border-slate-800">
                      <th className="py-2.5 pl-3 pr-2 font-semibold">#</th>
                      <th className="py-2.5 px-2 font-semibold">{lang === 'bn' ? 'দল' : 'Team'}</th>
                      <th className="py-2.5 px-2 text-center font-semibold">M</th>
                      <th className="py-2.5 px-2 text-center font-semibold">W</th>
                      <th className="py-2.5 px-2 text-center font-semibold">L</th>
                      <th className="py-2.5 px-2 text-center font-semibold">T/NR</th>
                      <th className="py-2.5 px-2 text-right font-semibold">NRR</th>
                      <th className="py-2.5 pl-2 pr-3 text-right font-semibold">Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
                    {standings.map((row, idx) => (
                      <tr key={row.team} className="hover:bg-slate-900/70">
                        <td className="py-2.5 pl-3 pr-2 text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-2 font-sans font-semibold text-slate-100">{row.team}</td>
                        <td className="py-2.5 px-2 text-center text-slate-300">{row.played}</td>
                        <td className="py-2.5 px-2 text-center text-emerald-400 font-bold">{row.won}</td>
                        <td className="py-2.5 px-2 text-center text-rose-400">{row.lost}</td>
                        <td className="py-2.5 px-2 text-center text-slate-400">{row.noResult}</td>
                        <td className={`py-2.5 px-2 text-right ${row.nrr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {row.nrr >= 0 ? `+${row.nrr.toFixed(3)}` : row.nrr.toFixed(3)}
                        </td>
                        <td className="py-2.5 pl-2 pr-3 text-right font-bold text-amber-400">{row.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Top Run Scorers */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                  <Award size={14} />
                  <span>{lang === 'bn' ? 'সর্বোচ্চ রান সংগ্রাহক (Orange Cap)' : 'Top Run Scorers'}</span>
                </div>
                {leaders.topRunScorers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    {lang === 'bn' ? 'এখনো কোনো ব্যাটিং পরিসংখ্যান নেই' : 'No batting figures recorded yet'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-800">
                    {leaders.topRunScorers.map((b, i) => (
                      <button
                        key={b.name}
                        type="button"
                        onClick={() => onSelectPlayer?.(b.name, b.team)}
                        className="w-full py-2 flex items-center justify-between text-xs hover:bg-slate-800/50 px-1.5 rounded cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-slate-500 w-4">{i + 1}.</span>
                          <User size={12} className="text-amber-400 shrink-0" />
                          <div className="truncate">
                            <span className="font-semibold text-white">{b.name}</span>
                            <span className="text-slate-400 ml-1.5">({b.team})</span>
                          </div>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-emerald-400 shrink-0">
                          {b.runs} <span className="text-slate-400 font-normal">({b.balls}b)</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Top Wicket Takers */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-purple-400 flex items-center gap-1.5">
                  <Target size={14} />
                  <span>{lang === 'bn' ? 'সর্বোচ্চ উইকেট শিকারি (Purple Cap)' : 'Top Wicket Takers'}</span>
                </div>
                {leaders.topWicketTakers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    {lang === 'bn' ? 'এখনো কোনো বোলিং পরিসংখ্যান নেই' : 'No bowling figures recorded yet'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-800">
                    {leaders.topWicketTakers.map((bw, i) => (
                      <button
                        key={bw.name}
                        type="button"
                        onClick={() => onSelectPlayer?.(bw.name, bw.team)}
                        className="w-full py-2 flex items-center justify-between text-xs hover:bg-slate-800/50 px-1.5 rounded cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-slate-500 w-4">{i + 1}.</span>
                          <User size={12} className="text-purple-400 shrink-0" />
                          <div className="truncate">
                            <span className="font-semibold text-white">{bw.name}</span>
                            <span className="text-slate-400 ml-1.5">({bw.team})</span>
                          </div>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-cyan-400 shrink-0">
                          {bw.wickets} W <span className="text-slate-400 font-normal">({bw.runs}R)</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
