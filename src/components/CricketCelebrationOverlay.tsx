import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Award, Crown, Film, Flame, Hand, ShieldAlert, Trophy, UserMinus, X } from 'lucide-react';
import { BallEvent, BowlerStats, MatchState, PlayerStats } from '../types';
import { BallNumberWordLogo } from './BallNumberWordLogo';
import { toBengaliDigits } from './MatchCountdown';
import { cn } from '@/lib/utils';

export type CelebrationType =
  | 'four'
  | 'six'
  | 'wicket'
  | 'hat_trick'
  | 'five_wickets'
  | 'ten_wickets'
  | 'milestone_runs'
  | 'goal'
  | 'red_card'
  | 'run'
  | 'dot'
  | 'extra'
  | 'over'
  | null;

export interface CelebrationState {
  type: CelebrationType;
  visible: boolean;
  showAnimation?: boolean;
  wicketType?: string;
  value?: number;
  extraType?: string;
  overData?: { runs: number; wickets: number; num: number };
  totalScore?: string;
  milestoneRuns?: number;
  milestoneScope?: 'player' | 'team';
  playerName?: string;
  teamName?: string;
  bowlerName?: string;
  subLabel?: string;
  eventKey?: string;
}

export function detectFootballCelebration(
  prev: MatchState,
  next: MatchState,
  lang: 'en' | 'bn'
): CelebrationState | null {
  if (!prev || !next || prev.id !== next.id) return null;
  if (next.sport !== 'football') return null;

  const p1 = prev.footballScore1 ?? 0;
  const p2 = prev.footballScore2 ?? 0;
  const n1 = next.footballScore1 ?? 0;
  const n2 = next.footballScore2 ?? 0;

  // Ignore undo/reset
  if (n1 < p1 || n2 < p2) return null;
  // Ignore massive cold hydration
  if (n1 - p1 > 2 || n2 - p2 > 2) return null;

  const team1Scored = n1 > p1;
  const team2Scored = n2 > p2;
  const prevCards = Array.isArray(prev.footballCards) ? prev.footballCards : [];
  const nextCards = Array.isArray(next.footballCards) ? next.footballCards : [];

  if (team1Scored || team2Scored) {
    const scoringTeam = team1Scored ? (next.team1 || 'Home') : (next.team2 || 'Away');
    const goals = Array.isArray(next.footballGoals) ? next.footballGoals : [];
    const latestGoal = goals.length > (prev.footballGoals?.length || 0) ? goals[goals.length - 1] : undefined;
    const scorerText = latestGoal?.player
      ? `${latestGoal.player}${latestGoal.minute ? ` (${latestGoal.minute})` : ''}`
      : undefined;
    const scoreSummary = `${next.team1 || 'T1'} ${n1} - ${n2} ${next.team2 || 'T2'}`;

    return {
      type: 'goal',
      visible: true,
      showAnimation: true,
      teamName: scoringTeam,
      playerName: scorerText,
      totalScore: scoreSummary,
      subLabel: scorerText
        ? `${scoringTeam} · ${scorerText} · ${n1}-${n2}`
        : lang === 'bn'
          ? `${scoringTeam} গোল করেছে · ${n1}-${n2}`
          : `${scoringTeam} scores! · ${n1}-${n2}`,
      eventKey: `goal-${next.id}-${n1}-${n2}-${goals.length}`
    };
  }

  if (nextCards.length > prevCards.length) {
    const newestCard = nextCards[nextCards.length - 1];
    if (newestCard?.type === 'red') {
      const cardTeam = newestCard.team === 'team2' ? (next.team2 || 'Away') : (next.team1 || 'Home');
      return {
        type: 'red_card',
        visible: true,
        showAnimation: true,
        teamName: cardTeam,
        playerName: newestCard.player,
        totalScore: `${next.team1 || 'T1'} ${n1} - ${n2} ${next.team2 || 'T2'}`,
        subLabel: `${newestCard.player} (${cardTeam}) · ${newestCard.minute || ''}`.trim(),
        eventKey: `rc-${next.id}-${nextCards.length}`
      };
    }
  }

  return null;
}

function normalizeName(name?: string | null): string {
  return String(name || '')
    .replace(/\*+$/, '')
    .trim()
    .toLowerCase();
}

function isNonHatTrickWicketType(wt?: string): boolean {
  if (!wt) return false;
  const low = wt.toLowerCase().trim();
  return (
    low.includes('run out') ||
    low.includes('runout') ||
    low.includes('run_out') ||
    low.includes('রান আউট') ||
    low.includes('retired') ||
    low.includes('রিটায়ার্ড') ||
    low === 'ro' ||
    low === 'r' ||
    low === 'ret'
  );
}

function isWicketTokenEligibleForHatTrick(token: string): 'wicket' | 'ignore' | 'break' {
  const s = String(token || '').trim();
  if (!s || s === '|') return 'ignore';
  const low = s.toLowerCase();

  // Pure wide without wicket does not count as a legal ball that breaks a hat-trick
  if (/^(?:wd|wide)(?:\+\d+)?$/i.test(low)) return 'ignore';

  // Run out / retired out do not count toward hat-trick
  if (/^(?:ro|r|ret)(?:\+\d+)?$/i.test(low) || isNonHatTrickWicketType(low)) {
    return 'break';
  }

  // Wicket notations: W, C, B, LBW, ST, HW, C&B, WD+W, NB+W, Caught, Bowled, Stumped, etc.
  if (
    /^(?:w|c|b|lbw|st|hw|c&b|wd\+w|nb\+w|wkt|wicket|wickets|caught|bowled|stumped|hit\s*wicket|caught\s*&\s*bowled|out)(?:\+\d+)?$/i.test(
      low
    )
  ) {
    return 'wicket';
  }

  return 'break';
}

export function countConsecutiveWicketsFromMatch(m: MatchState): number {
  const history = Array.isArray(m.history) ? m.history : [];
  let historyCount = 0;
  let historyStoppedOnNonWicket = false;

  if (history.length > 0 && history[0]?.type !== 'bulk_over') {
    for (const ev of history) {
      if (!ev || ev.type === 'bulk_over') break;
      if (ev.isWicket) {
        if (isNonHatTrickWicketType(ev.wicketType)) {
          historyStoppedOnNonWicket = true;
          break;
        }
        historyCount++;
        continue;
      }
      // Non-wicket wide does not break consecutive legal deliveries
      if (ev.isWide) continue;
      historyStoppedOnNonWicket = true;
      break;
    }
  }

  let recentCount = 0;
  const recentBalls = Array.isArray(m.liveRecentBalls) ? m.liveRecentBalls : [];
  if (recentBalls.length > 0) {
    for (let i = recentBalls.length - 1; i >= 0; i--) {
      const verdict = isWicketTokenEligibleForHatTrick(recentBalls[i]);
      if (verdict === 'wicket') {
        recentCount++;
      } else if (verdict === 'ignore') {
        continue;
      } else {
        break;
      }
    }
  }

  if (historyStoppedOnNonWicket && historyCount === 0) {
    return 0;
  }

  return Math.max(historyCount, recentCount);
}

function getActiveBattingList(m: MatchState): PlayerStats[] {
  if (Array.isArray(m.battingStats) && m.battingStats.length > 0) {
    return m.battingStats;
  }
  const t1 = (m.team1 || '').toLowerCase();
  const t2 = (m.team2 || '').toLowerCase();
  const bat = (m.battingTeam || '').toLowerCase();
  const isT2 = Boolean(bat && t2 && bat === t2 && bat !== t1);
  if (isT2 && Array.isArray(m.team2BattingStats) && m.team2BattingStats.length > 0) {
    return m.team2BattingStats;
  }
  if (!isT2 && Array.isArray(m.team1BattingStats) && m.team1BattingStats.length > 0) {
    return m.team1BattingStats;
  }
  return [];
}

function getAllBowlersList(m: MatchState): BowlerStats[] {
  const list: BowlerStats[] = [];
  if (m.liveBowlerStats && m.liveBowlerStats.name) {
    list.push(m.liveBowlerStats);
  }
  if (Array.isArray(m.team1BowlingStats)) list.push(...m.team1BowlingStats);
  if (Array.isArray(m.team2BowlingStats)) list.push(...m.team2BowlingStats);
  return list;
}

