import { BowlerStats, PlayerStats } from '../types';

export function isUnmappedPlayerCode(p?: Partial<PlayerStats> | null): boolean {
  if (!p) return false;
  return Boolean(
    p.yetToBat &&
      (p.runs || 0) === 0 &&
      (p.balls || 0) === 0 &&
      /^[A-Z0-9]{1,4}$/i.test((p.name || '').trim())
  );
}

export function normalizePlayerNameKey(name?: string): string {
  return String(name || '')
    .replace(/\*+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function getBattingStatsProgress(arr?: PlayerStats[]): {
  runs: number;
  balls: number;
  active: number;
} {
  if (!Array.isArray(arr) || arr.length === 0) {
    return { runs: 0, balls: 0, active: 0 };
  }
  let runs = 0;
  let balls = 0;
  let active = 0;
  for (const p of arr) {
    if (!p || isUnmappedPlayerCode(p)) continue;
    const pRuns = Number(p.runs) || 0;
    const pBalls = Number(p.balls) || 0;
    runs += pRuns;
    balls += pBalls;
    if (!p.yetToBat || p.isOut || pRuns > 0 || pBalls > 0) {
      active += 1;
    }
  }
  return { runs, balls, active };
}

export function selectFresherBattingStats(
  primary?: PlayerStats[],
  dedicated?: PlayerStats[]
): PlayerStats[] {
  const hasPrimary = Array.isArray(primary) && primary.length > 0;
  const hasDedicated = Array.isArray(dedicated) && dedicated.length > 0;
  if (hasPrimary && hasDedicated) {
    const pProg = getBattingStatsProgress(primary);
    const dProg = getBattingStatsProgress(dedicated);
    if (dProg.runs > pProg.runs) return dedicated!;
    if (pProg.runs > dProg.runs) return primary!;
    if (dProg.balls > pProg.balls) return dedicated!;
    if (pProg.balls > dProg.balls) return primary!;
    if (dProg.active > pProg.active) return dedicated!;
    return primary!;
  }
  if (hasPrimary) return primary!;
  if (hasDedicated) return dedicated!;
  return [];
}

export function resolveActiveBatterIndices(
  players: PlayerStats[],
  cand1?: number | null,
  cand2?: number | null
): { active1Idx: number | null; active2Idx: number | null } {
  if (!Array.isArray(players) || players.length === 0) {
    return { active1Idx: null, active2Idx: null };
  }

  const activeNotOutIndices: number[] = [];
  const nonOutValidIndices: number[] = [];

  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p || isUnmappedPlayerCode(p)) continue;
    if (!p.isOut) {
      nonOutValidIndices.push(i);
      if (!p.yetToBat && ((p.balls || 0) > 0 || (p.runs || 0) > 0 || p.wicketType === 'not out')) {
        activeNotOutIndices.push(i);
      }
    }
  }

  const isEligibleSlot = (idx: number | null | undefined, allowYetToBat: boolean): idx is number => {
    if (typeof idx !== 'number' || idx < 0 || idx >= players.length) return false;
    const p = players[idx];
    if (!p || isUnmappedPlayerCode(p) || p.isOut) return false;
    if (!p.yetToBat) return true;
    return allowYetToBat;
  };

  let active1Idx: number | null = null;
  if (isEligibleSlot(cand1, activeNotOutIndices.length === 0)) {
    active1Idx = cand1;
  } else if (activeNotOutIndices.length > 0) {
    active1Idx = activeNotOutIndices[0];
  } else if (nonOutValidIndices.length > 0) {
    active1Idx = nonOutValidIndices[0];
  }

  let active2Idx: number | null = null;
  if (isEligibleSlot(cand2, activeNotOutIndices.length <= 1) && cand2 !== active1Idx) {
    active2Idx = cand2;
  } else {
    const secondFromActive = activeNotOutIndices.find((i) => i !== active1Idx);
    if (secondFromActive !== undefined) {
      active2Idx = secondFromActive;
    } else {
      const secondFromNonOut = nonOutValidIndices.find((i) => i !== active1Idx);
      active2Idx = secondFromNonOut !== undefined ? secondFromNonOut : null;
    }
  }

  return { active1Idx, active2Idx };
}

