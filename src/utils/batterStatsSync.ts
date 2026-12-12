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

export function cleanPlayerDisplayName(name?: string): string {
  return String(name || '')
    .replace(/\*+$/, '')
    .replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePlayerNameKey(name?: string): string {
  return cleanPlayerDisplayName(name).toLowerCase();
}

export function isGenericDismissalText(wicketType?: string): boolean {
  const s = String(wicketType || '').trim();
  if (!s) return true;
  return /^(?:out|not\s*out|yet\s*to\s*bat|wicket|wickets|w|আউট|উইকেট|অপেক্ষমাণ|নট\s*আউট|ব্যাটিং\s*বাকি)$/i.test(s);
}

export function hasDetailedDismissalInfo(wicketType?: string): boolean {
  const s = String(wicketType || '').trim();
  if (!s || isGenericDismissalText(s)) return false;
  return (
    /\bb\s+\S/i.test(s) ||
    /\bc\s*&\s*b\s+\S/i.test(s) ||
    /\brun\s*out\s*\(/i.test(s) ||
    /\b(?:caught|bowler|স্টাম্পিং|বোলার|ক্যাচ:|রান আউট:)/i.test(s) && s.split(/\s+/).length >= 2
  );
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
  const dedupeIncoming = (list: PlayerStats[]): PlayerStats[] => {
    const res: PlayerStats[] = [];
    for (const p of list) {
      if (!p || isUnmappedPlayerCode(p)) continue;
      const cleanName = cleanPlayerDisplayName(p.name);
      const key = normalizePlayerNameKey(cleanName);
      if (!key) continue;
      const normalized: PlayerStats = {
        ...p,
        name: cleanName,
        yetToBat: (p.isOut || (p.runs || 0) > 0 || (p.balls || 0) > 0 || p.wicketType === 'not out')
          ? false
          : Boolean(p.yetToBat),
      };
      const existingIdx = res.findIndex((x) => normalizePlayerNameKey(x.name) === key);
      if (existingIdx === -1) {
        res.push(normalized);
      } else {
        const cur = res[existingIdx];
        const mergedOut = Boolean(cur.isOut || normalized.isOut);
        const curWT = cur.wicketType;
        const normWT = normalized.wicketType;
        let resolvedWT = curWT;
        if (mergedOut) {
          if (hasDetailedDismissalInfo(normWT)) resolvedWT = normWT;
          else if (hasDetailedDismissalInfo(curWT)) resolvedWT = curWT;
          else if (!isGenericDismissalText(normWT)) resolvedWT = normWT;
          else if (!isGenericDismissalText(curWT)) resolvedWT = curWT;
          else resolvedWT = normWT || curWT || 'out';
        }
        res[existingIdx] = {
          ...cur,
          ...normalized,
          name: cleanName.length >= cur.name.length ? cleanName : cur.name,
          runs: Math.max(Number(cur.runs) || 0, Number(normalized.runs) || 0),
          balls: Math.max(Number(cur.balls) || 0, Number(normalized.balls) || 0),
          fours: Math.max(Number(cur.fours) || 0, Number(normalized.fours) || 0),
          sixes: Math.max(Number(cur.sixes) || 0, Number(normalized.sixes) || 0),
          isOut: mergedOut,
          yetToBat: mergedOut || !cur.yetToBat || !normalized.yetToBat ? false : true,
          wicketType: resolvedWT,
        };
      }
    }
    return res;
  };

  if (!Array.isArray(existing) || existing.length === 0) {
    return dedupeIncoming(incoming);
  }

  const merged: PlayerStats[] = dedupeIncoming(incoming);

  for (const prev of existing) {
    if (!prev || isUnmappedPlayerCode(prev)) continue;
    const prevCleanName = cleanPlayerDisplayName(prev.name);
    const key = normalizePlayerNameKey(prevCleanName);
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
        if (hasDetailedDismissalInfo(cur.wicketType)) {
          resolvedWicketType = cur.wicketType;
        } else if (hasDetailedDismissalInfo(prev.wicketType)) {
          resolvedWicketType = prev.wicketType;
        } else if (!isGenericDismissalText(cur.wicketType)) {
          resolvedWicketType = cur.wicketType;
        } else if (!isGenericDismissalText(prev.wicketType)) {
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
    } else if (prevStarted && !isPlaceholderBatterName(prevCleanName)) {
      merged.push({
        ...prev,
        name: prevCleanName,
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
  activeBowlerName?: string;
}

function chooseBetterOutWicketType(
  curWicketType?: string,
  incomingWicketType?: string,
  fallbackWicketType?: string
): string {
  const pickIfBetter = (cand?: string) => (cand && !isGenericDismissalText(cand) ? cand.trim() : '');
  const curClean = pickIfBetter(curWicketType);
  const incClean = pickIfBetter(incomingWicketType);
  const fbClean = pickIfBetter(fallbackWicketType);

  if (hasDetailedDismissalInfo(incClean)) return incClean;
  if (hasDetailedDismissalInfo(curClean)) return curClean;
  if (incClean) return incClean;
  if (curClean) return curClean;
  if (fbClean) return fbClean;
  return curWicketType || incomingWicketType || fallbackWicketType || 'out';
}

export function mergeLiveBatsmenIntoStats(
  statsArr: PlayerStats[] | undefined,
  liveBatsmen: any[] | undefined,
  options?: MergeLiveBatsmenOptions
): PlayerStats[] | undefined {
  if (!Array.isArray(liveBatsmen) || liveBatsmen.length === 0) {
    return statsArr;
  }

  const out: PlayerStats[] = [];
  if (Array.isArray(statsArr)) {
    for (const p of statsArr) {
      if (!p || isUnmappedPlayerCode(p)) continue;
      const clean = cleanPlayerDisplayName(p.name);
      const key = normalizePlayerNameKey(clean);
      if (!key) continue;
      const idx = out.findIndex((x) => normalizePlayerNameKey(x.name) === key);
      if (idx === -1) {
        out.push({ ...p, name: clean });
      } else {
        const cur = out[idx];
        const mergedOut = Boolean(cur.isOut || p.isOut);
        out[idx] = {
          ...cur,
          ...p,
          name: clean.length >= cur.name.length ? clean : cur.name,
          runs: Math.max(Number(cur.runs) || 0, Number(p.runs) || 0),
          balls: Math.max(Number(cur.balls) || 0, Number(p.balls) || 0),
          fours: Math.max(Number(cur.fours) || 0, Number(p.fours) || 0),
          sixes: Math.max(Number(cur.sixes) || 0, Number(p.sixes) || 0),
          isOut: mergedOut,
          yetToBat: mergedOut || !cur.yetToBat || !p.yetToBat ? false : true,
          wicketType: mergedOut ? chooseBetterOutWicketType(cur.wicketType, p.wicketType) : cur.wicketType,
        };
      }
    }
  }
  const notOutLiveKeys = new Set<string>();

  for (const lb of liveBatsmen) {
    if (!lb) continue;
    const cleanName = cleanPlayerDisplayName(lb.name);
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
          wicketType: chooseBetterOutWicketType(cur.wicketType, lb.wicketType),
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

  const fallbackMethodWithBowler = options?.lastWicketMethod
    ? buildDismissalString({
        method: options.lastWicketMethod,
        bowler: options.activeBowlerName,
      })
    : undefined;

  // Mark explicit last-wicket batter out if not currently on crease
  const lwKey = normalizePlayerNameKey(options?.lastWicketBatter);
  if (lwKey && !notOutLiveKeys.has(lwKey)) {
    const lwIdx = out.findIndex((p) => normalizePlayerNameKey(p.name) === lwKey);
    if (lwIdx !== -1) {
      const curLw = out[lwIdx];
      if (!curLw.isOut || isGenericDismissalText(curLw.wicketType)) {
        out[lwIdx] = {
          ...curLw,
          isOut: true,
          yetToBat: false,
          wicketType: chooseBetterOutWicketType(
            curLw.wicketType,
            fallbackMethodWithBowler,
            options?.lastWicketMethod
          ),
        };
      }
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
            wicketType: chooseBetterOutWicketType(
              p.wicketType,
              fallbackMethodWithBowler,
              options?.lastWicketMethod
            ),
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
    const cleanName = cleanPlayerDisplayName(bw.name);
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

  const merged: BowlerStats[] = [];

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

  if (Array.isArray(existing)) {
    for (const bw of existing) {
      upsertBowler(bw, false);
    }
  }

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

export type CricketDismissalLabel =
  | 'Caught'
  | 'Bowled'
  | 'LBW'
  | 'Run Out'
  | 'Stumped'
  | 'Hit Wicket'
  | 'Retired Out';

/**
 * Classifies full scorecard dismissal descriptions (e.g. "c Harsh b Singh", "b Singh", "lbw b Rashid", "run out (Dhoni)", "st Buttler b Rashid"),
 * short ball codes ('C', 'B', 'LBW', 'RO', 'ST', 'HW', 'RET'), and Bengali dismissal words into a canonical dismissal label.
 */
export function classifyCricketDismissalLabel(rawWicketType?: string): CricketDismissalLabel | null {
  const s = String(rawWicketType || '').trim();
  if (!s || /^(?:out|not\s*out|yet\s*to\s*bat|wicket|wickets|w)$/i.test(s)) return null;
  if (/\bstump(?:ed)?\b|^st(?:\+\d+)?(?:\s|$)|স্টাম্প/i.test(s)) return 'Stumped';
  if (/\bhit[\s_-]*wicket\b|^hw(?:\+\d+)?(?:\s|$)|হিট[\s_-]*উইকেট/i.test(s)) return 'Hit Wicket';
  if (/\bretired/i.test(s) || /^ret\b|রিটায়ার্ড/i.test(s)) return 'Retired Out';
  if (/\blbw\b|leg\s*bye\s*wicket|এলবিডব্লিউ/i.test(s)) return 'LBW';
  if (/\brun[\s_-]*out\b|^ro(?:\+\d+)?(?:\s|$)|^r(?:\+\d+)?(?:\s|$)|রান[\s_-]*আউট/i.test(s)) return 'Run Out';
  if (/\bcaught\b|\bc\s*&\s*b\b|^c(?:\+\d+)?(?:\s|$)|ক্যাচ|কট/i.test(s)) return 'Caught';
  if (/\bbowled\b|^b(?:\+\d+)?(?:\s|$)|বোল্ড/i.test(s)) return 'Bowled';
  return null;
}

export function mapWicketTypeToShortBallCode(rawWicketType?: string): string {
  const label = classifyCricketDismissalLabel(rawWicketType);
  if (label === 'Caught') return 'C';
  if (label === 'Bowled') return 'B';
  if (label === 'LBW') return 'LBW';
  if (label === 'Run Out') return 'RO';
  if (label === 'Stumped') return 'ST';
  if (label === 'Hit Wicket') return 'HW';
  if (label === 'Retired Out') return 'RET';
  return 'W';
}

export function isGenericWicketToken(tok?: string): boolean {
  return /^(?:W|Wkt|Wicket|Wickets|Out)(?:\+\d+)?$/i.test(String(tok || '').trim());
}

export function enrichRecentOversWithDismissals(params: {
  recentOvers?: RecentOverEntry[];
  prevRecentOvers?: RecentOverEntry[];
  recentBalls?: string[];
  battingStats?: Array<{ name?: string; isOut?: boolean; wicketType?: string }>;
  history?: Array<{ isWicket?: boolean; wicketType?: string; runs?: number; runsOnly?: number }>;
  lastWicketBatter?: string;
  lastWicketMethod?: string;
  activeBowlerName?: string;
  useShortCodes?: boolean;
}): {
  recentOvers?: RecentOverEntry[];
  recentBalls?: string[];
} {
  const {
    recentOvers,
    prevRecentOvers,
    recentBalls,
    battingStats,
    history,
    lastWicketBatter,
    lastWicketMethod,
    activeBowlerName,
    useShortCodes = false,
  } = params;

  const formatLabel = (label: CricketDismissalLabel) =>
    useShortCodes ? mapWicketTypeToShortBallCode(label) : label;

  const applyMethodToToken = (origTok: string, label: CricketDismissalLabel): string => {
    const plusM = String(origTok || '').trim().match(/\+(\d+)$/);
    const base = formatLabel(label);
    return plusM ? `${base}+${plusM[1]}` : base;
  };

  // Build lookup of already-resolved specific wicket balls from previous poll by overNumber -> ballIdx
  const prevByOverNum = new Map<number, string[]>();
  if (Array.isArray(prevRecentOvers)) {
    for (const ov of prevRecentOvers) {
      if (typeof ov?.overNumber === 'number' && ov.overNumber > 0 && Array.isArray(ov.balls)) {
        prevByOverNum.set(ov.overNumber, ov.balls);
      }
    }
  }

  const outBatters = (Array.isArray(battingStats) ? battingStats : [])
    .filter((p) => p && p.isOut)
    .map((p) => ({
      name: String(p.name || '').trim(),
      wicketType: String(p.wicketType || '').trim(),
      method: classifyCricketDismissalLabel(p.wicketType),
    }))
    .filter((x): x is { name: string; wicketType: string; method: CricketDismissalLabel } => Boolean(x.method));

  const lwNorm = String(lastWicketBatter || '').trim().toLowerCase();
  const remainingPool = [...outBatters];
  let lwEntry: { name: string; wicketType: string; method: CricketDismissalLabel } | undefined;
  if (lwNorm) {
    const lwIdx = remainingPool.findIndex(
      (x) => x.name.toLowerCase() === lwNorm || x.name.toLowerCase().includes(lwNorm) || lwNorm.includes(x.name.toLowerCase())
    );
    if (lwIdx !== -1) {
      lwEntry = remainingPool.splice(lwIdx, 1)[0];
    }
  }

  const histWicketLabels: CricketDismissalLabel[] = [];
  if (Array.isArray(history)) {
    for (const h of [...history].reverse()) {
      if (h?.isWicket) {
        const lbl = classifyCricketDismissalLabel(h.wicketType);
        if (lbl) histWicketLabels.push(lbl);
      }
    }
  }

  const newestMethod: CricketDismissalLabel | null =
    classifyCricketDismissalLabel(lastWicketMethod) ||
    lwEntry?.method ||
    (histWicketLabels.length > 0 ? histWicketLabels[histWicketLabels.length - 1] : null);

  const bowlerSurname = String(activeBowlerName || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .pop() || '';
  const matchingBowlerOuts =
    bowlerSurname.length >= 3
      ? remainingPool.filter((x) => x.wicketType.toLowerCase().includes(bowlerSurname))
      : [];
  const otherOuts =
    bowlerSurname.length >= 3
      ? remainingPool.filter((x) => !x.wicketType.toLowerCase().includes(bowlerSurname))
      : remainingPool;
  const orderedEarlierPool = [...otherOuts, ...matchingBowlerOuts].map((x) => x.method);
  const effectiveEarlierPool = orderedEarlierPool.length > 0 ? orderedEarlierPool : histWicketLabels;

  let nextOvers: RecentOverEntry[] | undefined = Array.isArray(recentOvers)
    ? recentOvers.map((ov) => ({
        ...ov,
        balls: [...(ov.balls || [])],
      }))
    : undefined;

  if (nextOvers && nextOvers.length > 0) {
    // 1. Preserve any specific dismissal code already resolved on previous polls for the same over & ball index
    for (let oi = 0; oi < nextOvers.length; oi++) {
      const ov = nextOvers[oi];
      const prevBalls = typeof ov.overNumber === 'number' ? prevByOverNum.get(ov.overNumber) : undefined;
      if (!prevBalls) continue;
      for (let bi = 0; bi < ov.balls.length && bi < prevBalls.length; bi++) {
        if (isGenericWicketToken(ov.balls[bi])) {
          const prevLabel = classifyCricketDismissalLabel(prevBalls[bi]);
          if (prevLabel) {
            ov.balls[bi] = applyMethodToToken(ov.balls[bi], prevLabel);
          }
        }
      }
    }

    // 2. Enrich any remaining generic 'W' tokens
    const genericPositions: Array<{ ovIdx: number; ballIdx: number }> = [];
    for (let oi = 0; oi < nextOvers.length; oi++) {
      for (let bi = 0; bi < nextOvers[oi].balls.length; bi++) {
        if (isGenericWicketToken(nextOvers[oi].balls[bi])) {
          genericPositions.push({ ovIdx: oi, ballIdx: bi });
        }
      }
    }

    if (genericPositions.length > 0) {
      const assigned: Array<CricketDismissalLabel | null> = new Array(genericPositions.length).fill(null);
      if (newestMethod) {
        assigned[genericPositions.length - 1] = newestMethod;
      }
      const needEarlier = newestMethod ? genericPositions.length - 1 : genericPositions.length;
      if (needEarlier > 0 && effectiveEarlierPool.length > 0) {
        const slice = effectiveEarlierPool.slice(-needEarlier);
        const startOff = Math.max(0, needEarlier - slice.length);
        for (let i = 0; i < slice.length; i++) {
          assigned[startOff + i] = slice[i];
        }
      }
      for (let i = 0; i < genericPositions.length; i++) {
        const lbl = assigned[i];
        if (!lbl) continue;
        const { ovIdx, ballIdx } = genericPositions[i];
        nextOvers[ovIdx].balls[ballIdx] = applyMethodToToken(nextOvers[ovIdx].balls[ballIdx], lbl);
      }
    }
  }

  let nextRecentBalls = Array.isArray(recentBalls) ? [...recentBalls] : undefined;
  if (nextOvers && nextOvers.length > 0 && nextRecentBalls) {
    const flattened = nextOvers.flatMap((o) => o.balls || []);
    if (flattened.length > 0 && nextRecentBalls.length <= flattened.length) {
      nextRecentBalls = flattened;
    } else {
      const genericIdxList: number[] = [];
      for (let i = 0; i < nextRecentBalls.length; i++) {
        if (isGenericWicketToken(nextRecentBalls[i])) genericIdxList.push(i);
      }
      if (genericIdxList.length > 0) {
        if (newestMethod) {
          const lastIdx = genericIdxList[genericIdxList.length - 1];
          nextRecentBalls[lastIdx] = applyMethodToToken(nextRecentBalls[lastIdx], newestMethod);
        }
        const needEarlier = newestMethod ? genericIdxList.length - 1 : genericIdxList.length;
        if (needEarlier > 0 && effectiveEarlierPool.length > 0) {
          const slice = effectiveEarlierPool.slice(-needEarlier);
          const startOff = Math.max(0, needEarlier - slice.length);
          for (let i = 0; i < slice.length; i++) {
            const targetIdx = genericIdxList[startOff + i];
            nextRecentBalls[targetIdx] = applyMethodToToken(nextRecentBalls[targetIdx], slice[i]);
          }
        }
      }
    }
  } else if (nextRecentBalls && nextRecentBalls.length > 0) {
    const genericIdxList: number[] = [];
    for (let i = 0; i < nextRecentBalls.length; i++) {
      if (isGenericWicketToken(nextRecentBalls[i])) genericIdxList.push(i);
    }
    if (genericIdxList.length > 0) {
      if (newestMethod) {
        const lastIdx = genericIdxList[genericIdxList.length - 1];
        nextRecentBalls[lastIdx] = applyMethodToToken(nextRecentBalls[lastIdx], newestMethod);
      }
      const needEarlier = newestMethod ? genericIdxList.length - 1 : genericIdxList.length;
      if (needEarlier > 0 && effectiveEarlierPool.length > 0) {
        const slice = effectiveEarlierPool.slice(-needEarlier);
        const startOff = Math.max(0, needEarlier - slice.length);
        for (let i = 0; i < slice.length; i++) {
          const targetIdx = genericIdxList[startOff + i];
          nextRecentBalls[targetIdx] = applyMethodToToken(nextRecentBalls[targetIdx], slice[i]);
        }
      }
    }
  }

  return {
    recentOvers: nextOvers,
    recentBalls: nextRecentBalls,
  };
}

export interface FormattedCricketDismissal {
  badge: string;
  detail: string;
  isGenericOut: boolean;
}

export function buildDismissalString(params: {
  method?: string;
  bowler?: string;
  catcher?: string;
  keeper?: string;
  fielder?: string;
}): string {
  const mRaw = String(params.method || '').trim();
  const m = mRaw.toLowerCase();
  const bowler = cleanPlayerDisplayName(params.bowler);
  const catcher = cleanPlayerDisplayName(params.catcher);
  const keeper = cleanPlayerDisplayName(params.keeper);
  const fielder = cleanPlayerDisplayName(params.fielder || params.catcher);

  if (!m) {
    return bowler ? `b ${bowler}` : 'Out';
  }

  if (m.includes('c & b') || m.includes('caught & bowled') || m.includes('caught and bowled') || m.includes('কট অ্যান্ড বোল্ড')) {
    return bowler ? `c & b ${bowler}` : 'c & b';
  }
  if (m.includes('stump') || m === 'st' || m.includes('স্টাম্প')) {
    const k = keeper || '(wk)';
    return bowler ? `st ${k} b ${bowler}` : (keeper ? `st ${keeper}` : 'stumped');
  }
  if (m.includes('run out') || m.includes('runout') || m === 'ro' || m.includes('রান আউট')) {
    return fielder ? `run out (${fielder})` : 'run out';
  }
  if (m.includes('lbw') || m.includes('এলবিডব্লিউ')) {
    return bowler ? `lbw b ${bowler}` : 'lbw';
  }
  if (m.includes('hit wicket') || m === 'hw' || m.includes('হিট উইকেট')) {
    return bowler ? `hit wicket b ${bowler}` : 'hit wicket';
  }
  if (m.includes('caught') || m === 'c' || m.includes('ক্যাচ') || m.includes('কট')) {
    if (catcher && bowler && normalizePlayerNameKey(catcher) === normalizePlayerNameKey(bowler)) {
      return `c & b ${bowler}`;
    }
    if (catcher && bowler) return `c ${catcher} b ${bowler}`;
    if (bowler) return `caught b ${bowler}`;
    if (catcher) return `c ${catcher}`;
    return 'caught';
  }
  if (m.includes('bowled') || m === 'b' || m.includes('বোল্ড')) {
    return bowler ? `b ${bowler}` : 'bowled';
  }
  if (m.includes('retired hurt')) return 'retired hurt';
  if (m.includes('retired') || m.includes('রিটায়ার্ড')) return 'retired out';
  if (m.includes('mankad')) return bowler ? `run out (mankad b ${bowler})` : 'run out (mankad)';
  if (m.includes('obstruct')) return 'obstructing the field';
  if (m.includes('timed')) return 'timed out';
  if (m.includes('absent')) return 'absent hurt';

  return bowler ? `${mRaw} b ${bowler}` : mRaw;
}

export function formatCricketDismissal(
  rawWicketType?: string,
  lang: 'en' | 'bn' = 'en'
): FormattedCricketDismissal {
  const raw = String(rawWicketType || '').replace(/\s+/g, ' ').trim();
  if (!raw || isGenericDismissalText(raw)) {
    return {
      badge: lang === 'bn' ? 'আউট' : 'Out',
      detail: '',
      isGenericOut: true,
    };
  }

  // 1. Caught & Bowled: "c & b Bowler", "c&b Bowler", "caught & bowled b Bowler"
  const cbM = raw.match(/^(?:c\s*&\s*b|caught\s*(?:&|and)\s*bowled(?:\s+b)?)\s*(.*)$/i);
  if (cbM) {
    const bw = cleanPlayerDisplayName(cbM[1]);
    return {
      badge: lang === 'bn' ? 'কট ও বোল্ড' : 'C & B',
      detail: bw
        ? (lang === 'bn' ? `কট অ্যান্ড বোল্ড • বোলার: ${bw}` : `c & b ${bw}`)
        : (lang === 'bn' ? 'কট অ্যান্ড বোল্ড' : 'c & b'),
      isGenericOut: false,
    };
  }

  // 2. Stumped: "st Keeper b Bowler", "st Keeper", "stumped"
  const stM = raw.match(/^st(?:umped)?\s*(?:\(([^)]+)\)|(.+?))?\s*(?:\bb\s+(.+))?$/i);
  if (stM && /^st(?:umped)?\b/i.test(raw)) {
    let keeper = cleanPlayerDisplayName(stM[1] || stM[2] || '');
    let bw = cleanPlayerDisplayName(stM[3] || '');
    if (!bw && keeper && /\bb\s+/i.test(keeper)) {
      const splitIdx = keeper.search(/\s+b\s+/i);
      bw = cleanPlayerDisplayName(keeper.slice(splitIdx + 3));
      keeper = cleanPlayerDisplayName(keeper.slice(0, splitIdx));
    }
    if (/^(?:\(wk\)|wk)$/i.test(keeper)) keeper = '';
    const detailParts: string[] = [];
    if (lang === 'bn') {
      if (keeper) detailParts.push(`স্টাম্পিং: ${keeper}`);
      if (bw) detailParts.push(`বোলার: ${bw}`);
      return {
        badge: 'স্টাম্পড',
        detail: detailParts.length > 0 ? detailParts.join(' • ') : 'স্টাম্পড',
        isGenericOut: false,
      };
    }
    const enStr = keeper && bw
      ? `st ${keeper} b ${bw}`
      : (bw ? `st (wk) b ${bw}` : (keeper ? `st ${keeper}` : 'stumped'));
    return { badge: 'Stumped', detail: enStr, isGenericOut: false };
  }

  // 3. Run Out: "run out (Fielder1 / Fielder2)" or "run out"
  const roM = raw.match(/^run[\s_-]*out(?:\s*\(([^)]+)\)|\s+(.+))?$/i);
  if (roM) {
    const fielders = String(roM[1] || roM[2] || '').replace(/\s*\/\s*/g, ' / ').trim();
    return {
      badge: lang === 'bn' ? 'রান আউট' : 'Run Out',
      detail: fielders
        ? (lang === 'bn' ? `রান আউট: ${fielders}` : `run out (${fielders})`)
        : (lang === 'bn' ? 'রান আউট' : 'run out'),
      isGenericOut: false,
    };
  }

  // 4. LBW: "lbw b Bowler" or "lbw Bowler" or "lbw"
  const lbwM = raw.match(/^lbw(?:\s+b\s+(.+)|\s+(.+))?$/i);
  if (lbwM) {
    const bw = cleanPlayerDisplayName(lbwM[1] || lbwM[2] || '');
    return {
      badge: lang === 'bn' ? 'এলবিডব্লিউ' : 'LBW',
      detail: bw
        ? (lang === 'bn' ? `এলবিডব্লিউ • বোলার: ${bw}` : `lbw b ${bw}`)
        : (lang === 'bn' ? 'এলবিডব্লিউ' : 'lbw'),
      isGenericOut: false,
    };
  }

  // 5. Hit Wicket: "hit wicket b Bowler"
  const hwM = raw.match(/^hit[\s_-]*wicket(?:\s+b\s+(.+)|\s+(.+))?$/i);
  if (hwM) {
    const bw = cleanPlayerDisplayName(hwM[1] || hwM[2] || '');
    return {
      badge: lang === 'bn' ? 'হিট উইকেট' : 'Hit Wicket',
      detail: bw
        ? (lang === 'bn' ? `হিট উইকেট • বোলার: ${bw}` : `hit wicket b ${bw}`)
        : (lang === 'bn' ? 'হিট উইকেট' : 'hit wicket'),
      isGenericOut: false,
    };
  }

  // 6. Caught: "c Catcher b Bowler", "caught b Bowler", "c (sub) b Bowler", "Caught"
  if (/^(?:c\s+|caught\b|ক্যাচ\b)/i.test(raw)) {
    const cbFull = raw.match(/^(?:c|caught)\s+(.+?)\s+b\s+(.+)$/i);
    if (cbFull) {
      const catcher = cleanPlayerDisplayName(cbFull[1]);
      const bw = cleanPlayerDisplayName(cbFull[2]);
      if (/^(?:sub|wk|\(wk\))$/i.test(catcher)) {
        return {
          badge: lang === 'bn' ? 'ক্যাচ' : 'Caught',
          detail: lang === 'bn'
            ? `ক্যাচ (${catcher}) • বোলার: ${bw}`
            : `c ${catcher} b ${bw}`,
          isGenericOut: false,
        };
      }
      return {
        badge: lang === 'bn' ? 'ক্যাচ' : 'Caught',
        detail: lang === 'bn'
          ? `ক্যাচ: ${catcher} • বোলার: ${bw}`
          : `c ${catcher} b ${bw}`,
        isGenericOut: false,
      };
    }
    const cbBowlerOnly = raw.match(/^(?:c|caught)\s+b\s+(.+)$/i);
    if (cbBowlerOnly) {
      const bw = cleanPlayerDisplayName(cbBowlerOnly[1]);
      return {
        badge: lang === 'bn' ? 'ক্যাচ' : 'Caught',
        detail: lang === 'bn' ? `ক্যাচ • বোলার: ${bw}` : `caught b ${bw}`,
        isGenericOut: false,
      };
    }
    const cCatcherOnly = raw.match(/^(?:c|caught)\s+(.+)$/i);
    const catcher = cCatcherOnly ? cleanPlayerDisplayName(cCatcherOnly[1]) : '';
    return {
      badge: lang === 'bn' ? 'ক্যাচ' : 'Caught',
      detail: catcher
        ? (lang === 'bn' ? `ক্যাচ: ${catcher}` : `c ${catcher}`)
        : (lang === 'bn' ? 'ক্যাচ' : 'Caught'),
      isGenericOut: false,
    };
  }

  // 7. Bowled: "b Bowler" or "bowled Bowler" or "bowled"
  const bwM = raw.match(/^(?:b|bowled)(?:\s+(.+))?$/i);
  if (bwM) {
    const bw = cleanPlayerDisplayName(bwM[1] || '');
    return {
      badge: lang === 'bn' ? 'বোল্ড' : 'Bowled',
      detail: bw
        ? (lang === 'bn' ? `বোল্ড • বোলার: ${bw}` : `b ${bw}`)
        : (lang === 'bn' ? 'বোল্ড' : 'Bowled'),
      isGenericOut: false,
    };
  }

  // 8. Retired / Obstructing / Timed Out
  if (/retired\s*hurt/i.test(raw)) {
    return { badge: lang === 'bn' ? 'রিটায়ার্ড হার্ট' : 'Ret. Hurt', detail: raw, isGenericOut: false };
  }
  if (/retired/i.test(raw)) {
    return { badge: lang === 'bn' ? 'রিটায়ার্ড' : 'Retired', detail: raw, isGenericOut: false };
  }
  if (/obstruct/i.test(raw)) {
    return { badge: lang === 'bn' ? 'বাধা প্রদান' : 'Obstructing', detail: raw, isGenericOut: false };
  }
  if (/timed\s*out/i.test(raw)) {
    return { badge: lang === 'bn' ? 'টাইমড আউট' : 'Timed Out', detail: raw, isGenericOut: false };
  }

  // Fallback for pre-localized strings (like "ক্যাচ: X • বোলার: Y") or custom dismissal strings
  const fallbackLabel = classifyCricketDismissalLabel(raw);
  const badgeMap: Record<CricketDismissalLabel, { en: string; bn: string }> = {
    Caught: { en: 'Caught', bn: 'ক্যাচ' },
    Bowled: { en: 'Bowled', bn: 'বোল্ড' },
    LBW: { en: 'LBW', bn: 'এলবিডব্লিউ' },
    'Run Out': { en: 'Run Out', bn: 'রান আউট' },
    Stumped: { en: 'Stumped', bn: 'স্টাম্পড' },
    'Hit Wicket': { en: 'Hit Wicket', bn: 'হিট উইকেট' },
    'Retired Out': { en: 'Retired', bn: 'রিটায়ার্ড' },
  };
  return {
    badge: fallbackLabel ? (lang === 'bn' ? badgeMap[fallbackLabel].bn : badgeMap[fallbackLabel].en) : raw,
    detail: raw,
    isGenericOut: false,
  };
}