function formatLiveScoreSummary(m: MatchState): string {
  const bpo = m.format === '100' ? 5 : 6;
  const ov = `${Math.floor((m.balls || 0) / bpo)}.${(m.balls || 0) % bpo}`;
  return `${m.score || 0}/${m.wickets || 0} (${ov})`;
}

export function detectCricketCelebration(
  prev: MatchState,
  next: MatchState,
  lang: 'en' | 'bn'
): CelebrationState | null {
  if (!prev || !next || prev.id !== next.id) return null;
  if (next.sport === 'football') return null;

  const prevScore = prev.score || 0;
  const nextScore = next.score || 0;
  const prevWkts = prev.wickets || 0;
  const nextWkts = next.wickets || 0;
  const prevBalls = prev.balls || 0;
  const nextBalls = next.balls || 0;
  const prevHistoryLen = prev.history?.length || 0;
  const nextHistoryLen = next.history?.length || 0;

  // Ignore undo, reset, or innings loop-over
  if (
    nextScore < prevScore ||
    nextWkts < prevWkts ||
    nextBalls < prevBalls ||
    nextHistoryLen < prevHistoryLen
  ) {
    return null;
  }

  // Guard against initial cold hydration / massive live-sync catch-up jump
  const isColdHydrationJump =
    prevBalls === 0 &&
    prevScore === 0 &&
    prevWkts === 0 &&
    (nextBalls > 3 || nextScore > 16 || nextWkts > 1);
  const isLiveFeedPollJump =
    prev.lastSyncedAt !== next.lastSyncedAt &&
    (nextScore - prevScore > 18 || nextBalls - prevBalls > 6 || nextWkts - prevWkts > 1);

  if (isColdHydrationJump || isLiveFeedPollJump) {
    return null;
  }

  const battingTeamName = next.battingTeam || next.team1 || (lang === 'bn' ? 'ব্যাটিং দল' : 'Batting Team');
  const scoreSummary = formatLiveScoreSummary(next);
  const newestEvent: BallEvent | undefined =
    nextHistoryLen > prevHistoryLen ? next.history?.[0] : undefined;

  const scoreDelta = nextScore - prevScore;
  const wktDelta = nextWkts - prevWkts;

  const latestRecentToken = (() => {
    const prevRec = prev.liveRecentBalls || [];
    const nextRec = next.liveRecentBalls || [];
    if (nextRec.length > prevRec.length) {
      return nextRec[nextRec.length - 1];
    }
    if (nextRec.length > 0 && (scoreDelta > 0 || wktDelta > 0 || nextBalls > prevBalls)) {
      const candidate = nextRec[nextRec.length - 1];
      const prevCandidate = prevRec[prevRec.length - 1];
      if (candidate !== prevCandidate || scoreDelta > 0 || wktDelta > 0) {
        return candidate;
      }
    }
    return undefined;
  })();

  const isFourEvent = Boolean(
    newestEvent
      ? !newestEvent.isWide &&
          (newestEvent.runsOnly === 4 ||
            (!newestEvent.isNoBall && !newestEvent.isBye && !newestEvent.isLegBye && newestEvent.runs === 4))
      : scoreDelta === 4 || (latestRecentToken && /^(?:NB\+)?4$/i.test(latestRecentToken.trim()))
  );

  const isSixEvent = Boolean(
    newestEvent
      ? !newestEvent.isWide &&
          (newestEvent.runsOnly === 6 ||
            (!newestEvent.isNoBall && !newestEvent.isBye && !newestEvent.isLegBye && newestEvent.runs === 6))
      : scoreDelta === 6 || (latestRecentToken && /^(?:NB\+)?6$/i.test(latestRecentToken.trim()))
  );

  const isWicketEvent = Boolean(
    wktDelta > 0 || (newestEvent && newestEvent.isWicket)
  );

  const resolvedWicketType = (() => {
    if (!isWicketEvent) return undefined;
    if (newestEvent?.wicketType) return newestEvent.wicketType;
    const tok = String(latestRecentToken || next.liveBallEvent || '').trim().toUpperCase();
    if (tok.startsWith('LBW')) return lang === 'bn' ? 'এলবিডব্লিউ (LBW)' : 'LBW';
    if (tok === 'C' || tok.startsWith('C+')) return lang === 'bn' ? 'ক্যাচ আউট' : 'Caught';
    if (tok === 'B' || tok.startsWith('B+')) return lang === 'bn' ? 'বোল্ড' : 'Bowled';
    if (tok === 'R' || tok.startsWith('R+') || tok === 'RO' || tok.startsWith('RO+')) {
      return lang === 'bn' ? 'রান আউট' : 'Run Out';
    }
    if (tok.startsWith('ST')) return lang === 'bn' ? 'স্টাম্পড' : 'Stumped';
    if (tok.startsWith('HW')) return lang === 'bn' ? 'হিট উইকেট' : 'Hit Wicket';
    if (tok.startsWith('RET')) return lang === 'bn' ? 'রিটায়ার্ড আউট' : 'Retired Out';
    return lang === 'bn' ? 'উইকেট' : 'Wicket';
  })();

  // Check Bowler 5-Wicket Haul & 10-Wicket Haul
  const prevBowlers = getAllBowlersList(prev);
  const nextBowlers = getAllBowlersList(next);
  let bowlerTenWicketsName: string | undefined;
  let bowlerFiveWicketsName: string | undefined;

  for (const nb of nextBowlers) {
    const key = normalizeName(nb.name);
    if (!key) continue;
    const pb = prevBowlers.find(b => normalizeName(b.name) === key);
    const prevBwWkts = pb ? (pb.wickets || 0) : 0;
    const nextBwWkts = nb.wickets || 0;
    if (prevBwWkts < 10 && nextBwWkts >= 10) {
      bowlerTenWicketsName = nb.name;
    } else if (prevBwWkts < 5 && nextBwWkts >= 5) {
      bowlerFiveWicketsName = nb.name;
    }
  }

  const activeBowlerName =
    next.liveBowlerStats?.name || next.liveBowler || bowlerTenWicketsName || bowlerFiveWicketsName;

  // 1. PRIORITY 1: 10 WICKETS (Team All-Out or Bowler 10-for)
  if ((prevWkts < 10 && nextWkts >= 10) || bowlerTenWicketsName) {
    return {
      type: 'ten_wickets',
      visible: true,
      showAnimation: true,
      wicketType: resolvedWicketType,
      bowlerName: bowlerTenWicketsName || activeBowlerName,
      teamName: battingTeamName,
      totalScore: scoreSummary,
      subLabel: bowlerTenWicketsName
        ? lang === 'bn'
          ? `${bowlerTenWicketsName} · ১০ উইকেট`
          : `${bowlerTenWicketsName} · 10-Wicket Haul`
        : lang === 'bn'
          ? `${battingTeamName} অল-আউট · ${scoreSummary}`
          : `${battingTeamName} All Out · ${scoreSummary}`,
      eventKey: `10w-${next.id}-${nextWkts}-${nextBalls}`
    };
  }

  // 2. PRIORITY 2: HAT-TRICK (3 wickets in 3 consecutive balls)
  const prevConsec = countConsecutiveWicketsFromMatch(prev);
  const nextConsec = countConsecutiveWicketsFromMatch(next);
  if (
    isWicketEvent &&
    nextConsec >= 3 &&
    nextConsec > prevConsec &&
    (nextConsec === 3 || nextConsec % 3 === 0)
  ) {
    return {
      type: 'hat_trick',
      visible: true,
      showAnimation: true,
      wicketType: resolvedWicketType,
      bowlerName: activeBowlerName,
      teamName: battingTeamName,
      totalScore: scoreSummary,
      subLabel: activeBowlerName
        ? lang === 'bn'
          ? `${activeBowlerName} · টানা ৩ বলে ৩ উইকেট`
          : `${activeBowlerName} · 3 Wickets in 3 Balls`
        : lang === 'bn'
          ? `টানা ৩ বলে ৩ উইকেট · ${scoreSummary}`
          : `3 Wickets in 3 Balls · ${scoreSummary}`,
      eventKey: `ht-${next.id}-${nextWkts}-${nextBalls}`
    };
  }

  // 3. PRIORITY 3: 5 WICKETS (Bowler 5-for OR Team 5th Wicket)
  if (bowlerFiveWicketsName || (prevWkts < 5 && nextWkts >= 5)) {
    return {
      type: 'five_wickets',
      visible: true,
      showAnimation: true,
      wicketType: resolvedWicketType,
      bowlerName: bowlerFiveWicketsName || activeBowlerName,
      teamName: battingTeamName,
      totalScore: scoreSummary,
      subLabel: bowlerFiveWicketsName
        ? lang === 'bn'
          ? `${bowlerFiveWicketsName} · ৫ উইকেট অর্জন`
          : `${bowlerFiveWicketsName} · 5-Wicket Haul`
        : lang === 'bn'
          ? `${battingTeamName} · ৫ উইকেটের পতন (${scoreSummary})`
          : `${battingTeamName} · 5 Wickets Down (${scoreSummary})`,
      eventKey: `5w-${next.id}-${nextWkts}-${nextBalls}-${bowlerFiveWicketsName || 'team'}`
    };
  }

  // 4. PRIORITY 4: RUN MILESTONES (50, 100, 150, 200, 250, 300, 350...)
  const prevBatters = getActiveBattingList(prev);
  const nextBatters = getActiveBattingList(next);
  let bestPlayerMilestone: { milestone: number; player: PlayerStats } | null = null;

  nextBatters.forEach((nb, idx) => {
    const cleanNextName = normalizeName(nb.name);
    const sameIdxPrev = prevBatters[idx];
    const pb =
      sameIdxPrev && normalizeName(sameIdxPrev.name) === cleanNextName
        ? sameIdxPrev
        : prevBatters.find(p => normalizeName(p.name) === cleanNextName);
    const pRuns = pb ? pb.runs || 0 : 0;
    const nRuns = nb.runs || 0;
    if (nRuns > pRuns && nRuns >= 50) {
      const prevBucket = Math.floor(pRuns / 50);
      const nextBucket = Math.floor(nRuns / 50);
      if (nextBucket > prevBucket) {
        const milestone = nextBucket * 50;
        if (!bestPlayerMilestone || milestone > bestPlayerMilestone.milestone) {
          bestPlayerMilestone = { milestone, player: nb };
        }
      }
    }
  });

  let teamMilestone: number | null = null;
  if (nextScore > prevScore && nextScore >= 50) {
    const prevTeamBucket = Math.floor(prevScore / 50);
    const nextTeamBucket = Math.floor(nextScore / 50);
    if (nextTeamBucket > prevTeamBucket) {
      teamMilestone = nextTeamBucket * 50;
    }
  }

  const boundaryTag = isSixEvent
    ? lang === 'bn'
      ? 'ছক্কা (+৬)'
      : 'SIX (+6)'
    : isFourEvent
      ? lang === 'bn'
        ? 'চার (+৪)'
        : 'FOUR (+4)'
      : null;

  if (bestPlayerMilestone) {
    const { milestone, player } = bestPlayerMilestone as { milestone: number; player: PlayerStats };
    const extras: string[] = [];
    if (boundaryTag) extras.push(boundaryTag);
    if (teamMilestone) {
      extras.push(
        lang === 'bn'
          ? `${battingTeamName} ${toBengaliDigits(teamMilestone)}`
          : `${battingTeamName} ${teamMilestone}`
      );
    }
    const cleanPName = String(player.name || '').replace(/\*+$/, '').trim();
    return {
      type: 'milestone_runs',
      visible: true,
      showAnimation: true,
      milestoneRuns: milestone,
      milestoneScope: 'player',
      playerName: cleanPName,
      teamName: battingTeamName,
      value: player.runs,
      totalScore: scoreSummary,
      subLabel:
        extras.length > 0
          ? `${cleanPName} ${player.runs} (${player.balls}) • ${extras.join(' • ')}`
          : `${cleanPName} • ${player.runs}* (${player.balls})`,
      eventKey: `ms-p-${next.id}-${cleanPName}-${milestone}-${nextBalls}`
    };
  }

  if (teamMilestone) {
    return {
      type: 'milestone_runs',
      visible: true,
      showAnimation: true,
      milestoneRuns: teamMilestone,
      milestoneScope: 'team',
      teamName: battingTeamName,
      value: nextScore,
      totalScore: scoreSummary,
      subLabel: boundaryTag
        ? `${battingTeamName} ${scoreSummary} • ${boundaryTag}`
        : `${battingTeamName} • ${scoreSummary}`,
      eventKey: `ms-t-${next.id}-${teamMilestone}-${nextBalls}`
    };
  }

  // 5. PRIORITY 5: SINGLE WICKET
  if (isWicketEvent) {
    return {
      type: 'wicket',
      visible: true,
      showAnimation: true,
      wicketType: resolvedWicketType,
      bowlerName: activeBowlerName,
      teamName: battingTeamName,
      totalScore: scoreSummary,
      subLabel: `${battingTeamName} • ${scoreSummary}`,
      eventKey: `wkt-${next.id}-${nextWkts}-${nextBalls}`
    };
  }

  // 6. PRIORITY 6: SIX (6)
  if (isSixEvent) {
    return {
      type: 'six',
      visible: true,
      showAnimation: true,
      value: 6,
      teamName: battingTeamName,
      totalScore: scoreSummary,
      subLabel: `${battingTeamName} • ${scoreSummary}`,
      eventKey: `6-${next.id}-${nextScore}-${nextBalls}`
    };
  }

  // 7. PRIORITY 7: FOUR (4)
  if (isFourEvent) {
    return {
      type: 'four',
      visible: true,
      showAnimation: true,
      value: 4,
      teamName: battingTeamName,
      totalScore: scoreSummary,
      subLabel: `${battingTeamName} • ${scoreSummary}`,
      eventKey: `4-${next.id}-${nextScore}-${nextBalls}`
    };
  }

  return null;
}