export function mergeLiveBatsmenIntoStats(
  statsArr: PlayerStats[] | undefined,
  liveBatsmen: any[] | undefined
): PlayerStats[] | undefined {
  if (!Array.isArray(liveBatsmen) || liveBatsmen.length === 0) {
    return statsArr;
  }

  const out: PlayerStats[] = Array.isArray(statsArr) ? statsArr.map((p) => ({ ...p })) : [];

  for (const lb of liveBatsmen) {
    if (!lb) continue;
    const cleanName = String(lb.name || '').replace(/\*+$/, '').trim();
    if (
      !cleanName ||
      cleanName === '[object Object]' ||
      cleanName === 'Batsman' ||
      /^[A-Z0-9]{1,4}$/i.test(cleanName)
    ) {
      continue;
    }
    const key = normalizePlayerNameKey(cleanName);
    const lbRuns = Math.max(0, Number(lb.runs) || 0);
    const lbBalls = Math.max(0, Number(lb.balls) || 0);
    const lbFours = Math.max(0, Number(lb.fours) || 0);
    const lbSixes = Math.max(0, Number(lb.sixes) || 0);

    const existingIdx = out.findIndex((p) => normalizePlayerNameKey(p.name) === key);
    if (existingIdx !== -1) {
      const cur = out[existingIdx];
      if (!cur.isOut) {
        out[existingIdx] = {
          ...cur,
          name: cleanName,
          runs: Math.max(Number(cur.runs) || 0, lbRuns),
          balls: Math.max(Number(cur.balls) || 0, lbBalls),
          fours: Math.max(Number(cur.fours) || 0, lbFours),
          sixes: Math.max(Number(cur.sixes) || 0, lbSixes),
          yetToBat: false,
          wicketType: cur.wicketType || 'not out',
        };
      }
    } else if (!lb.isRawUnmappedCode) {
      out.push({
        name: cleanName,
        runs: lbRuns,
        balls: lbBalls,
        fours: lbFours,
        sixes: lbSixes,
        isOut: Boolean(lb.isOut),
        yetToBat: false,
        wicketType: lb.isOut ? lb.wicketType : 'not out',
      });
    }
  }

  return out.length > 0 ? out : statsArr;
}

export interface ApplyBallBatterParams {
  prevStats?: PlayerStats[];
  playerList?: string[];
  active1Cand?: number | null;
  active2Cand?: number | null;
  strikeCand?: number;
  runsToAdd: number;
  isWide: boolean;
  isNoBall: boolean;
  isBye: boolean;
  isLegBye: boolean;
  isWicket: boolean;
  wicketTypeLabel?: string;
  newBallsCount: number;
  ballsPerOver: number;
}

export interface ApplyBallBatterResult {
  nextBattingStats: PlayerStats[];
  nextActive1: number | null;
  nextActive2: number | null;
  nextStrikeIdx: number;
  creditedStrikerIdx: number | null;
  preBallActive1: number | null;
  preBallActive2: number | null;
  preBallStrike: number;
}

