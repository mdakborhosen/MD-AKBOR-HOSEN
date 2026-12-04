import { BowlerStats, PlayerStats } from '../types';

export function isRawUnmappedCodeString(name?: string): boolean {
  const clean = String(name || '').replace(/\*+$/, '').trim();
  if (!clean) return false;
  if (clean === '[object Object]') return true;
  return /^[A-Z0-9]{1,4}$/.test(clean) || (clean.length <= 4 && /\d/.test(clean) && /^[A-Za-z0-9]{1,4}$/.test(clean));
}

export function isUnmappedPlayerCode(p?: Partial<PlayerStats> | null): boolean {
  if (!p) return false;
  return Boolean(
    p.yetToBat &&
      (p.runs || 0) === 0 &&
      (p.balls || 0) === 0 &&
      isRawUnmappedCodeString(p.name)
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

function isPlaceholderBatterName(name?: string): boolean {
  const clean = String(name || '').trim();
  return !clean || /^(?:.*\bPlayer\s+\d+|.*প্লেয়ার\s+\d+|Batter\s+\d+|Batsman)$/i.test(clean);
}

export function mergeBattingStatsListsMonotonic(
  existing?: PlayerStats[],
  incoming?: PlayerStats[]
): PlayerStats[] | undefined {
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return existing;
  }
  if (!Array.isArray(existing) || existing.length === 0) {
    return incoming.map((p) => ({
      ...p,
      name: String(p.name || '').replace(/\*+$/, '').trim(),
      yetToBat: (p.isOut || (p.runs || 0) > 0 || (p.balls || 0) > 0 || p.wicketType === 'not out')
        ? false
        : Boolean(p.yetToBat),
    }));
  }

  const merged: PlayerStats[] = incoming
    .filter((p) => p && String(p.name || '').trim() && !isUnmappedPlayerCode(p))
    .map((p) => ({
      ...p,
      name: String(p.name || '').replace(/\*+$/, '').trim(),
      yetToBat: (p.isOut || (p.runs || 0) > 0 || (p.balls || 0) > 0 || p.wicketType === 'not out')
        ? false
        : Boolean(p.yetToBat),
    }));

  for (const prev of existing) {
    if (!prev || isUnmappedPlayerCode(prev)) continue;
    const key = normalizePlayerNameKey(prev.name);
    if (!key) continue;

    const prevRuns = Math.max(0, Number(prev.runs) || 0);
    const prevBalls = Math.max(0, Number(prev.balls) || 0);
    const prevFours = Math.max(0, Number(prev.fours) || 0);
    const prevSixes = Math.max(0, Number(prev.sixes) || 0);
    const prevStarted = Boolean(prev.isOut || prevRuns > 0 || prevBalls > 0 || prev.yetToBat === false || prev.wicketType === 'not out');

    const idx = merged.findIndex((m) => normalizePlayerNameKey(m.name) === key);
    if (idx !== -1) {
      const cur = merged[idx];
      const curRuns = Math.max(0, Number(cur.runs) || 0);
      const curBalls = Math.max(0, Number(cur.balls) || 0);
      const curFours = Math.max(0, Number(cur.fours) || 0);
      const curSixes = Math.max(0, Number(cur.sixes) || 0);
      const mergedOut = Boolean(cur.isOut || prev.isOut);
      const mergedActive = Boolean(
        mergedOut ||
        prevStarted ||
        cur.yetToBat === false ||
        curRuns > 0 ||
        curBalls > 0 ||
        cur.wicketType === 'not out'
      );

      let resolvedWicketType = cur.wicketType;
      if (mergedOut) {
        if (cur.wicketType && cur.wicketType !== 'not out' && cur.wicketType !== 'out' && cur.wicketType !== 'yet to bat') {
          resolvedWicketType = cur.wicketType;
        } else if (prev.wicketType && prev.wicketType !== 'not out' && prev.wicketType !== 'out' && prev.wicketType !== 'yet to bat') {
          resolvedWicketType = prev.wicketType;
        } else {
          resolvedWicketType = cur.wicketType || prev.wicketType || 'out';
        }
      } else if (mergedActive) {
        resolvedWicketType = 'not out';
      }

      merged[idx] = {
        ...cur,
        runs: Math.max(curRuns, prevRuns),
        balls: Math.max(curBalls, prevBalls),
        fours: Math.max(curFours, prevFours),
        sixes: Math.max(curSixes, prevSixes),
        isOut: mergedOut,
        yetToBat: mergedActive ? false : Boolean(cur.yetToBat && prev.yetToBat),
        wicketType: resolvedWicketType,
      };
    } else if (prevStarted && !isPlaceholderBatterName(prev.name)) {
      merged.push({
        ...prev,
        yetToBat: false,
      });
    }
  }

  return merged.length > 0 ? merged : incoming;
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
      if (
        p.yetToBat === false ||
        (!p.yetToBat && ((p.balls || 0) > 0 || (p.runs || 0) > 0 || p.wicketType === 'not out'))
      ) {
        activeNotOutIndices.push(i);
      }
    }
  }

  const isEligibleSlot = (idx: number | null | undefined, allowYetToBat: boolean): idx is number => {
    if (typeof idx !== 'number' || idx < 0 || idx >= players.length) return false;
    const p = players[idx];
    if (!p || isUnmappedPlayerCode(p) || p.isOut) return false;
    if (p.yetToBat === false) return true;
    if (!p.yetToBat && ((p.balls || 0) > 0 || (p.runs || 0) > 0 || p.wicketType === 'not out')) return true;
    return allowYetToBat;
  };

  const cand1Valid = isEligibleSlot(cand1, activeNotOutIndices.length === 0);
  const cand2Valid = isEligibleSlot(cand2, activeNotOutIndices.length <= 1) && cand2 !== cand1;

  let active1Idx: number | null = null;
  let active2Idx: number | null = null;

  if (cand1Valid) {
    active1Idx = cand1!;
    if (cand2Valid && cand2 !== active1Idx) {
      active2Idx = cand2!;
    } else {
      const nextFromActive = activeNotOutIndices.find((i) => i !== active1Idx);
      if (nextFromActive !== undefined) {
        active2Idx = nextFromActive;
      } else {
        const nextFromNonOut = nonOutValidIndices.find((i) => i !== active1Idx);
        active2Idx = nextFromNonOut !== undefined ? nextFromNonOut : null;
      }
    }
  } else if (cand2Valid) {
    // Preserve cand2 in slot 2 so striker index doesn't flip to newcomer when slot 1 gets out
    active2Idx = cand2!;
    const replacement1 =
      activeNotOutIndices.find((i) => i !== active2Idx) ??
      nonOutValidIndices.find((i) => i !== active2Idx) ??
      null;
    active1Idx = replacement1;
  } else {
    active1Idx = activeNotOutIndices[0] ?? nonOutValidIndices[0] ?? null;
    const second =
      activeNotOutIndices.find((i) => i !== active1Idx) ??
      nonOutValidIndices.find((i) => i !== active1Idx);
    active2Idx = second !== undefined ? second : null;
  }

  return { active1Idx, active2Idx };
}