/**
 * 60fps HTML5 Canvas Broadcast Video Sequence Renderer
 * Renders multi-stage stadium trajectories, 3D-perspective pitch/stumps shatter,
 * boundary shocks, hat-trick triple strikes, and fireworks celebrations.
 */
interface CelebrationVideoCanvasProps {
  type: CelebrationType;
  wicketType?: string;
  milestoneRuns?: number;
  eventKey?: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
  color: string;
}

const CelebrationVideoCanvas: React.FC<CelebrationVideoCanvasProps> = ({
  type,
  wicketType,
  eventKey
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !type) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const startTime = performance.now();
    const particles: Particle[] = [];

    const spawnBurst = (cx: number, cy: number, count: number, palette: string[], speedMax = 4.2) => {
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const speed = 1.1 + Math.random() * speedMax;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.6,
          size: 1.5 + Math.random() * 2.5,
          alpha: 1,
          decay: 0.014 + Math.random() * 0.015,
          color: palette[i % palette.length]
        });
      }
    };

    let burstFired1 = false;
    let burstFired2 = false;
    let burstFired3 = false;

    const renderFrame = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const rawDpr =
        typeof window.devicePixelRatio === 'number' &&
        Number.isFinite(window.devicePixelRatio) &&
        window.devicePixelRatio > 0
          ? window.devicePixelRatio
          : 1;
      const dpr = Math.min(rawDpr, 2);
      const rectW = Number.isFinite(rect.width) && rect.width > 0 ? rect.width : 320;
      const rectH = Number.isFinite(rect.height) && rect.height > 0 ? rect.height : 180;
      const w = Math.max(240, rectW);
      const h = Math.max(150, rectH);

      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const safeNow = typeof now === 'number' && Number.isFinite(now) ? now : performance.now();
      const rawElapsed = Number.isFinite(safeNow - startTime) ? (safeNow - startTime) / 1000 : 0;
      const elapsed = prefersReducedMotion ? 0.5 : Math.max(0, rawElapsed);
      const loopDur = type === 'hat_trick' || type === 'five_wickets' || type === 'ten_wickets' || type === 'milestone_runs' || type === 'goal' ? 3.8 : 2.6;
      const p = prefersReducedMotion
        ? 0.65
        : loopDur > 0
          ? Math.max(0, Math.min(0.999999, (elapsed % loopDur) / loopDur))
          : 0;

      // 1. Stadium turf / night sky gradient backdrop
      const bgRadius = Math.max(20, w * 0.72);
      const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.35, 10, w * 0.5, h * 0.5, bgRadius);
      if (type === 'four') {
        bgGrad.addColorStop(0, '#064e3b');
        bgGrad.addColorStop(0.65, '#022c22');
        bgGrad.addColorStop(1, '#020617');
      } else if (type === 'six') {
        bgGrad.addColorStop(0, '#4c1d95');
        bgGrad.addColorStop(0.65, '#1e1b4b');
        bgGrad.addColorStop(1, '#020617');
      } else if (type === 'goal') {
        bgGrad.addColorStop(0, '#1e3a8a');
        bgGrad.addColorStop(0.65, '#091a3a');
        bgGrad.addColorStop(1, '#020617');
      } else if (type === 'milestone_runs') {
        bgGrad.addColorStop(0, '#78350f');
        bgGrad.addColorStop(0.6, '#1e1b4b');
        bgGrad.addColorStop(1, '#020617');
      } else {
        bgGrad.addColorStop(0, '#450a0a');
        bgGrad.addColorStop(0.65, '#1c0a18');
        bgGrad.addColorStop(1, '#020617');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Broadcast stadium floodlight sweep beams
      for (let b = 0; b < 3; b++) {
        const beamX = w * (0.2 + b * 0.3) + Math.sin(elapsed * 1.4 + b * 2) * 26;
        if (!Number.isFinite(beamX)) continue;
        const beamGrad = ctx.createLinearGradient(beamX, 0, w * 0.5, h);
        beamGrad.addColorStop(0, 'rgba(255,255,255,0.12)');
        beamGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(beamX - 18, 0);
        ctx.lineTo(beamX + 18, 0);
        ctx.lineTo(w * 0.5 + 48, h);
        ctx.lineTo(w * 0.5 - 48, h);
        ctx.closePath();
        ctx.fill();
      }

      // Subtle stadium grass rings
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.68, w * 0.44, h * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Perspective Pitch Strip
      ctx.fillStyle = 'rgba(217, 179, 130, 0.16)';
      ctx.beginPath();
      ctx.moveTo(w * 0.44, h * 0.36);
      ctx.lineTo(w * 0.56, h * 0.36);
      ctx.lineTo(w * 0.67, h * 0.94);
      ctx.lineTo(w * 0.33, h * 0.94);
      ctx.closePath();
      ctx.fill();

      // Crease lines
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(w * 0.35, h * 0.82);
      ctx.lineTo(w * 0.65, h * 0.82);
      ctx.stroke();

      // Scene choreography by celebration type
      if (type === 'four') {
        // Boundary LED rope along right/bottom arc
        ctx.strokeStyle = p > 0.52 ? '#34d399' : '#10b981';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(w * 0.12, h * 0.86);
        ctx.quadraticCurveTo(w * 0.55, h * 0.92, w * 0.9, h * 0.32);
        ctx.stroke();

        // Racing ball to boundary
        const tBall = Math.max(0, Math.min(1, p / 0.62));
        const powT = tBall > 0 ? Math.pow(tBall, 0.85) : 0;
        const bx = w * 0.22 + (w * 0.86 - w * 0.22) * powT;
        const by = h * 0.72 + (h * 0.36 - h * 0.72) * tBall + Math.sin(tBall * Math.PI * 3) * (1 - tBall) * 8;

        // Glowing trail
        if (Number.isFinite(bx) && Number.isFinite(by) && Number.isFinite(w) && Number.isFinite(h)) {
          if (tBall > 0.001) {
            const x0 = w * 0.22;
            const y0 = h * 0.72;
            const trailGrad = ctx.createLinearGradient(x0, y0, bx, by);
            trailGrad.addColorStop(0, 'rgba(16,185,129,0)');
            trailGrad.addColorStop(1, 'rgba(52,211,153,0.9)');
            ctx.strokeStyle = trailGrad;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(bx, by);
            ctx.stroke();
          }

          // Cricket ball
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }

        if (p >= 0.58 && !burstFired1) {
          burstFired1 = true;
          spawnBurst(w * 0.86, h * 0.36, 26, ['#34d399', '#6ee7b7', '#22d3ee', '#ffffff'], 4.5);
        }
        if (p < 0.2) burstFired1 = false;
      } else if (type === 'six') {
        // Lofted parabolic rocket arc over the stadium rope
        const tArc = Math.max(0, Math.min(1, p / 0.65));
        const startX = w * 0.16;
        const startY = h * 0.78;
        const ctrlX = w * 0.52;
        const ctrlY = -h * 0.08;
        const endX = w * 0.86;
        const endY = h * 0.22;

        // Trajectory dashed preview
        ctx.strokeStyle = 'rgba(192,132,252,0.55)';
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);

        const bx = (1 - tArc) * (1 - tArc) * startX + 2 * (1 - tArc) * tArc * ctrlX + tArc * tArc * endX;
        const by = (1 - tArc) * (1 - tArc) * startY + 2 * (1 - tArc) * tArc * ctrlY + tArc * tArc * endY;

        // Comet glow
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(bx, by, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        if (p >= 0.62 && !burstFired1) {
          burstFired1 = true;
          spawnBurst(endX, endY, 34, ['#f59e0b', '#e879f9', '#a78bfa', '#ffffff'], 5);
        }
        if (p < 0.2) burstFired1 = false;
      } else if (type === 'wicket' || type === 'hat_trick') {
        const wtLow = (wicketType || '').toLowerCase();
        const isHatTrick = type === 'hat_trick';
        const strikeMoment = isHatTrick ? 0.35 : 0.48;
        const impact = Math.max(0, Math.min(1, (p - strikeMoment) / 0.4));

        // 3 Stumps center
        const sx = w * 0.5;
        const sy = h * 0.78;
        const stumpOffsets = [-11, 0, 11];

        stumpOffsets.forEach((off, idx) => {
          ctx.save();
          const spreadAngle = idx === 0 ? -0.58 * impact : idx === 2 ? 0.62 * impact : 0.14 * impact;
          const flyY = idx === 1 ? -14 * impact : -5 * impact;
          ctx.translate(sx + off + off * impact * 1.1, sy + flyY);
          ctx.rotate(spreadAngle);
          ctx.fillStyle = impact > 0.05 ? '#fca5a5' : '#fde68a';
          ctx.fillRect(-2.2, -38, 4.4, 38);
          // Zing bail LED top
          ctx.fillStyle = impact > 0.05 ? '#ef4444' : '#f59e0b';
          ctx.fillRect(-2.2, -38, 4.4, 6);
          ctx.restore();
        });

        // Flying bails
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.translate(sx - 6 - impact * 34, sy - 40 - impact * 28);
        ctx.rotate(-impact * 4);
        ctx.fillRect(-5, -2, 10, 3.5);
        ctx.restore();

        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.translate(sx + 6 + impact * 36, sy - 40 - impact * 32);
        ctx.rotate(impact * 4.5);
        ctx.fillRect(-5, -2, 10, 3.5);
        ctx.restore();

        // Fast incoming ball along pitch
        const ballProg = strikeMoment > 0 ? Math.max(0, Math.min(1, p / strikeMoment)) : 1;
        const bx = w * 0.15 + (sx - w * 0.15) * ballProg;
        const by = h * 0.44 + (sy - 18 - h * 0.44) * ballProg;
        if (p <= strikeMoment + 0.08) {
          ctx.strokeStyle = 'rgba(239,68,68,0.85)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(w * 0.15, h * 0.44);
          ctx.lineTo(bx, by);
          ctx.stroke();

          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(bx, by, 5, 0, Math.PI * 2);
          ctx.fill();
        }

        // LBW Hawk-Eye target reticle
        if (wtLow.includes('lbw') || wtLow.includes('এলবিডব্লিউ')) {
          ctx.strokeStyle = 'rgba(239,68,68,0.85)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sx, sy - 18, Math.max(1, 12 + Math.sin(elapsed * 8) * 3), 0, Math.PI * 2);
          ctx.stroke();
        }

        if (isHatTrick) {
          if (p >= 0.22 && !burstFired1) {
            burstFired1 = true;
            spawnBurst(w * 0.3, h * 0.48, 20, ['#fbbf24', '#ef4444', '#ffffff'], 4);
          }
          if (p >= 0.48 && !burstFired2) {
            burstFired2 = true;
            spawnBurst(w * 0.5, h * 0.42, 26, ['#fbbf24', '#fb7185', '#ffffff'], 4.8);
          }
          if (p >= 0.72 && !burstFired3) {
            burstFired3 = true;
            spawnBurst(w * 0.7, h * 0.48, 26, ['#f59e0b', '#f43f5e', '#ffffff'], 4.8);
          }
          if (p < 0.15) {
            burstFired1 = false;
            burstFired2 = false;
            burstFired3 = false;
          }
        } else {
          if (p >= strikeMoment && !burstFired1) {
            burstFired1 = true;
            spawnBurst(sx, sy - 20, 26, ['#ef4444', '#f59e0b', '#ffffff'], 4.2);
          }
          if (p < 0.2) burstFired1 = false;
        }
      } else if (type === 'five_wickets' || type === 'ten_wickets') {
        const count = type === 'ten_wickets' ? 10 : 5;
        const cx = w * 0.5;
        const cy = h * 0.48;
        const radius = Math.min(w, h) * 0.3;

        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count + elapsed * 1.1;
          const ox = cx + Math.cos(angle) * radius;
          const oy = cy + Math.sin(angle) * (radius * 0.65);

          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(ox, oy, 5, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        if (Math.floor(elapsed * 2) > Math.floor((elapsed - 0.016) * 2)) {
          spawnBurst(
            w * (0.25 + Math.random() * 0.5),
            h * (0.22 + Math.random() * 0.35),
            16,
            ['#ef4444', '#fbbf24', '#fb7185', '#ffffff'],
            3.5
          );
        }
      } else if (type === 'milestone_runs') {
        // Championship fireworks + sweeping bat arc
        if (p >= 0.15 && !burstFired1) {
          burstFired1 = true;
          spawnBurst(w * 0.26, h * 0.34, 28, ['#fbbf24', '#fde047', '#ffffff', '#f59e0b'], 4.6);
        }
        if (p >= 0.45 && !burstFired2) {
          burstFired2 = true;
          spawnBurst(w * 0.74, h * 0.3, 30, ['#fbbf24', '#34d399', '#ffffff', '#f97316'], 4.8);
        }
        if (p >= 0.75 && !burstFired3) {
          burstFired3 = true;
          spawnBurst(w * 0.5, h * 0.24, 34, ['#fde047', '#f59e0b', '#ffffff', '#fb7185'], 5.2);
        }
        if (p < 0.1) {
          burstFired1 = false;
          burstFired2 = false;
          burstFired3 = false;
        }
      } else if (type === 'goal') {
        // Football goalframe + net + rocket strike
        const goalW = w * 0.52;
        const goalH = h * 0.44;
        const gx = (w - goalW) * 0.5;
        const gy = h * 0.24;

        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        for (let nx = gx + 12; nx < gx + goalW; nx += 14) {
          ctx.beginPath();
          ctx.moveTo(nx, gy);
          ctx.lineTo(nx, gy + goalH);
          ctx.stroke();
        }
        for (let ny = gy + 12; ny < gy + goalH; ny += 12) {
          ctx.beginPath();
          ctx.moveTo(gx, ny);
          ctx.lineTo(gx + goalW, ny);
          ctx.stroke();
        }
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(gx, gy + goalH);
        ctx.lineTo(gx, gy);
        ctx.lineTo(gx + goalW, gy);
        ctx.lineTo(gx + goalW, gy + goalH);
        ctx.stroke();

        const tp = Math.max(0, Math.min(1, p / 0.55));
        const bx = w * 0.18 + (w * 0.52 - w * 0.18) * tp;
        const by = h * 0.84 + (gy + goalH * 0.42 - h * 0.84) * tp - Math.sin(tp * Math.PI) * 18;
        if (Number.isFinite(bx) && Number.isFinite(by) && tp > 0.01) {
          const shotGrad = ctx.createLinearGradient(w * 0.18, h * 0.84, bx, by);
          shotGrad.addColorStop(0, 'rgba(59,130,246,0)');
          shotGrad.addColorStop(1, 'rgba(96,165,250,0.95)');
          ctx.strokeStyle = shotGrad;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(w * 0.18, h * 0.84);
          ctx.lineTo(bx, by);
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bx, by, 6, 0, Math.PI * 2);
          ctx.fill();
        }

        if (p >= 0.52 && !burstFired1) {
          burstFired1 = true;
          spawnBurst(w * 0.5, gy + goalH * 0.45, 34, ['#60a5fa', '#fbbf24', '#34d399', '#ffffff'], 5);
        }
        if (p < 0.15) burstFired1 = false;
      } else if (type === 'red_card') {
        const cardScale = 0.9 + Math.sin(elapsed * 5) * 0.08;
        ctx.save();
        ctx.translate(w * 0.5, h * 0.48);
        ctx.scale(cardScale, cardScale);
        ctx.rotate(-0.08);
        ctx.fillStyle = '#ef4444';
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 20;
        ctx.fillRect(-16, -24, 32, 48);
        ctx.restore();
        if (p >= 0.3 && !burstFired1) {
          burstFired1 = true;
          spawnBurst(w * 0.5, h * 0.48, 22, ['#ef4444', '#fbbf24', '#ffffff'], 4);
        }
        if (p < 0.15) burstFired1 = false;
      }

      // Render physics particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.06; // gravity
        pt.alpha -= pt.decay;
        if (pt.alpha <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, Math.min(1, pt.alpha));
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(0.5, pt.size), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      ctx.restore();
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [type, wicketType, eventKey]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
      aria-hidden="true"
    />
  );
};