export function applyBallToBattingStats({
  prevStats,
  playerList = [],
  active1Cand,
  active2Cand,
  strikeCand,
  runsToAdd,
  isWide,
  isNoBall,
  isBye,
  isLegBye,
  isWicket,
  wicketTypeLabel,
  newBallsCount,
  ballsPerOver,
}: ApplyBallBatterParams): ApplyBallBatterResult {
  let nextBattingStats: PlayerStats[] =
    Array.isArray(prevStats) && prevStats.length > 0 ? prevStats.map((p) => ({ ...p })) : [];

  if (nextBattingStats.length === 0) {
    const namesToUse =
      playerList.length >= 2
        ? playerList
        : Array.from({ length: 11 }, (_, i) => playerList[i] || `Batter ${i + 1}`);
    nextBattingStats = namesToUse.map((name, idx) => ({
      name: name || `Batter ${idx + 1}`,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      yetToBat: idx > 1,
    }));
  }

  const resolvedPre = resolveActiveBatterIndices(nextBattingStats, active1Cand, active2Cand);
  let nextActive1 = resolvedPre.active1Idx;
  let nextActive2 = resolvedPre.active2Idx;

  if (typeof nextActive1 === 'number' && nextBattingStats[nextActive1]) {
    nextBattingStats[nextActive1] = { ...nextBattingStats[nextActive1], yetToBat: false };
  }
  if (typeof nextActive2 === 'number' && nextBattingStats[nextActive2]) {
    nextBattingStats[nextActive2] = { ...nextBattingStats[nextActive2], yetToBat: false };
  }

  let nextStrikeIdx = strikeCand === 1 && typeof nextActive2 === 'number' ? 1 : 0;
  if (nextStrikeIdx === 0 && nextActive1 === null && typeof nextActive2 === 'number') {
    nextStrikeIdx = 1;
  }

  const preBallActive1 = nextActive1;
  const preBallActive2 = nextActive2;
  const preBallStrike = nextStrikeIdx;

  const currentStrikerIdx = nextStrikeIdx === 1 ? nextActive2 : nextActive1;
  let creditedStrikerIdx: number | null = null;

  if (typeof currentStrikerIdx === 'number' && nextBattingStats[currentStrikerIdx]) {
    creditedStrikerIdx = currentStrikerIdx;
    const striker: PlayerStats = { ...nextBattingStats[currentStrikerIdx], yetToBat: false };
    if (!isWide) {
      striker.balls = (striker.balls || 0) + 1;
    }

    // Wide, Byes, and Leg Byes runs are NOT credited to batter's personal score
    if (!isWide && !isBye && !isLegBye) {
      striker.runs = (striker.runs || 0) + runsToAdd;
      if (runsToAdd === 4) striker.fours = (striker.fours || 0) + 1;
      if (runsToAdd === 6) striker.sixes = (striker.sixes || 0) + 1;
    }

    if (isWicket) {
      striker.isOut = true;
      striker.wicketType = wicketTypeLabel || striker.wicketType || 'Bowled';

      const nextAvailableIdx = nextBattingStats.findIndex(
        (p, idx) => !p.isOut && !isUnmappedPlayerCode(p) && idx !== nextActive1 && idx !== nextActive2
      );
      if (nextAvailableIdx !== -1 && nextBattingStats[nextAvailableIdx]) {
        nextBattingStats[nextAvailableIdx] = {
          ...nextBattingStats[nextAvailableIdx],
          yetToBat: false,
        };
      }
      if (nextStrikeIdx === 0) nextActive1 = nextAvailableIdx !== -1 ? nextAvailableIdx : null;
      else nextActive2 = nextAvailableIdx !== -1 ? nextAvailableIdx : null;
    }

    nextBattingStats[currentStrikerIdx] = striker;
  }

  // Rotate strike on odd runs scored off bat, byes, leg byes, or additional runs on wide/no-ball
  if (runsToAdd % 2 !== 0 && !isWicket) {
    nextStrikeIdx = nextStrikeIdx === 0 ? 1 : 0;
  }

  // Rotate strike at end of legal over
  const isLegalBall = !isWide && !isNoBall;
  if (isLegalBall && newBallsCount > 0 && newBallsCount % ballsPerOver === 0) {
    nextStrikeIdx = nextStrikeIdx === 0 ? 1 : 0;
  }

  // Ensure strike doesn't point to a null slot
  if (nextStrikeIdx === 1 && nextActive2 === null && nextActive1 !== null) {
    nextStrikeIdx = 0;
  } else if (nextStrikeIdx === 0 && nextActive1 === null && nextActive2 !== null) {
    nextStrikeIdx = 1;
  }

  return {
    nextBattingStats,
    nextActive1,
    nextActive2,
    nextStrikeIdx,
    creditedStrikerIdx,
    preBallActive1,
    preBallActive2,
    preBallStrike,
  };
}

export function applyBallToBowlingStats(params: {
  liveBowlerStats?: BowlerStats;
  teamBowlingStats?: BowlerStats[];
  bowlerRunsToAdd: number;
  isLegalBall: boolean;
  isWicket: boolean;
  wicketType?: string;
  ballsPerOver: number;
}): {
  nextLiveBowlerStats?: BowlerStats;
  nextTeamBowlingStats?: BowlerStats[];
} {
  const {
    liveBowlerStats,
    teamBowlingStats,
    bowlerRunsToAdd,
    isLegalBall,
    isWicket,
    wicketType,
    ballsPerOver,
  } = params;

  const isBowlerCreditedWicket =
    isWicket && !/\b(?:run\s*out|retired|ro|ret)\b/i.test(String(wicketType || ''));

  const updateOneBowler = (bw: BowlerStats): BowlerStats => {
    const bpo = ballsPerOver || 6;
    const ovStr = String(bw.overs || '0.0').trim();
    const ovM = ovStr.match(/^(\d+)(?:\.(\d+))?/);
    const existingBalls =
      typeof bw.balls === 'number'
        ? bw.balls
        : ovM
          ? (parseInt(ovM[1], 10) || 0) * bpo + Math.min(bpo - 1, parseInt(ovM[2] || '0', 10) || 0)
          : 0;
    const nextTotalBalls = existingBalls + (isLegalBall ? 1 : 0);
    const nextOvers = `${Math.floor(nextTotalBalls / bpo)}.${nextTotalBalls % bpo}`;
    const nextRuns = Math.max(0, (Number(bw.runs) || 0) + bowlerRunsToAdd);
    const nextWickets = Math.max(0, (Number(bw.wickets) || 0) + (isBowlerCreditedWicket ? 1 : 0));
    const nextEcon = nextTotalBalls > 0 ? (nextRuns / (nextTotalBalls / bpo)).toFixed(2) : '0.00';

    return {
      ...bw,
      runs: nextRuns,
      wickets: nextWickets,
      balls: nextTotalBalls,
      overs: nextOvers,
      economy: nextEcon,
    };
  };

  let nextLive = liveBowlerStats ? updateOneBowler(liveBowlerStats) : undefined;
  let nextTeamList = Array.isArray(teamBowlingStats)
    ? teamBowlingStats.map((b) => ({ ...b }))
    : undefined;

  if (nextLive && nextTeamList) {
    const targetKey = normalizePlayerNameKey(nextLive.name);
    const idx = nextTeamList.findIndex((b) => normalizePlayerNameKey(b.name) === targetKey);
    if (idx !== -1) {
      nextTeamList[idx] = { ...nextTeamList[idx], ...nextLive };
    } else if (nextLive.name) {
      nextTeamList.push(nextLive);
    }
  } else if (!nextLive && nextTeamList && nextTeamList.length > 0) {
    const lastIdx = nextTeamList.length - 1;
    const updatedLast = updateOneBowler(nextTeamList[lastIdx]);
    nextTeamList[lastIdx] = updatedLast;
    nextLive = updatedLast;
  }

  return {
    nextLiveBowlerStats: nextLive,
    nextTeamBowlingStats: nextTeamList,
  };
}