export interface MergeLiveBatsmenOptions {
  liveWickets?: number;
  lastWicketBatter?: string;
  lastWicketMethod?: string;
}

export function mergeLiveBatsmenIntoStats(
  statsArr: PlayerStats[] | undefined,
  liveBatsmen: any[] | undefined,
  options?: MergeLiveBatsmenOptions
): PlayerStats[] | undefined {
  if (!Array.isArray(liveBatsmen) || liveBatsmen.length === 0) {
    return statsArr;
  }

  const out: PlayerStats[] = Array.isArray(statsArr) ? statsArr.map((p) => ({ ...p })) : [];
  const notOutLiveKeys = new Set<string>();

  for (const lb of liveBatsmen) {
    if (!lb) continue;
    const cleanName = String(lb.name || '').replace(/\*+$/, '').trim();
    if (
      !cleanName ||
      cleanName === '[object Object]' ||
      cleanName === 'Batsman' ||
      isRawUnmappedCodeString(cleanName)
    ) {
      continue;
    }
    const key = normalizePlayerNameKey(cleanName);
    const lbIsOut = Boolean(lb.isOut);
    if (!lbIsOut) {
      notOutLiveKeys.add(key);
    }

    const lbRuns = Math.max(0, Number(lb.runs) || 0);
    const lbBalls = Math.max(0, Number(lb.balls) || 0);
    const lbFours = Math.max(0, Number(lb.fours) || 0);
    const lbSixes = Math.max(0, Number(lb.sixes) || 0);

    const existingIdx = out.findIndex((p) => normalizePlayerNameKey(p.name) === key);
    if (existingIdx !== -1) {
      const cur = out[existingIdx];
      if (lbIsOut) {
        out[existingIdx] = {
          ...cur,
          name: cleanName,
          runs: Math.max(Number(cur.runs) || 0, lbRuns),
          balls: Math.max(Number(cur.balls) || 0, lbBalls),
          fours: Math.max(Number(cur.fours) || 0, lbFours),
          sixes: Math.max(Number(cur.sixes) || 0, lbSixes),
          isOut: true,
          yetToBat: false,
          wicketType: (cur.isOut && cur.wicketType && cur.wicketType !== 'not out')
            ? cur.wicketType
            : (lb.wicketType || cur.wicketType || 'out'),
        };
      } else if (!cur.isOut) {
        out[existingIdx] = {
          ...cur,
          name: cleanName,
          runs: Math.max(Number(cur.runs) || 0, lbRuns),
          balls: Math.max(Number(cur.balls) || 0, lbBalls),
          fours: Math.max(Number(cur.fours) || 0, lbFours),
          sixes: Math.max(Number(cur.sixes) || 0, lbSixes),
          yetToBat: false,
          wicketType: 'not out',
        };
      }
    } else if (!lb.isRawUnmappedCode) {
      out.push({
        name: cleanName,
        runs: lbRuns,
        balls: lbBalls,
        fours: lbFours,
        sixes: lbSixes,
        isOut: lbIsOut,
        yetToBat: false,
        wicketType: lbIsOut ? (lb.wicketType || 'out') : 'not out',
      });
    }
  }

  // Mark explicit last-wicket batter out if not currently on crease
  const lwKey = normalizePlayerNameKey(options?.lastWicketBatter);
  if (lwKey && !notOutLiveKeys.has(lwKey)) {
    const lwIdx = out.findIndex((p) => normalizePlayerNameKey(p.name) === lwKey);
    if (lwIdx !== -1 && !out[lwIdx].isOut) {
      out[lwIdx] = {
        ...out[lwIdx],
        isOut: true,
        yetToBat: false,
        wicketType: (out[lwIdx].wicketType && out[lwIdx].wicketType !== 'not out')
          ? out[lwIdx].wicketType
          : (options?.lastWicketMethod ? options.lastWicketMethod.toLowerCase() : 'out'),
      };
    }
  }

  // Reconcile dismissed active batters when liveWickets increases before full scorecard marks them out
  if (typeof options?.liveWickets === 'number' && options.liveWickets > 0 && notOutLiveKeys.size >= 1) {
    let curOutCount = out.filter((p) => p.isOut).length;
    if (options.liveWickets > curOutCount) {
      for (let i = 0; i < out.length && curOutCount < options.liveWickets; i++) {
        const p = out[i];
        const pKey = normalizePlayerNameKey(p.name);
        const wasActive =
          !p.isOut &&
          !isUnmappedPlayerCode(p) &&
          (p.yetToBat === false || (p.balls || 0) > 0 || (p.runs || 0) > 0 || p.wicketType === 'not out');
        if (wasActive && pKey && !notOutLiveKeys.has(pKey)) {
          out[i] = {
            ...p,
            isOut: true,
            yetToBat: false,
            wicketType: (p.wicketType && p.wicketType !== 'not out')
              ? p.wicketType
              : (options?.lastWicketMethod ? options.lastWicketMethod.toLowerCase() : 'out'),
          };
          curOutCount++;
        }
      }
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
      wicketType: idx <= 1 ? 'not out' : undefined,
    }));
  }

  const resolvedPre = resolveActiveBatterIndices(nextBattingStats, active1Cand, active2Cand);
  let nextActive1 = resolvedPre.active1Idx;
  let nextActive2 = resolvedPre.active2Idx;

  if (typeof nextActive1 === 'number' && nextBattingStats[nextActive1]) {
    nextBattingStats[nextActive1] = {
      ...nextBattingStats[nextActive1],
      yetToBat: false,
      wicketType: nextBattingStats[nextActive1].isOut
        ? nextBattingStats[nextActive1].wicketType
        : 'not out',
    };
  }
  if (typeof nextActive2 === 'number' && nextBattingStats[nextActive2]) {
    nextBattingStats[nextActive2] = {
      ...nextBattingStats[nextActive2],
      yetToBat: false,
      wicketType: nextBattingStats[nextActive2].isOut
        ? nextBattingStats[nextActive2].wicketType
        : 'not out',
    };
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
    const striker: PlayerStats = {
      ...nextBattingStats[currentStrikerIdx],
      yetToBat: false,
      wicketType: nextBattingStats[currentStrikerIdx].wicketType || 'not out',
    };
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
      striker.yetToBat = false;
      striker.wicketType = wicketTypeLabel || (striker.wicketType && striker.wicketType !== 'not out' ? striker.wicketType : 'Bowled');

      let nextAvailableIdx = nextBattingStats.findIndex(
        (p, idx) => !p.isOut && !isUnmappedPlayerCode(p) && idx !== nextActive1 && idx !== nextActive2
      );
      if (nextAvailableIdx === -1) {
        const existingNames = new Set(nextBattingStats.map((p) => normalizePlayerNameKey(p.name)));
        const nextUnusedName = playerList.find((nm) => {
          const k = normalizePlayerNameKey(nm);
          return Boolean(k && !existingNames.has(k));
        });
        if (nextUnusedName) {
          nextBattingStats.push({
            name: nextUnusedName.trim(),
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
            isOut: false,
            yetToBat: false,
            wicketType: 'not out',
          });
          nextAvailableIdx = nextBattingStats.length - 1;
        } else if (nextBattingStats.length < 11) {
          nextBattingStats.push({
            name: `Batter ${nextBattingStats.length + 1}`,
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
            isOut: false,
            yetToBat: false,
            wicketType: 'not out',
          });
          nextAvailableIdx = nextBattingStats.length - 1;
        }
      } else if (nextBattingStats[nextAvailableIdx]) {
        nextBattingStats[nextAvailableIdx] = {
          ...nextBattingStats[nextAvailableIdx],
          yetToBat: false,
          wicketType: 'not out',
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

function getBowlerBallsFromStats(bw: BowlerStats, ballsPerOver: number): number {
  const bpo = ballsPerOver || 6;
  if (typeof bw.balls === 'number' && !isNaN(bw.balls)) return Math.max(0, bw.balls);
  const ovM = String(bw.overs || '0.0').trim().match(/^(\d+)(?:\.(\d+))?/);
  if (!ovM) return 0;
  return (parseInt(ovM[1], 10) || 0) * bpo + Math.min(bpo - 1, parseInt(ovM[2] || '0', 10) || 0);
}

function isBogusShortBowlerName(name?: string): boolean {
  const clean = String(name || '').replace(/\*+$/, '').trim();
  return !clean || isRawUnmappedCodeString(clean);
}

export function mergeBowlingStatsLists(
  existing: BowlerStats[] | undefined,
  incoming: BowlerStats[] | undefined,
  liveBowler: BowlerStats | undefined,
  ballsPerOver = 6
): BowlerStats[] | undefined {
  const bpo = ballsPerOver || 6;
  const normBw = (bw: BowlerStats): BowlerStats => {
    const cleanName = String(bw.name || '').replace(/\*+$/, '').trim();
    const totalBalls = getBowlerBallsFromStats(bw, bpo);
    const runsVal = Math.max(0, Number(bw.runs) || 0);
    const wktsVal = Math.max(0, Number(bw.wickets) || 0);
    const maidensVal = Math.max(0, Number(bw.maidens) || 0);
    const oversStr = `${Math.floor(totalBalls / bpo)}.${totalBalls % bpo}`;
    const econStr = totalBalls > 0 ? (runsVal / (totalBalls / bpo)).toFixed(2) : (bw.economy || '0.00');
    return {
      ...bw,
      name: cleanName || bw.name,
      balls: totalBalls,
      overs: oversStr,
      runs: runsVal,
      wickets: wktsVal,
      maidens: maidensVal,
      economy: econStr,
    };
  };

  const merged: BowlerStats[] = Array.isArray(existing)
    ? existing.filter((b) => b && !isBogusShortBowlerName(b.name)).map(normBw)
    : [];

  const upsertBowler = (cand: BowlerStats, preferCandidate = false) => {
    if (!cand || isBogusShortBowlerName(cand.name)) return;
    const normalized = normBw(cand);
    const key = normalizePlayerNameKey(normalized.name);
    if (!key) return;
    const idx = merged.findIndex((b) => normalizePlayerNameKey(b.name) === key);
    if (idx === -1) {
      merged.push(normalized);
      return;
    }
    const cur = merged[idx];
    const curBalls = getBowlerBallsFromStats(cur, bpo);
    const candBalls = getBowlerBallsFromStats(normalized, bpo);
    if (
      preferCandidate ||
      candBalls > curBalls ||
      (candBalls === curBalls && (normalized.runs > cur.runs || normalized.wickets >= cur.wickets))
    ) {
      merged[idx] = { ...cur, ...normalized };
    }
  };

  if (Array.isArray(incoming)) {
    for (const bw of incoming) {
      upsertBowler(bw, true);
    }
  }

  if (liveBowler && !isBogusShortBowlerName(liveBowler.name)) {
    upsertBowler(liveBowler, true);
  }

  return merged.length > 0 ? merged : existing;
}

export function applyBallToBowlingStats(params: {
  liveBowlerStats?: BowlerStats;
  liveBowlerName?: string;
  bowlerList?: string[];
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
    liveBowlerName,
    bowlerList = [],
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
    const existingBalls = getBowlerBallsFromStats(bw, bpo);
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

  if (nextLive) {
    if (!nextTeamList) nextTeamList = [];
    const targetKey = normalizePlayerNameKey(nextLive.name);
    const idx = nextTeamList.findIndex((b) => normalizePlayerNameKey(b.name) === targetKey);
    if (idx !== -1) {
      nextTeamList[idx] = { ...nextTeamList[idx], ...nextLive };
    } else if (nextLive.name) {
      nextTeamList.push(nextLive);
    }
  } else if (nextTeamList && nextTeamList.length > 0) {
    const targetKey = normalizePlayerNameKey(liveBowlerName);
    const matchIdx = targetKey
      ? nextTeamList.findIndex((b) => normalizePlayerNameKey(b.name) === targetKey)
      : -1;
    const targetIdx = matchIdx !== -1 ? matchIdx : nextTeamList.length - 1;
    const updatedTarget = updateOneBowler(nextTeamList[targetIdx]);
    nextTeamList[targetIdx] = updatedTarget;
    nextLive = updatedTarget;
  } else {
    const fallbackName =
      String(liveBowlerName || '').replace(/\*+$/, '').trim() ||
      String(bowlerList[0] || '').trim() ||
      'Bowler 1';
    const initialBowler = updateOneBowler({
      name: fallbackName,
      wickets: 0,
      runs: 0,
      overs: '0.0',
      maidens: 0,
      economy: '0.00',
      balls: 0,
    });
    nextLive = initialBowler;
    nextTeamList = [initialBowler];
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