interface CricketCelebrationOverlayProps {
  celebration: CelebrationState;
  lang: 'en' | 'bn';
  t: {
    celebrationFour: string;
    celebrationSix: string;
    celebrationWicket: string;
    maidenOver?: string;
    runs?: string;
    wicket?: string;
    dotBall?: string;
    overCompleted?: string;
  };
  onDismiss: () => void;
}

function getMilestoneHeadline(milestone: number, scope: 'player' | 'team' | undefined, lang: 'en' | 'bn'): string {
  const numStr = lang === 'bn' ? toBengaliDigits(milestone) : String(milestone);
  if (scope === 'team') {
    return lang === 'bn' ? `দলীয় ${numStr} রান!` : `TEAM ${numStr}!`;
  }
  if (milestone === 50) return lang === 'bn' ? 'অর্ধশতক (৫০)!' : 'HALF CENTURY!';
  if (milestone === 100) return lang === 'bn' ? 'শতক (১০০)!' : 'CENTURY!';
  if (milestone === 150) return lang === 'bn' ? '১৫০ রান!' : '150 RUNS!';
  if (milestone === 200) return lang === 'bn' ? 'ডাবল সেঞ্চুরি!' : 'DOUBLE CENTURY!';
  if (milestone === 250) return lang === 'bn' ? '২৫০ রান!' : '250 RUNS!';
  if (milestone === 300) return lang === 'bn' ? 'ট্রিপল সেঞ্চুরি!' : 'TRIPLE CENTURY!';
  return lang === 'bn' ? `${numStr} রান মাইলস্টোন!` : `${numStr} RUNS!`;
}