export interface RecentOverEntry {
  overNumber?: number;
  balls: string[];
}

export function reconcileRecentOversWithBallCount(params: {
  recentOvers?: RecentOverEntry[];
  totalLegalBalls: number;
  ballsPerOver: number;
  liveBallEventCallout?: string;
  fallbackBallCallout?: string;
}): {
  overs?: RecentOverEntry[];
  appendedToken: string | null;
} {
  const {
    recentOvers,
    totalLegalBalls,
    ballsPerOver,
    liveBallEventCallout,
    fallbackBallCallout,
  } = params;

  if (!Array.isArray(recentOvers) || recentOvers.length === 0 || totalLegalBalls <= 0) {
    return { overs: recentOvers, appendedToken: null };
  }

  const bpo = ballsPerOver || 6;
  const completedOv = Math.floor(totalLegalBalls / bpo);
  const inCurOv = totalLegalBalls % bpo;
  const expectedCurOverNum = inCurOv > 0 ? completedOv + 1 : completedOv;
  const expectedLegalCount = inCurOv > 0 ? inCurOv : bpo;

  const isRebowled = (s: string) =>
    /^(?:WD(?:\+\d+|\+W)?|NB(?:\+\d+|\+W)?(?:\s*🔥)?)$/i.test(String(s || '').trim());

  const isConcreteLegal = (s?: string): s is string => {
    const tok = String(s || '').trim();
    if (!tok || isRebowled(tok)) return false;
    if (/^(?:ball|over|ov|boundary\s*check|third\s*umpire|drinks|timeout|innings\s*break)$/i.test(tok)) {
      return false;
    }
    return /^(?:\.|0|[1-6]|(?:W|C|B|LBW|RO|R|ST|HW|RET|Wkt|Wickets|Caught|Bowled|Run\s*Out|Stumped|Hit\s*Wicket|Retired\s*Out)(?:\+\d+)?|\d+(?:lb|b)|(?:Leg\s*Bye|Bye)(?:\s+\d+)?)$/i.test(tok);
  };

  const rawEventTrim = String(liveBallEventCallout || '').trim();
  const appendCandidate = isConcreteLegal(rawEventTrim)
    ? rawEventTrim
    : (!isRebowled(rawEventTrim) && isConcreteLegal(fallbackBallCallout) ? fallbackBallCallout.trim() : null);

  if (!appendCandidate) {
    return { overs: recentOvers, appendedToken: null };
  }

  const overs = recentOvers.map((o) => ({
    ...o,
    balls: [...(o.balls || [])],
  }));
  const lastOv = overs[overs.length - 1];

  if (
    lastOv &&
    (lastOv.overNumber === expectedCurOverNum || (lastOv.overNumber === undefined && expectedLegalCount > 1))
  ) {
    const curLegal = lastOv.balls.filter((b) => !isRebowled(b)).length;
    if (curLegal === expectedLegalCount - 1) {
      lastOv.overNumber = expectedCurOverNum;
      lastOv.balls.push(appendCandidate);
      return { overs, appendedToken: appendCandidate };
    }
  } else if (expectedLegalCount === 1 && lastOv && lastOv.overNumber === expectedCurOverNum - 1) {
    overs.push({
      overNumber: expectedCurOverNum,
      balls: [appendCandidate],
    });
    return { overs: overs.slice(-2), appendedToken: appendCandidate };
  }

  return { overs: recentOvers, appendedToken: null };
}