export const CricketCelebrationOverlay: React.FC<CricketCelebrationOverlayProps> = ({
  celebration,
  lang,
  t,
  onDismiss
}) => {
  const isActive = Boolean(celebration.visible && celebration.showAnimation && celebration.type);
  const isMajorMilestone =
    celebration.type === 'hat_trick' ||
    celebration.type === 'five_wickets' ||
    celebration.type === 'ten_wickets' ||
    celebration.type === 'milestone_runs' ||
    celebration.type === 'goal';
  const durationSec = isMajorMilestone ? 4.2 : 2.8;

  const getTheme = () => {
    switch (celebration.type) {
      case 'four':
        return {
          ringBorder: 'border-emerald-400/60',
          cardBorder: 'border-emerald-500/40',
          glowColor: 'shadow-[0_0_70px_rgba(16,185,129,0.45)]',
          gradientText: 'from-emerald-200 via-emerald-400 to-teal-500',
          accentBg: 'bg-emerald-500',
          chipBg: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200',
          particleColor: 'bg-emerald-400',
          barColor: 'bg-emerald-400'
        };
      case 'six':
        return {
          ringBorder: 'border-violet-400/60',
          cardBorder: 'border-violet-500/40',
          glowColor: 'shadow-[0_0_80px_rgba(139,92,246,0.5)]',
          gradientText: 'from-amber-200 via-fuchsia-300 to-violet-500',
          accentBg: 'bg-violet-500',
          chipBg: 'bg-violet-500/15 border-violet-400/40 text-violet-200',
          particleColor: 'bg-violet-400',
          barColor: 'bg-fuchsia-400'
        };
      case 'hat_trick':
        return {
          ringBorder: 'border-amber-400/75',
          cardBorder: 'border-rose-500/50',
          glowColor: 'shadow-[0_0_90px_rgba(244,63,94,0.55)]',
          gradientText: 'from-amber-200 via-rose-400 to-red-600',
          accentBg: 'bg-rose-500',
          chipBg: 'bg-rose-500/20 border-amber-400/50 text-amber-200',
          particleColor: 'bg-amber-400',
          barColor: 'bg-amber-400'
        };
      case 'five_wickets':
        return {
          ringBorder: 'border-red-400/70',
          cardBorder: 'border-red-500/45',
          glowColor: 'shadow-[0_0_80px_rgba(239,68,68,0.5)]',
          gradientText: 'from-red-200 via-rose-400 to-red-600',
          accentBg: 'bg-red-500',
          chipBg: 'bg-red-500/20 border-red-400/40 text-red-100',
          particleColor: 'bg-red-400',
          barColor: 'bg-red-400'
        };
      case 'ten_wickets':
        return {
          ringBorder: 'border-amber-300/80',
          cardBorder: 'border-red-500/60',
          glowColor: 'shadow-[0_0_100px_rgba(239,68,68,0.65)]',
          gradientText: 'from-amber-200 via-red-400 to-rose-600',
          accentBg: 'bg-red-600',
          chipBg: 'bg-red-600/25 border-amber-400/50 text-amber-100',
          particleColor: 'bg-red-400',
          barColor: 'bg-red-500'
        };
      case 'milestone_runs':
        return {
          ringBorder: 'border-amber-300/80',
          cardBorder: 'border-amber-400/50',
          glowColor: 'shadow-[0_0_95px_rgba(245,158,11,0.55)]',
          gradientText: 'from-yellow-100 via-amber-300 to-amber-500',
          accentBg: 'bg-amber-400',
          chipBg: 'bg-amber-500/20 border-amber-400/50 text-amber-100',
          particleColor: 'bg-amber-300',
          barColor: 'bg-amber-400'
        };
      case 'goal':
        return {
          ringBorder: 'border-blue-400/75',
          cardBorder: 'border-blue-500/50',
          glowColor: 'shadow-[0_0_90px_rgba(59,130,246,0.55)]',
          gradientText: 'from-sky-100 via-blue-300 to-cyan-400',
          accentBg: 'bg-blue-500',
          chipBg: 'bg-blue-500/20 border-blue-400/50 text-blue-100',
          particleColor: 'bg-sky-400',
          barColor: 'bg-blue-400'
        };
      case 'wicket':
      default:
        return {
          ringBorder: 'border-red-500/65',
          cardBorder: 'border-red-500/40',
          glowColor: 'shadow-[0_0_70px_rgba(239,68,68,0.45)]',
          gradientText: 'from-rose-200 via-red-400 to-red-700',
          accentBg: 'bg-red-500',
          chipBg: 'bg-red-500/20 border-red-400/40 text-red-100',
          particleColor: 'bg-red-400',
          barColor: 'bg-red-500'
        };
    }
  };

  const theme = getTheme();

  const renderWicketGraphic = () => {
    const wtLow = (celebration.wicketType || '').toLowerCase();
    if (wtLow.includes('lbw') || wtLow.includes('এলবিডব্লিউ')) {
      return (
        <div className="relative flex flex-col items-center justify-center w-24 h-24 z-10">
          <motion.div
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: [-4, -12, -4], opacity: 1 }}
            transition={{ duration: 0.7, repeat: Infinity, ease: 'easeInOut' }}
            className="flex flex-col items-center"
          >
            <div className="w-4 h-12 bg-white rounded-t-full border-2 border-red-500 shadow-lg" />
            <div className="w-10 h-8 bg-white rounded-b-xl border-x-2 border-b-2 border-red-500 shadow-md -mt-1" />
          </motion.div>
          <span className="mt-1 text-[10px] font-black tracking-widest text-red-200 uppercase drop-shadow">
            LBW • OUT!
          </span>
        </div>
      );
    }

    if (wtLow.includes('caught') || wtLow.includes('ক্যাচ')) {
      return (
        <div className="relative flex items-center justify-center gap-3 w-24 h-24 z-10">
          <motion.div
            animate={{ rotate: [-22, -4, -22], y: [0, -3, 0] }}
            transition={{ duration: 0.55, repeat: Infinity }}
          >
            <Hand size={38} className="text-red-300 drop-shadow-lg" />
          </motion.div>
          <motion.div
            animate={{ rotate: [22, 4, 22], y: [0, -3, 0] }}
            transition={{ duration: 0.55, repeat: Infinity }}
          >
            <Hand size={38} className="text-red-300 -scale-x-100 drop-shadow-lg" />
          </motion.div>
          <motion.div
            className="absolute top-1 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-red-500 border border-white/80 shadow-lg"
            animate={{ y: [0, 34, 28], scale: [0.8, 1.15, 1] }}
            transition={{ duration: 0.9, repeat: Infinity, ease: 'easeOut' }}
          />
        </div>
      );
    }

    return (
      <div className="relative flex items-center justify-center w-28 h-24 pt-4 z-10">
        {wtLow.includes('run out') || wtLow.includes('রান আউট') ? (
          <motion.div
            className="absolute bottom-2 w-28 h-[2px] bg-white/75"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
          />
        ) : null}
        <motion.div
          className="absolute top-3 left-6 w-4 h-1.5 rounded-full bg-amber-300 shadow"
          animate={{ x: [-4, -18], y: [0, -14], rotate: [-10, -55], opacity: [1, 0.35, 1] }}
          transition={{ duration: 0.65, repeat: Infinity, repeatType: 'reverse' }}
        />
        <motion.div
          className="absolute top-3 right-6 w-4 h-1.5 rounded-full bg-amber-300 shadow"
          animate={{ x: [4, 18], y: [0, -16], rotate: [10, 60], opacity: [1, 0.35, 1] }}
          transition={{ duration: 0.65, repeat: Infinity, repeatType: 'reverse' }}
        />
        <div className="flex gap-2.5 items-end">
          {[0, 1, 2].map(i => (
            <motion.div
              key={i}
              className="w-2.5 h-16 bg-gradient-to-b from-amber-100 to-amber-300 border border-red-500 rounded-sm shadow-md"
              animate={{
                rotate: i === 0 ? [-6, -24, -6] : i === 2 ? [6, 26, 6] : [0, 8, 0],
                y: i === 1 ? [0, -6, 0] : [0, -2, 0]
              }}
              transition={{ duration: 0.5, repeat: Infinity, ease: 'easeInOut' }}
            />
          ))}
        </div>
        <motion.div
          className="absolute w-4 h-4 rounded-full bg-red-600 border border-white/80 shadow-lg"
          initial={{ x: -55, y: -4, opacity: 0.9 }}
          animate={{ x: [-48, 0], y: [-8, 6], opacity: [1, 1, 0] }}
          transition={{ duration: 0.75, repeat: Infinity, ease: 'easeOut' }}
        />
      </div>
    );
  };

  const renderHeroVisual = () => {
    if (celebration.type === 'four') {
      return (
        <div className="relative z-10 flex flex-col items-center gap-2">
          <motion.div
            animate={{ scale: [1, 1.12, 1] }}
            transition={{ duration: 0.6, repeat: Infinity }}
            className="filter drop-shadow-[0_0_25px_rgba(16,185,129,0.75)]"
          >
            <BallNumberWordLogo value={4} size="hero" animated={true} />
          </motion.div>
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            className="h-1 w-40 rounded-full bg-gradient-to-r from-transparent via-emerald-300 to-transparent"
          />
        </div>
      );
    }

    if (celebration.type === 'six') {
      return (
        <div className="relative z-10 flex flex-col items-center gap-2">
          <svg
            viewBox="0 0 180 46"
            className="w-40 h-10 -mb-2 overflow-visible"
            aria-hidden="true"
          >
            <motion.path
              d="M 10 40 Q 90 -18 170 36"
              fill="none"
              stroke="url(#sixArcGrad)"
              strokeWidth="3"
              strokeDasharray="6 4"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.75, ease: 'easeOut' }}
            />
            <defs>
              <linearGradient id="sixArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#a78bfa" />
                <stop offset="50%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#ec4899" />
              </linearGradient>
            </defs>
          </svg>
          <motion.div
            animate={{ scale: [1, 1.16, 1], rotate: [0, 4, -4, 0] }}
            transition={{ duration: 0.55, repeat: Infinity }}
            className="filter drop-shadow-[0_0_28px_rgba(139,92,246,0.8)]"
          >
            <BallNumberWordLogo value={6} size="hero" animated={true} />
          </motion.div>
        </div>
      );
    }

    if (celebration.type === 'wicket') {
      return renderWicketGraphic();
    }

    if (celebration.type === 'hat_trick') {
      return (
        <div className="relative z-10 flex flex-col items-center gap-3">
          <motion.div
            animate={{ y: [0, -6, 0], rotate: [-4, 4, -4] }}
            transition={{ duration: 0.9, repeat: Infinity }}
            className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-300 via-amber-500 to-rose-600 flex items-center justify-center shadow-lg shadow-amber-500/40 border border-amber-200/60"
          >
            <Crown size={28} className="text-slate-950 stroke-[2.5]" />
          </motion.div>
          <div className="flex items-center gap-3">
            {[1, 2, 3].map(idx => (
              <motion.div
                key={idx}
                initial={{ scale: 0, rotate: -20 }}
                animate={{ scale: 1, rotate: [0, -8, 8, 0] }}
                transition={{ delay: idx * 0.12, duration: 0.55 }}
                className="flex flex-col items-center gap-1"
              >
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-red-500 to-rose-700 border-2 border-amber-300 flex items-center justify-center font-black text-white text-sm shadow-md">
                  W{idx}
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      );
    }

    if (celebration.type === 'five_wickets') {
      const fiveLabel = lang === 'bn' ? '৫' : '5';
      return (
        <div className="relative z-10 flex flex-col items-center gap-2.5">
          <div className="relative flex items-center justify-center">
            <motion.div
              animate={{ scale: [1, 1.08, 1] }}
              transition={{ duration: 0.7, repeat: Infinity }}
              className="text-7xl md:text-8xl font-black font-mono tabular-nums tracking-tighter bg-clip-text text-transparent bg-gradient-to-b from-white via-red-300 to-red-600 drop-shadow-[0_6px_24px_rgba(239,68,68,0.65)]"
            >
              {fiveLabel}W
            </motion.div>
          </div>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map(idx => (
              <motion.span
                key={idx}
                initial={{ scale: 0, y: 10 }}
                animate={{ scale: 1, y: 0 }}
                transition={{ delay: 0.08 * idx, type: 'spring' }}
                className="w-5 h-5 rounded-full bg-gradient-to-br from-red-500 to-rose-800 border border-white/60 shadow-sm flex items-center justify-center text-[9px] font-black text-white"
              >
                W
              </motion.span>
            ))}
          </div>
        </div>
      );
    }

    if (celebration.type === 'ten_wickets') {
      const tenLabel = lang === 'bn' ? '১০' : '10';
      return (
        <div className="relative z-10 flex flex-col items-center gap-2.5">
          <div className="flex items-center gap-2">
            <motion.div
              animate={{ rotate: [0, -10, 10, 0], scale: [1, 1.1, 1] }}
              transition={{ duration: 0.85, repeat: Infinity }}
              className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-400 to-red-600 flex items-center justify-center border border-amber-200/70 shadow-lg"
            >
              <ShieldAlert size={24} className="text-white" />
            </motion.div>
            <div className="text-6xl md:text-8xl font-black font-mono tabular-nums tracking-tighter bg-clip-text text-transparent bg-gradient-to-b from-amber-200 via-red-400 to-red-600">
              {tenLabel}W
            </div>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: 10 }, (_, idx) => (
              <motion.span
                key={idx}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: idx * 0.05, type: 'spring' }}
                className="w-4 h-4 rounded-full bg-gradient-to-br from-red-500 to-red-800 border border-amber-300/70 flex items-center justify-center text-[8px] font-black text-white"
              >
                W
              </motion.span>
            ))}
          </div>
        </div>
      );
    }

    if (celebration.type === 'milestone_runs') {
      const ms = celebration.milestoneRuns || 50;
      const msDisplay = lang === 'bn' ? toBengaliDigits(ms) : String(ms);
      const isCenturyOrMore = ms >= 100;
      return (
        <div className="relative z-10 flex flex-col items-center gap-2">
          <motion.div
            animate={{ y: [0, -5, 0], scale: [1, 1.08, 1] }}
            transition={{ duration: 0.9, repeat: Infinity }}
            className="w-12 h-12 rounded-2xl bg-gradient-to-br from-yellow-300 via-amber-400 to-amber-600 flex items-center justify-center shadow-lg shadow-amber-500/40 border border-yellow-100/70"
          >
            {isCenturyOrMore ? (
              <Trophy size={26} className="text-slate-950 stroke-[2.5]" />
            ) : (
              <Award size={26} className="text-slate-950 stroke-[2.5]" />
            )}
          </motion.div>
          <motion.div
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: [1, 1.06, 1], opacity: 1 }}
            transition={{ duration: 0.8, repeat: Infinity, repeatType: 'reverse' }}
            className="text-7xl md:text-8xl font-black font-mono tabular-nums tracking-tighter bg-clip-text text-transparent bg-gradient-to-b from-yellow-100 via-amber-300 to-amber-500 drop-shadow-[0_8px_30px_rgba(245,158,11,0.6)] leading-none"
          >
            {msDisplay}
          </motion.div>
        </div>
      );
    }

    if (celebration.type === 'over') {
      return (
        <div className="relative z-10 flex flex-col items-center justify-center p-2">
          <div className="text-[10px] font-black text-indigo-300 uppercase tracking-[0.25em] mb-1">
            {t.overCompleted || 'Over Completed'}
          </div>
          <div className="text-5xl font-black text-white mb-2">{celebration.overData?.num}</div>
          <div className="flex gap-4 items-center border-t border-white/10 pt-2">
            <div className="flex flex-col items-center">
              <span className="text-[9px] font-bold text-slate-400 uppercase">{t.runs || 'Runs'}</span>
              <span
                className={cn(
                  'text-2xl font-black font-mono',
                  celebration.overData?.runs === 0 ? 'text-indigo-400' : 'text-emerald-400'
                )}
              >
                {celebration.overData?.runs}
              </span>
            </div>
            <div className="w-[1px] h-8 bg-white/10" />
            <div className="flex flex-col items-center">
              <span className="text-[9px] font-bold text-slate-400 uppercase">{t.wicket || 'Wicket'}</span>
              <span className="text-2xl font-black font-mono text-red-400">
                {celebration.overData?.wickets}
              </span>
            </div>
          </div>
        </div>
      );
    }

    if (celebration.type === 'goal') {
      return (
        <div className="relative z-10 flex flex-col items-center gap-2">
          <motion.div
            animate={{ scale: [1, 1.15, 1], rotate: [0, 8, -8, 0] }}
            transition={{ duration: 0.7, repeat: Infinity }}
            className="text-5xl drop-shadow-[0_0_24px_rgba(96,165,250,0.85)]"
          >
            ⚽
          </motion.div>
        </div>
      );
    }

    if (celebration.type === 'red_card') {
      return (
        <div className="relative z-10 flex flex-col items-center gap-2">
          <motion.div
            animate={{ scale: [1, 1.12, 1], rotate: [-6, 6, -6] }}
            transition={{ duration: 0.7, repeat: Infinity }}
            className="w-10 h-14 rounded-lg bg-gradient-to-br from-red-400 to-red-700 border-2 border-red-200 shadow-lg shadow-red-500/50"
          />
        </div>
      );
    }

    return <UserMinus size={56} className="relative z-10 text-red-500" />;
  };

  const getMainTitle = (): string => {
    switch (celebration.type) {
      case 'four':
        return t.celebrationFour;
      case 'six':
        return t.celebrationSix;
      case 'wicket':
        return t.celebrationWicket;
      case 'goal':
        return lang === 'bn' ? 'গোল!' : 'GOAL!';
      case 'red_card':
        return lang === 'bn' ? 'লাল কার্ড!' : 'RED CARD!';
      case 'hat_trick':
        return lang === 'bn' ? 'হ্যাটট্রিক!' : 'HAT-TRICK!';
      case 'five_wickets':
        return lang === 'bn' ? '৫ উইকেট!' : '5 WICKETS!';
      case 'ten_wickets':
        return lang === 'bn' ? '১০ উইকেট · অল-আউট!' : '10 WICKETS!';
      case 'milestone_runs':
        return getMilestoneHeadline(
          celebration.milestoneRuns || 50,
          celebration.milestoneScope,
          lang
        );
      case 'over':
        return celebration.overData?.runs === 0 ? t.maidenOver || 'MAIDEN OVER' : '';
      default:
        return '';
    }
  };

  const getHeaderKicker = (): string => {
    switch (celebration.type) {
      case 'four':
        return lang === 'bn' ? 'বাউন্ডারি রিপ্লে' : 'BOUNDARY REPLAY';
      case 'six':
        return lang === 'bn' ? 'ম্যাক্সিমাম রিপ্লে' : 'MAXIMUM REPLAY';
      case 'wicket':
        return lang === 'bn' ? 'উইকেটের পতন' : 'WICKET FALLS';
      case 'goal':
        return lang === 'bn' ? 'গোল হাইলাইট' : 'GOAL REPLAY';
      case 'red_card':
        return lang === 'bn' ? 'ডিসিপ্লিন রিপ্লে' : 'RED CARD';
      case 'hat_trick':
        return lang === 'bn' ? 'ঐতিহাসিক হ্যাটট্রিক' : 'TRIPLE STRIKE';
      case 'five_wickets':
        return lang === 'bn' ? 'বোলিং মাইলস্টোন' : 'FIVE-WICKET HAUL';
      case 'ten_wickets':
        return lang === 'bn' ? 'ইনিংস সমাপ্তি' : 'INNINGS ALL OUT';
      case 'milestone_runs':
        return celebration.milestoneScope === 'player'
          ? lang === 'bn'
            ? 'ব্যাটিং মাইলস্টোন'
            : 'BATTER MILESTONE'
          : lang === 'bn'
            ? 'দলীয় মাইলস্টোন'
            : 'TEAM MILESTONE';
      default:
        return 'MATCH EVENT';
    }
  };

  const mainTitle = getMainTitle();

  return (
    <AnimatePresence>
      {isActive && (
        <motion.div
          key={celebration.eventKey || `${celebration.type}-${celebration.milestoneRuns || ''}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 overflow-hidden pointer-events-none select-none"
        >
          {/* Ambient radial glow */}
          <motion.div
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: [0.85, 1.25, 1.05], opacity: [0.35, 0.72, 0.45] }}
            transition={{ duration: 1.6, repeat: Infinity, repeatType: 'reverse' }}
            className={cn(
              'absolute w-72 h-72 md:w-96 md:h-96 rounded-full blur-3xl opacity-40',
              theme.accentBg
            )}
          />

          {/* Main Broadcast Video Card */}
          <motion.div
            initial={
              celebration.type === 'over'
                ? { y: 80, opacity: 0 }
                : { scale: 0.6, y: 50, opacity: 0 }
            }
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 1.1, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            className={cn(
              'relative w-full max-w-md rounded-3xl bg-slate-900/95 border px-5 py-6 flex flex-col items-center gap-3.5 text-center overflow-hidden',
              theme.cardBorder,
              theme.glowColor
            )}
          >
            {/* Interactive close affordance */}
            <button
              type="button"
              onClick={onDismiss}
              aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Dismiss'}
              className="pointer-events-auto absolute top-2.5 right-2.5 z-20 min-w-[40px] min-h-[40px] rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>

            {/* Broadcast Header Kicker */}
            <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.22em] text-slate-300">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-400/40 text-rose-300 text-[9px] tracking-widest">
                <Film size={10} />
                <span>{lang === 'bn' ? 'ভিডিও রিপ্লে' : 'VIDEO'}</span>
              </span>
              {celebration.type === 'hat_trick' || celebration.type === 'six' ? (
                <Flame size={14} className="text-amber-400" />
              ) : null}
              <span>{getHeaderKicker()}</span>
            </div>

            {/* 60fps Video Animation Stage (Canvas Stadium Sequence + Hero Choreography Overlay) */}
            <motion.div
              initial={{ scale: 0.84, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 280, damping: 20, delay: 0.05 }}
              className={cn(
                'relative w-full aspect-[16/10] max-w-[360px] rounded-2xl bg-slate-950 border-2 flex items-center justify-center overflow-hidden shadow-2xl',
                theme.ringBorder
              )}
            >
              {/* Animated Canvas Video Stream */}
              <CelebrationVideoCanvas
                type={celebration.type}
                wicketType={celebration.wicketType}
                milestoneRuns={celebration.milestoneRuns}
                eventKey={celebration.eventKey}
              />

              {/* Subtle scanline / broadcast lens vignette */}
              <div
                className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,transparent_45%,rgba(2,6,23,0.72)_100%)]"
                aria-hidden="true"
              />

              {/* Top-left Broadcast Tag inside video frame */}
              <div className="absolute top-2.5 left-2.5 z-10 px-2 py-0.5 rounded-md bg-black/55 border border-white/15 backdrop-blur-xs">
                <span className="text-[9px] font-mono font-black tracking-wider text-white/90 uppercase">
                  {lang === 'bn' ? 'হাইলাইট ক্লিপ' : 'BROADCAST CAM'}
                </span>
              </div>

              {renderHeroVisual()}

              {/* Video Playback Sweep Bar */}
              <div className="absolute bottom-0 inset-x-0 h-1 bg-white/10 z-20">
                <motion.div
                  key={`prog-${celebration.eventKey || celebration.type}`}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: durationSec, ease: 'linear' }}
                  className={cn('h-full w-full origin-left', theme.barColor)}
                />
              </div>
            </motion.div>

            {/* Primary Title */}
            {mainTitle && (
              <motion.div
                initial={{ y: 14, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.14 }}
                className={cn(
                  'text-4xl sm:text-5xl font-black italic tracking-tight leading-none bg-clip-text text-transparent bg-gradient-to-b drop-shadow-[0_8px_20px_rgba(0,0,0,0.65)]',
                  theme.gradientText
                )}
              >
                {mainTitle}
              </motion.div>
            )}

            {/* Wicket dismissal type */}
            {celebration.wicketType &&
              (celebration.type === 'wicket' ||
                celebration.type === 'hat_trick' ||
                celebration.type === 'five_wickets' ||
                celebration.type === 'ten_wickets') && (
                <motion.div
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.2 }}
                  className={cn(
                    'px-4 py-1.5 rounded-xl border text-sm md:text-base font-black uppercase tracking-wider',
                    theme.chipBg
                  )}
                >
                  {celebration.wicketType}
                </motion.div>
              )}

            {/* Lower-Third Player / Team / Score Context */}
            {(celebration.subLabel || celebration.playerName || celebration.totalScore) && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.22 }}
                className="w-full rounded-xl bg-slate-950/80 border border-white/10 px-3 py-2 text-xs md:text-sm font-bold text-slate-200 font-mono tabular-nums tracking-wide"
              >
                {celebration.subLabel ||
                  [celebration.playerName, celebration.teamName, celebration.totalScore]
                    .filter(Boolean)
                    .join(' • ')}
              </motion.div>
            )}
          </motion.div>

          {/* Confetti / Particle Burst */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            {Array.from({ length: 24 }, (_, i) => {
              const angleRad = (i * 15 * Math.PI) / 180;
              const radius = 175 + (i % 4) * 45;
              return (
                <motion.div
                  key={`burst-${i}`}
                  initial={{ x: 0, y: 0, scale: 1, opacity: 1 }}
                  animate={{
                    x: Math.cos(angleRad) * radius,
                    y: Math.sin(angleRad) * radius,
                    opacity: 0,
                    scale: 0.2
                  }}
                  transition={{ duration: 1.35, ease: 'easeOut', delay: 0.08 + (i % 3) * 0.05 }}
                  className={cn('w-2.5 h-2.5 rounded-full absolute', theme.particleColor)}
                />
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
