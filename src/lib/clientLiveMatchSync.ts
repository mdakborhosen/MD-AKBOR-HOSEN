/**
 * Client-Side Live Match Sync & Fallback
 * Designed for static hosting environments like Cloudflare Pages,
 * GitHub Pages, Netlify, and Vercel where the Express server.ts is not running.
 */

import { enrichRecentOversWithDismissals, isGenericWicketToken, classifyCricketDismissalLabel } from '../utils/batterStatsSync';

export interface ClientParsedLiveScore {
  success: boolean;
  sport: 'cricket' | 'football';
  team1: string;
  team2: string;
  battingTeam?: string;
  bowlingTeam?: string;
  score?: number;
  wickets?: number;
  overs?: number;
  ballsInOver?: number;
  totalBalls?: number;
  maxOvers?: number;
  format?: '20' | '10' | '50' | '100' | 'test';
  target?: number;
  firstInningsScore?: string;
  firstInningsTotalScore?: string | number;
  team1Score?: string;
  team2Score?: string;
  statusText?: string;
  recentBalls?: string[];
  recentOvers?: Array<{ overNumber?: number; balls: string[] }>;
  lastBallSymbol?: string;
  liveBallEvent?: string;
  batsmen?: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number; isOut?: boolean; wicketType?: string }>;
  battingStats?: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number; isOut?: boolean; yetToBat?: boolean; wicketType?: string }>;
  team1BattingStats?: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number; isOut?: boolean; yetToBat?: boolean; wicketType?: string }>;
  team2BattingStats?: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number; isOut?: boolean; yetToBat?: boolean; wicketType?: string }>;
  team1BowlingStats?: Array<{ name: string; wickets: number; runs: number; overs: string; maidens: number; economy: string }>;
  team2BowlingStats?: Array<{ name: string; wickets: number; runs: number; overs: string; maidens: number; economy: string }>;
  playerList1?: string[];
  playerList2?: string[];
  activeBatsman1Idx?: number;
  activeBatsman2Idx?: number;
  onStrikeIdx?: number;
  bowler?: string;
  liveBowlerStats?: { name: string; wickets: number; runs: number; overs: string; maidens: number; economy: string };
  lastWicketBatter?: string;
  lastWicketMethod?: string;
  isUpcoming?: boolean;
  isFinished?: boolean;
  matchStartTime?: string;
  matchStartTimeIso?: string;
  footballScore1?: number;
  footballScore2?: number;
  footballMinute?: string;
  footballPeriod?: string;
  footballGoals?: Array<{ id: string; minute: string; player: string; team: 'team1' | 'team2'; isPenalty?: boolean; isOwnGoal?: boolean }>;
  footballCards?: Array<{ id: string; minute: string; player: string; team: 'team1' | 'team2'; type: 'yellow' | 'red' }>;
  footballStats?: {
    possession: [number, number];
    shots: [number, number];
    shotsOnTarget: [number, number];
    corners: [number, number];
    fouls: [number, number];
    yellowCards: [number, number];
    redCards: [number, number];
    offsides: [number, number];
  };
  footballVenue?: string;
  noLiveFeedMatch?: boolean;
  isFallback?: boolean;
  lastUpdated: string;
  isClientFallback?: boolean;
}

const CORS_PROXIES = [
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url: string) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
];

async function fetchWithCorsProxy(url: string, timeoutMs = 6500, minLen = 200): Promise<string | null> {
  for (const getProxyUrl of CORS_PROXIES) {
    try {
      const proxyUrl = getProxyUrl(url);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(proxyUrl, {
        signal: controller.signal,
        headers: { Accept: 'text/html,application/json,*/*' },
      });
      clearTimeout(timer);
      if (res.ok) {
        const text = await res.text();
        if (text && text.length > minLen) {
          return text;
        }
      }
    } catch {
      // Try next proxy
    }
  }
  return null;
}

async function fetchJsonWithCorsFallback(url: string, timeoutMs = 4500): Promise<any | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // Fall back to CORS proxy for endpoints without Access-Control-Allow-Origin
  }
  const proxied = await fetchWithCorsProxy(url, timeoutMs + 1500, 10);
  if (proxied) {
    try {
      return JSON.parse(proxied);
    } catch {}
  }
  return null;
}

function isRawCrexCodeClient(s?: string): boolean {
  const clean = String(s || '').replace(/\*+$/, '').trim();
  if (!clean || clean === '[object Object]') return true;
  return /^[A-Z0-9]{1,4}$/.test(clean) || (clean.length <= 4 && /\d/.test(clean) && /^[A-Za-z0-9]{1,4}$/.test(clean));
}

function parseCrexAppRootStateClient(rawHtml: string): Record<string, any> | null {
  if (!rawHtml) return null;
  const m = rawHtml.match(/<script[^>]*id="app-root-state"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m || !m[1]) return null;
  try {
    const decoded = m[1]
      .replace(/&q;/g, '"')
      .replace(/&s;/g, "'")
      .replace(/&a;/g, '&')
      .replace(/&l;/g, '<')
      .replace(/&g;/g, '>');
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

function normalizeCricketBallTokenClient(rawTok: string, wicketMethodHint = ''): string {
  const t = String(rawTok || '').replace(/<[^>]*>?/g, '').trim();
  if (!t || /^(?:\||over|ov)$/i.test(t)) return '';
  if (/^(?:ball|ball\s*start|ball\s*in\s*air|bowling|bowler\s*running|in\s*air)$/i.test(t)) return 'Ball';
  if (/^(?:0|•|\.|dot|dot\s*ball|0\s*runs?|no\s*run)$/i.test(t)) return '0';
  const runM = t.match(/^([1-6])(?:\s*runs?)?$/i);
  if (runM) return runM[1];
  if (/^four$/i.test(t)) return '4';
  if (/^six$/i.test(t)) return '6';

  if (/^(?:wd|wide)(?:\s*\+\s*|\s*)(?:w|wkt|wicket|out)$/i.test(t) || /^(?:w|wkt)(?:\s*\+\s*|\s*)(?:wd|wide)$/i.test(t)) {
    return 'WD+W';
  }
  if (/^(?:nb|no\s*ball)(?:\s*\+\s*|\s*)(?:w|wkt|wicket|out)$/i.test(t) || /^(?:w|wkt)(?:\s*\+\s*|\s*)(?:nb|no\s*ball)$/i.test(t)) {
    return 'NB+W';
  }
  if (/^(?:nb|no\s*ball|0\s*nb|nb\s*\+?\s*0)$/i.test(t)) return 'NB';
  const nbM = t.match(/^(?:(\d+)\s*(?:nb|no\s*ball)|(?:nb|no\s*ball)\s*\+?\s*(\d+))$/i);
  if (nbM) {
    const extraRuns = parseInt(nbM[1] || nbM[2] || '0', 10);
    if (extraRuns === 7) return 'NB+6';
    if (extraRuns > 0) return `NB+${extraRuns}`;
    return 'NB';
  }
  if (/^(?:wd|wide|wides|0\s*wd|wd\s*\+?\s*0)$/i.test(t)) return 'WD';
  const wdM = t.match(/^(?:(\d+)\s*(?:wd|wide|wides)|(?:wd|wide|wides)\s*\+?\s*(\d+))$/i);
  if (wdM) {
    const extraRuns = parseInt(wdM[1] || wdM[2] || '0', 10);
    if (extraRuns === 5) return 'WD+4';
    if (extraRuns > 0) return `WD+${extraRuns}`;
    return 'WD';
  }
  if (/^(?:lb|leg\s*bye|leg\s*byes|1\s*lb|lb\s*\+?\s*1|leg\s*bye\s*1)$/i.test(t)) return 'Leg Bye';
  const lbM = t.match(/^(?:(\d+)\s*(?:lb|leg\s*bye|leg\s*byes)|(?:lb|leg\s*bye|leg\s*byes)\s*\+?\s*(\d+))$/i);
  if (lbM) {
    const r = parseInt(lbM[1] || lbM[2] || '1', 10);
    return r > 1 ? `Leg Bye ${r}` : 'Leg Bye';
  }
  if (/^(?:by|bye|byes|1\s*b|1\s*by|b\s*1|by\s*\+?\s*1|b\s*\+?\s*1|bye\s*1)$/i.test(t)) return 'Bye';
  const byeM = t.match(/^(?:(\d+)\s*(?:b|by|bye|byes)|(?:by|bye|byes)\s*\+?\s*(\d+)|b\s*\+\s*(\d+)|b([1-9]\d*))$/i);
  if (byeM) {
    const r = parseInt(byeM[1] || byeM[2] || byeM[3] || byeM[4] || '1', 10);
    return r > 1 ? `Bye ${r}` : 'Bye';
  }
  const specWktM = t.match(/^(caught(?:\s*&\s*bowled)?|c\s*&\s*b|c|bowled|b|lbw|run\s*out|ro|stumped|st|hit\s*wicket|hw|retired\s*(?:out|hurt))(?:\s*(?:\+|,|\s)\s*(\d+))?$/i);
  if (specWktM) {
    const rawKind = specWktM[1].toLowerCase().replace(/\s+/g, ' ').trim();
    const extraR = parseInt(specWktM[2] || '0', 10) || 0;
    let label = 'Wickets';
    if (rawKind === 'c' || rawKind.startsWith('caught') || rawKind === 'c & b') label = 'Caught';
    else if (rawKind === 'b' || rawKind === 'bowled') label = 'Bowled';
    else if (rawKind === 'lbw') label = 'LBW';
    else if (rawKind === 'ro' || rawKind === 'run out') label = 'Run Out';
    else if (rawKind === 'st' || rawKind === 'stumped') label = 'Stumped';
    else if (rawKind === 'hw' || rawKind === 'hit wicket') label = 'Hit Wicket';
    else if (rawKind.startsWith('retired')) label = 'Retired Out';
    return extraR > 0 ? `${label}+${extraR}` : label;
  }
  const wktRunM = t.match(/^(?:(?:w|wkt|wicket|wickets|out)(?:\s*(?:\+|-|,)?\s*(\d+))?|(\d+)\s*(?:w|wkt|wicket))$/i);
  if (wktRunM) {
    const r = parseInt(wktRunM[1] || wktRunM[2] || '0', 10) || 0;
    const base = wicketMethodHint || 'W';
    return r > 0 ? `${base}+${r}` : base;
  }
  return t;
}

function matchTeamTokenClient(tok: string | undefined, t1: string, t2: string): string | null {
  if (!tok) return null;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const tk = norm(tok);
  const n1 = norm(t1);
  const n2 = norm(t2);
  if (!tk) return null;
  if (n1 && (tk === n1 || n1.includes(tk) || tk.includes(n1))) return t1;
  if (n2 && (tk === n2 || n2.includes(tk) || tk.includes(n2))) return t2;
  return null;
}

/**
 * Client-side parser for Crex (#app-root-state + DOM) / Cricbuzz / Cricket HTML
 */
export function parseClientCricketHtml(
  html: string,
  targetUrl: string,
  hintTeam1?: string,
  hintTeam2?: string,
  extraScorecardHtml?: string
): ClientParsedLiveScore | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const bodyText = (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();

    let team1 = hintTeam1 || '';
    let team2 = hintTeam2 || '';
    if (!team1 || !team2) {
      const title = doc.querySelector('title')?.textContent || '';
      const vsMatch = title.match(/([a-zA-Z0-9\s&-]{2,35}?)\s+(?:vs|v)\s+([a-zA-Z0-9\s&-]{2,35}?)(?:\s*[-|•,:]|$)/i);
      if (vsMatch) {
        if (!team1) team1 = vsMatch[1].trim();
        if (!team2) team2 = vsMatch[2].trim();
      }
    }

    // 1. CREX Angular SSR #app-root-state (full structured live + scorecard sync)
    const liveRootState = parseCrexAppRootStateClient(html);
    const scRootState = extraScorecardHtml && extraScorecardHtml !== html
      ? parseCrexAppRootStateClient(extraScorecardHtml)
      : liveRootState;
    const allCrexSources = [liveRootState, scRootState].filter(
      (s): s is Record<string, any> => Boolean(s && typeof s === 'object')
    );

    if (allCrexSources.length > 0) {
      const playerMap: Record<string, string> = {};
      const teamMap: Record<string, { name: string; short: string }> = {};
      let crexTeam1Fkey = '';
      let crexTeam2Fkey = '';
      let crexStatusCode: number | undefined;
      let crexFormatCode: number | undefined;
      let matchStartTime: string | undefined;
      let matchStartTimeIso: string | undefined;

      for (const srcState of allCrexSources) {
        for (const k of Object.keys(srcState)) {
          if ((k.startsWith('match-') || k.includes('getMatchMetaData')) && srcState[k] && typeof srcState[k] === 'object') {
            const mObj = Array.isArray(srcState[k]) ? srcState[k][0] : srcState[k];
            if (!mObj || typeof mObj !== 'object') continue;
            if (!crexTeam1Fkey && mObj.team1?.fkey) crexTeam1Fkey = String(mObj.team1.fkey).replace(/^t_/, '');
            if (!crexTeam2Fkey && mObj.team2?.fkey) crexTeam2Fkey = String(mObj.team2.fkey).replace(/^t_/, '');
            if (typeof mObj.s === 'number' && crexStatusCode === undefined) crexStatusCode = mObj.s;
            if (typeof mObj.ft === 'number' && crexFormatCode === undefined) crexFormatCode = mObj.ft;
            const rawSt = mObj.t ?? mObj.start_time ?? mObj.dateTimeGMT ?? mObj.startTime ?? mObj.st;
            if (rawSt && !matchStartTimeIso) {
              const stNum = Number(rawSt);
              const d = !isNaN(stNum) && stNum > 1000000000
                ? new Date(stNum < 10000000000 ? stNum * 1000 : stNum)
                : new Date(String(rawSt));
              if (!isNaN(d.getTime())) {
                matchStartTimeIso = d.toISOString();
                matchStartTime = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              }
            }
          }
          const cleanCrexClientName = (raw: string): string =>
            String(raw || '')
              .replace(/\*+$/, '')
              .replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, '')
              .replace(/\s+/g, ' ')
              .trim();
          const ingestPlayerEntry = (p: any) => {
            if (!p || typeof p !== 'object') return;
            const rawKey = p.f_key ?? p.fkey ?? p.playerId ?? p.id;
            const rawName = p.n ?? p.name ?? p.fullName ?? p.fn ?? p.playerName;
            if (rawKey && rawName && typeof rawName === 'string') {
              const kNorm = String(rawKey).replace(/^p_/, '').trim();
              const nNorm = cleanCrexClientName(rawName);
              if (kNorm && nNorm && (!playerMap[kNorm] || nNorm.length >= playerMap[kNorm].length)) {
                playerMap[kNorm] = nNorm;
              }
            }
          };
          const sv = srcState[k];
          if (sv && typeof sv === 'object') {
            if (Array.isArray(sv.p)) sv.p.forEach(ingestPlayerEntry);
            if (Array.isArray(sv.players)) sv.players.forEach(ingestPlayerEntry);
            if (Array.isArray(sv.squad1)) sv.squad1.forEach(ingestPlayerEntry);
            if (Array.isArray(sv.squad2)) sv.squad2.forEach(ingestPlayerEntry);
            if (Array.isArray(sv.team1Players)) sv.team1Players.forEach(ingestPlayerEntry);
            if (Array.isArray(sv.team2Players)) sv.team2Players.forEach(ingestPlayerEntry);
            if (Array.isArray(sv.t)) {
              for (const t of sv.t) {
                if (t && t.f_key) {
                  const tKey = String(t.f_key).replace(/^t_/, '');
                  if (!teamMap[tKey]) {
                    teamMap[tKey] = { name: String(t.n || t.sn || tKey).trim(), short: String(t.sn || t.n || tKey).trim() };
                  }
                }
              }
            }
          }
        }
      }

      const pickSv3Progress = (sv: any): number => {
        if (!sv || typeof sv !== 'object') return -1;
        let totalScore = 0;
        let totalBalls = 0;
        if (typeof sv.score1 === 'string' && sv.score1.includes('-')) {
          totalScore = parseInt(sv.score1.split('-')[0], 10) || 0;
        }
        if (typeof sv.over1 === 'string' && sv.over1.trim()) {
          const [ow, ob] = sv.over1.trim().split('.');
          totalBalls = (parseInt(ow || '0', 10) || 0) * 6 + (parseInt(ob || '0', 10) || 0);
        }
        const r1 = parseInt(String(sv.run1 ?? '').replace(/\D/g, ''), 10) || 0;
        const r2 = parseInt(String(sv.run2 ?? '').replace(/\D/g, ''), 10) || 0;
        const b1 = parseInt(String(sv.ball1 ?? '').replace(/\D/g, ''), 10) || 0;
        const b2 = parseInt(String(sv.ball2 ?? '').replace(/\D/g, ''), 10) || 0;
        const innFlag = Number(sv.inning) === 2 || sv.secondHalf === true ? 1000000 : 0;
        const loLen = Array.isArray(sv.lastovers) ? sv.lastovers.length : 0;
        return innFlag + totalBalls * 1000 + totalScore * 10 + (r1 + r2 + b1 + b2) + loLen;
      };

      const liveSv3Key = liveRootState ? Object.keys(liveRootState).find((k) => k.includes('getSV3')) : undefined;
      const scSv3Key = scRootState ? Object.keys(scRootState).find((k) => k.includes('getSV3')) : undefined;
      const liveSv3Cand = liveSv3Key && liveRootState ? liveRootState[liveSv3Key] : null;
      const scSv3Cand = scSv3Key && scRootState ? scRootState[scSv3Key] : null;
      const sv3 = pickSv3Progress(scSv3Cand) > pickSv3Progress(liveSv3Cand) ? scSv3Cand : (liveSv3Cand || scSv3Cand);

      const scSc4Key = scRootState ? Object.keys(scRootState).find((k) => k.includes('getSC4')) : undefined;
      const liveSc4Key = liveRootState ? Object.keys(liveRootState).find((k) => k.includes('getSC4')) : undefined;
      const scSc4Cand = scSc4Key && scRootState && Array.isArray(scRootState[scSc4Key]) ? scRootState[scSc4Key] : [];
      const liveSc4Cand = liveSc4Key && liveRootState && Array.isArray(liveRootState[liveSc4Key]) ? liveRootState[liveSc4Key] : [];
      const sc4 = scSc4Cand.length >= liveSc4Cand.length ? scSc4Cand : liveSc4Cand;

      let format: '20' | '10' | '50' | '100' | 'test' = '20';
      let maxOvers = 20;
      if (crexFormatCode === 3) { format = 'test'; maxOvers = 90; }
      else if (crexFormatCode === 2) { format = '50'; maxOvers = 50; }
      else if (crexFormatCode === 4) { format = '10'; maxOvers = 10; }
      else if (crexFormatCode === 5) { format = '100'; maxOvers = 20; }

      if (sv3 && typeof sv3.mt === 'string') {
        const mtUp = sv3.mt.toUpperCase();
        if (mtUp.includes('T10') || mtUp === '10') { format = '10'; maxOvers = 10; }
        else if (mtUp.includes('ODI') || mtUp === '50') { format = '50'; maxOvers = 50; }
        else if (mtUp.includes('100')) { format = '100'; maxOvers = 20; }
      }
      const bpo = format === '100' ? 5 : 6;

      for (const [tKey, tInfo] of Object.entries(teamMap)) {
        if (!team1) team1 = tInfo.short || tInfo.name;
        else if (!team2 && tInfo.short !== team1 && tInfo.name !== team1) team2 = tInfo.short || tInfo.name;
        const m = matchTeamTokenClient(tInfo.short, team1, team2) || matchTeamTokenClient(tInfo.name, team1, team2);
        if (m === team1 && !crexTeam1Fkey) crexTeam1Fkey = tKey;
        else if (m === team2 && !crexTeam2Fkey) crexTeam2Fkey = tKey;
      }

      if ((!team1 || !team2) && Object.values(teamMap).length >= 2) {
        const vals = Object.values(teamMap);
        if (!team1) team1 = vals[0].short || vals[0].name;
        if (!team2) team2 = vals[1].short || vals[1].name;
      }

      const lookupPlayerName = (rawId: string): string => {
        const k = String(rawId || '').replace(/^p_/, '').trim();
        if (!k) return '';
        return playerMap[k] || playerMap[k.toUpperCase()] || playerMap[k.toLowerCase()] || '';
      };

      const recentBalls: string[] = [];
      const recentOvers: Array<{ overNumber?: number; balls: string[] }> = [];
      let statusText = '';
      let liveBallEvent: string | undefined;
      let lastWicketBatter: string | undefined;
      let lastWicketMethod: string | undefined;
      let isFinished = false;
      let isUpcoming = crexStatusCode === 0 && sc4.length === 0 && !(sv3 && typeof sv3.score1 === 'string' && sv3.score1.includes('-'));

      const cleanNameClient = (v?: any) =>
        String(v || '')
          .replace(/\*+$/, '')
          .replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, '')
          .replace(/\s+/g, ' ')
          .trim();

      if (sv3 && typeof sv3 === 'object') {
        if (typeof sv3.p1f === 'string' && (sv3.player_full_name1 || sv3.pname1)) {
          const n1 = cleanNameClient(sv3.player_full_name1 || sv3.pname1);
          if (n1) playerMap[sv3.p1f.replace(/^p_/, '').trim()] = n1;
        }
        if (typeof sv3.p2f === 'string' && (sv3.player_full_name2 || sv3.pname2)) {
          const n2 = cleanNameClient(sv3.player_full_name2 || sv3.pname2);
          if (n2) playerMap[sv3.p2f.replace(/^p_/, '').trim()] = n2;
        }
        if (typeof sv3.b === 'string' && (sv3.bowler_full_name || sv3.bname)) {
          const nb = cleanNameClient(sv3.bowler_full_name || sv3.bname);
          if (nb) playerMap[sv3.b.split('.')[0].replace(/^p_/, '').trim()] = nb;
        }
        if (typeof sv3.lwfkey === 'string' && sv3.lwname1) {
          const klw = sv3.lwfkey.replace(/^p_/, '').trim();
          const nLw = cleanNameClient(sv3.lwname1);
          if (nLw) playerMap[klw] = nLw;
          lastWicketBatter = nLw;
        } else if (typeof sv3.lwname1 === 'string' && sv3.lwname1.trim()) {
          lastWicketBatter = cleanNameClient(sv3.lwname1);
        }
        if (typeof sv3.x === 'string' && sv3.x.includes('.')) {
          const outCode = (sv3.x.split('.')[6] || '').trim();
          if (outCode === '1') lastWicketMethod = 'Bowled';
          else if (outCode === '2' || outCode === '7') lastWicketMethod = 'Caught';
          else if (outCode === '3') lastWicketMethod = 'Caught & Bowled';
          else if (outCode === '4' || outCode === '9') lastWicketMethod = 'Run Out';
          else if (outCode === '5') lastWicketMethod = 'LBW';
          else if (outCode === '6') lastWicketMethod = 'Hit Wicket';
          else if (outCode === '8') lastWicketMethod = 'Stumped';
          else if (outCode === '10') lastWicketMethod = 'Obstructing';
          else if (outCode === '12') lastWicketMethod = 'Retired Out';
          else if (outCode === '14') lastWicketMethod = 'Timed Out';
        }
        if (Array.isArray(sv3.lastovers) && sv3.lastovers.length > 0) {
          const parsedOversRaw = sv3.lastovers
            .map((overObj: any) => {
              if (!overObj || !Array.isArray(overObj.overinfo) || overObj.overinfo.length === 0) return null;
              const rawNumCand = overObj.overnum ?? overObj.over ?? overObj.ov ?? overObj.o;
              const parsedNum = typeof rawNumCand === 'number'
                ? rawNumCand
                : parseInt(String(rawNumCand ?? '').replace(/\D/g, ''), 10);
              const rawNum = !isNaN(parsedNum) && parsedNum > 0 ? parsedNum : undefined;
              const rawBalls = overObj.overinfo
                .map((x: any) => {
                  if (x === null || x === undefined) return '';
                  if (typeof x === 'object') {
                    const cand = x.u ?? x.b ?? x.val ?? x.runs ?? x.symbol ?? x.text ?? x.v;
                    return cand !== undefined && cand !== null ? String(cand).trim() : '';
                  }
                  return String(x).trim();
                })
                .filter((x: string) => x && x !== '[object Object]' && !/^(?:\||over|ov)$/i.test(x));
              if (rawBalls.length === 0) return null;
              return { overNumber: rawNum, rawBalls };
            })
            .filter(Boolean) as Array<{ overNumber?: number; rawBalls: string[] }>;

          if (parsedOversRaw.length >= 2 && parsedOversRaw.every((o) => typeof o.overNumber === 'number')) {
            parsedOversRaw.sort((a, b) => (a.overNumber || 0) - (b.overNumber || 0));
          }
          const lastTwo = parsedOversRaw.slice(-2);
          for (let i = 0; i < lastTwo.length; i++) {
            const ov = lastTwo[i];
            const isNewest = i === lastTwo.length - 1;
            const normBalls: string[] = [];
            for (let j = 0; j < ov.rawBalls.length; j++) {
              const norm = normalizeCricketBallTokenClient(ov.rawBalls[j], isNewest && j === ov.rawBalls.length - 1 ? (lastWicketMethod || '') : '');
              if (norm) {
                normBalls.push(norm);
                recentBalls.push(norm);
              }
            }
            if (normBalls.length > 0) {
              recentOvers.push({ overNumber: ov.overNumber, balls: normBalls });
            }
          }
        }
        if (typeof sv3.comment1 === 'string' && sv3.comment1.trim()) statusText = sv3.comment1.trim();
        if (typeof sv3.B === 'string' && sv3.B.trim()) {
          const candB = sv3.B.trim();
          if (/\b(?:won\s+by|innings\s+break|match\s+tied|match\s+drawn|no\s+result|abandoned|completed|need[s]?\s+\d+)\b/i.test(candB) || candB.includes('🏆')) {
            statusText = candB;
          }
          if (/\b(?:won\s+by|match\s+tied|match\s+drawn|no\s+result|abandoned|completed)\b/i.test(candB) || candB.includes('🏆')) {
            isFinished = true;
          }
          liveBallEvent = /^(?:run|runs|over|ov|boundary\s*check)$/i.test(candB) && recentBalls.length > 0
            ? recentBalls[recentBalls.length - 1]
            : normalizeCricketBallTokenClient(candB, lastWicketMethod || '');
        }
      }

      const decodeBowler = (raw: string) => {
        const parts = String(raw || '').split('/')[0].split('.');
        const pId = (parts[0] || '').replace(/^p_/, '').replace(/\*/g, '').trim();
        const mapped = cleanNameClient(lookupPlayerName(pId));
        const name = mapped || cleanNameClient(pId) || 'Bowler';
        const isRaw = !mapped && isRawCrexCodeClient(pId);
        const runs = parseInt(parts[1] || '0', 10) || 0;
        const balls = parseInt(parts[2] || '0', 10) || 0;
        const maidens = parseInt(parts[3] || '0', 10) || 0;
        const wickets = parseInt(parts[4] || '0', 10) || 0;
        const oversStr = `${Math.floor(balls / bpo)}.${balls % bpo}`;
        const economy = balls > 0 ? (runs / (balls / bpo)).toFixed(2) : '0.00';
        return { pId, name, isRaw, wickets, runs, balls, overs: oversStr, maidens, economy };
      };

      const decodeBatter = (raw: string) => {
        const parts = String(raw || '').split('/')[0].split('.');
        const pId = (parts[0] || '').replace(/^p_/, '').replace(/\*/g, '').trim();
        const mapped = cleanNameClient(lookupPlayerName(pId));
        const name = mapped || cleanNameClient(pId) || 'Player';
        const isRaw = !mapped && isRawCrexCodeClient(pId);
        if (parts.length <= 1) {
          return { pId, name, isRaw, runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, yetToBat: true };
        }
        const runs = parseInt(parts[1], 10) || 0;
        const balls = parseInt(parts[2], 10) || 0;
        const fours = parseInt(parts[3], 10) || 0;
        const sixes = parseInt(parts[4], 10) || 0;
        const outCode = (parts[7] || '').trim();
        if (parts.length <= 5 || !outCode || outCode === '0') {
          return { pId, name, isRaw, runs, balls, fours, sixes, isOut: false, yetToBat: false, wicketType: 'not out' };
        }
        const resolveSubClient = (rawField?: string) => {
          const cleaned = cleanNameClient(String(rawField || '').split(/[\/^]/)[0]);
          if (!cleaned) return '';
          if (/^sub$/i.test(cleaned)) return '(sub)';
          const looked = cleanNameClient(lookupPlayerName(cleaned));
          return looked || (isRawCrexCodeClient(cleaned) ? '' : cleaned);
        };
        const p8Name = parts[8] ? resolveSubClient(parts[8]) : '';
        const p9Name = parts[9] ? resolveSubClient(parts[9]) : '';
        let wicketType = 'out';
        let isOutFlag = true;
        if (outCode === '1') {
          wicketType = p8Name ? `b ${p8Name}` : 'bowled';
        } else if (outCode === '2') {
          if (p9Name && p8Name && p9Name.toLowerCase() === p8Name.toLowerCase()) wicketType = `c & b ${p8Name}`;
          else if (p9Name && p8Name) wicketType = `c ${p9Name} b ${p8Name}`;
          else if (p8Name) wicketType = `caught b ${p8Name}`;
          else if (p9Name) wicketType = `c ${p9Name}`;
          else wicketType = 'caught';
        } else if (outCode === '3') {
          wicketType = p8Name ? `c & b ${p8Name}` : 'c & b';
        } else if (outCode === '4') {
          if (p8Name && p9Name && p8Name.toLowerCase() !== p9Name.toLowerCase()) {
            wicketType = `run out (${p8Name} / ${p9Name})`;
          } else {
            const singleFld = p9Name || p8Name;
            wicketType = singleFld ? `run out (${singleFld})` : 'run out';
          }
        } else if (outCode === '5') {
          wicketType = p8Name ? `lbw b ${p8Name}` : 'lbw';
        } else if (outCode === '6') {
          wicketType = p8Name ? `hit wicket b ${p8Name}` : 'hit wicket';
        } else if (outCode === '7') {
          if (p9Name && p8Name) wicketType = `c ${p9Name} b ${p8Name}`;
          else if (p8Name) wicketType = `c (wk) b ${p8Name}`;
          else if (p9Name) wicketType = `c ${p9Name}`;
          else wicketType = 'caught';
        } else if (outCode === '8') {
          if (p9Name && p8Name) wicketType = `st ${p9Name} b ${p8Name}`;
          else if (p8Name) wicketType = `st (wk) b ${p8Name}`;
          else if (p9Name) wicketType = `st ${p9Name}`;
          else wicketType = 'stumped';
        } else if (outCode === '9') {
          wicketType = p8Name ? `run out (mankad b ${p8Name})` : 'run out (mankad)';
        } else if (outCode === '10') {
          wicketType = 'obstructing the field';
        } else if (outCode === '11') {
          wicketType = 'retired hurt';
          isOutFlag = false;
        } else if (outCode === '12') {
          wicketType = 'retired out';
        } else if (outCode === '13') {
          wicketType = 'absent hurt';
          isOutFlag = false;
        } else if (outCode === '14') {
          wicketType = 'timed out';
        }
        return { pId, name, isRaw, runs, balls, fours, sixes, isOut: isOutFlag, yetToBat: false, wicketType };
      };

      const domBatters: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number }> = [];
      const domBatRegex = /([A-Z][A-Za-z.'\s-]{1,28}?)\*?\s+(\d{1,3})\s*\(\s*(\d{1,3})\s*\)\s*(?:4s:\s*(\d{1,2})\s*6s:\s*(\d{1,2}))?/g;
      let dmB: RegExpExecArray | null;
      while ((dmB = domBatRegex.exec(bodyText)) !== null && domBatters.length < 4) {
        const cName = cleanNameClient(dmB[1].replace(/^\+\s*/, ''));
        if (cName && !isRawCrexCodeClient(cName) && !/^(?:last|recent|over|overs|run|runs|target|crr|rrr|par)$/i.test(cName)) {
          domBatters.push({
            name: cName,
            runs: parseInt(dmB[2], 10) || 0,
            balls: parseInt(dmB[3], 10) || 0,
            fours: parseInt(dmB[4] || '0', 10) || 0,
            sixes: parseInt(dmB[5] || '0', 10) || 0,
          });
        }
      }

      let score = 0;
      let wickets = 0;
      let overs = 0;
      let ballsInOver = 0;
      let battingTeam = team1;
      let bowlingTeam = team2;
      let team1Score: string | undefined;
      let team2Score: string | undefined;
      let firstInningsScore: string | undefined;
      let target: number | undefined;
      let team1BattingStats: any[] = [];
      let team2BattingStats: any[] = [];
      let team1BowlingStats: any[] = [];
      let team2BowlingStats: any[] = [];
      let playerList1: string[] = [];
      let playerList2: string[] = [];
      let activeBatsman1Idx: number | undefined;
      let activeBatsman2Idx: number | undefined;
      let onStrikeIdx: number | undefined;
      let bowler: string | undefined;
      let liveBowlerStats: any;
      const batsmen: any[] = [];

      const onCreaseIds: string[] = [];
      if (sv3?.p1f) onCreaseIds.push(String(sv3.p1f).replace(/^p_/, '').trim());
      if (sv3?.p2f) onCreaseIds.push(String(sv3.p2f).replace(/^p_/, '').trim());

      if (sc4.length > 0 || (sv3 && typeof sv3.score1 === 'string' && sv3.score1.includes('-'))) {
        isUpcoming = false;
        const inns = sc4.length > 0 ? sc4.map((inn: any, idx: number) => {
          const tId = String(inn.c || '').replace(/^t_/, '');
          const tInfo = teamMap[tId] || { name: tId, short: tId };
          const isT1 = crexTeam1Fkey ? tId === crexTeam1Fkey : (crexTeam2Fkey ? tId !== crexTeam2Fkey : idx === 0);
          const decodedBat = (Array.isArray(inn.b) ? inn.b : []).map(decodeBatter).filter((b: any) => b.name && !(b.yetToBat && b.isRaw));
          const decodedBowl = (Array.isArray(inn.a) ? inn.a : []).map(decodeBowler).filter((b: any) => b.name && !b.isRaw);
          let innR = 0, innW = 0, innOw = 0, innOb = 0, innTotalBalls = 0;
          let innFmt: string | undefined;
          if (typeof inn.d === 'string') {
            const dm = inn.d.trim().match(/^(\d{1,3})\/(\d{1,2})(?:\((\d+(?:\.\d+)?))?/);
            if (dm) {
              innR = parseInt(dm[1], 10) || 0;
              innW = parseInt(dm[2], 10) || 0;
              const bv = dm[3] || '';
              if (bv.includes('.')) {
                const [ow, ob] = bv.split('.');
                innOw = parseInt(ow || '0', 10) || 0;
                innOb = parseInt(ob || '0', 10) || 0;
                innTotalBalls = innOw * bpo + innOb;
              } else if (bv) {
                innTotalBalls = parseInt(bv, 10) || 0;
                innOw = Math.floor(innTotalBalls / bpo);
                innOb = innTotalBalls % bpo;
              }
              innFmt = `${innR}/${innW} (${innOw}.${innOb})`;
            }
          }
          const started = innR > 0 || innW > 0 || innTotalBalls > 0 || decodedBat.some((b: any) => !b.yetToBat);
          return { isT1, tInfo, decodedBat, decodedBowl, innR, innW, innOw, innOb, innTotalBalls, innFmt, started };
        }) : [{
          isT1: !(sv3?.a && crexTeam2Fkey && String(sv3.a).startsWith(crexTeam2Fkey)),
          tInfo: { name: team1, short: team1 },
          decodedBat: [] as any[],
          decodedBowl: [] as any[],
          innR: 0, innW: 0, innOw: 0, innOb: 0, innTotalBalls: 0, innFmt: undefined as string | undefined, started: true,
        }];

        const activeInn = inns[inns.length - 1];
        if (sv3 && typeof sv3.score1 === 'string' && sv3.score1.includes('-')) {
          const [sr, sw] = sv3.score1.split('-');
          const sRuns = parseInt(sr, 10);
          const sWkts = parseInt(sw, 10);
          const [sOwStr, sObStr] = String(sv3.over1 || '0.0').trim().split('.');
          const sOw = parseInt(sOwStr || '0', 10) || 0;
          const sOb = parseInt(sObStr || '0', 10) || 0;
          const sBalls = sOw * bpo + sOb;
          if (!isNaN(sRuns) && !isNaN(sWkts) && (sBalls >= activeInn.innTotalBalls || sRuns >= activeInn.innR)) {
            activeInn.innR = sRuns;
            activeInn.innW = sWkts;
            activeInn.innOw = sOw;
            activeInn.innOb = sOb;
            activeInn.innTotalBalls = sBalls;
            activeInn.innFmt = `${sRuns}/${sWkts} (${sOw}.${sOb})`;
            activeInn.started = true;
          }
        }

        const parseCompactS = (sVal: any) => {
          if (typeof sVal !== 'string' || !sVal.trim()) return { isExplicitPair: false };
          const parseNums = (half: string) => {
            const nums = half.replace(/\*/g, '').trim().split('.').map((t) => {
              const d = t.replace(/\D/g, '');
              return d !== '' ? parseInt(d, 10) : NaN;
            });
            return nums.length >= 2 && !isNaN(nums[0]) && !isNaN(nums[1])
              ? { runs: nums[0], balls: nums[1], fours: !isNaN(nums[2]) ? nums[2] : 0, sixes: !isNaN(nums[3]) ? nums[3] : 0 }
              : undefined;
          };
          if (sVal.includes('/')) {
            const [h1, h2] = sVal.split('/');
            return { half1: parseNums(h1), half2: parseNums(h2), isExplicitPair: true };
          }
          const single = parseNums(sVal);
          if (!single) return { isExplicitPair: false };
          return (Number(sv3?.os2) === 1 && Number(sv3?.os1) !== 1)
            ? { half2: single, isExplicitPair: false }
            : { half1: single, isExplicitPair: false };
        };
        const compactPair = parseCompactS(sv3?.s);

        const syncBatterFromSv3 = (pIdRaw: any, fallbackName: any, rRaw: any, bRaw: any, fRaw: any, s6Raw: any, compact?: any) => {
          const pId = String(pIdRaw || '').replace(/^p_/, '').trim();
          const bName = cleanNameClient(lookupPlayerName(pId) || String(fallbackName || pId));
          if (!bName || isRawCrexCodeClient(bName)) return;
          const bLower = bName.toLowerCase();
          const parsedR = parseInt(String(rRaw ?? '').replace(/\D/g, ''), 10);
          const parsedB = parseInt(String(bRaw ?? '').replace(/\D/g, ''), 10);
          const parsedF = parseInt(String(fRaw ?? '').replace(/\D/g, ''), 10);
          const parsedS6 = parseInt(String(s6Raw ?? '').replace(/\D/g, ''), 10);
          const hasExplicitRaw = !isNaN(parsedR) || !isNaN(parsedB);
          const usableCompact = (!hasExplicitRaw || compactPair.isExplicitPair) ? compact : undefined;
          // Exact full normalized name match only (prevents sibling/surname collisions)
          const domMatch = domBatters.find((db) => db.name.toLowerCase() === bLower);
          const rVal = Math.max(!isNaN(parsedR) ? parsedR : (usableCompact?.runs ?? 0), domMatch?.runs || 0);
          const bVal = Math.max(!isNaN(parsedB) ? parsedB : (usableCompact?.balls ?? 0), domMatch?.balls || 0);
          const f4Val = Math.max(!isNaN(parsedF) ? parsedF : (usableCompact?.fours ?? 0), domMatch?.fours || 0);
          const s6Val = Math.max(!isNaN(parsedS6) ? parsedS6 : (usableCompact?.sixes ?? 0), domMatch?.sixes || 0);

          const idx = activeInn.decodedBat.findIndex((x: any) => (pId && x.pId === pId) || cleanNameClient(x.name).toLowerCase() === bLower);
          if (idx !== -1) {
            const cur = activeInn.decodedBat[idx];
            if (!cur.isOut) {
              activeInn.decodedBat[idx] = {
                ...cur,
                name: bName,
                runs: Math.max(cur.runs || 0, rVal),
                balls: Math.max(cur.balls || 0, bVal),
                fours: Math.max(cur.fours || 0, f4Val),
                sixes: Math.max(cur.sixes || 0, s6Val),
                yetToBat: false,
                wicketType: 'not out',
              };
            }
          } else {
            activeInn.decodedBat.push({ pId: pId || bName, name: bName, runs: rVal, balls: bVal, fours: f4Val, sixes: s6Val, isOut: false, yetToBat: false, wicketType: 'not out' });
          }
        };

        if (sv3?.p1f || sv3?.player_full_name1 || sv3?.pname1) {
          syncBatterFromSv3(sv3.p1f, sv3.player_full_name1 || sv3.pname1, sv3.run1 ?? sv3.r1, sv3.ball1 ?? sv3.b1, sv3.four1 ?? sv3.f1, sv3.six1 ?? sv3.s1, compactPair.half1);
        }
        if (sv3?.p2f || sv3?.player_full_name2 || sv3?.pname2) {
          syncBatterFromSv3(sv3.p2f, sv3.player_full_name2 || sv3.pname2, sv3.run2 ?? sv3.r2, sv3.ball2 ?? sv3.b2, sv3.four2 ?? sv3.f2, sv3.six2 ?? sv3.s2, compactPair.half2);
        }

        const sv3BowlerFallback = cleanNameClient(
          sv3?.bowler_full_name || sv3?.bname || (sv3?.b ? lookupPlayerName(String(sv3.b).split('.')[0]) : '')
        );
        const buildSv3FallbackWicketClient = (methodStr?: string) => {
          const mLow = String(methodStr || '').trim().toLowerCase();
          if (!mLow) return 'out';
          if (sv3BowlerFallback) {
            if (mLow === 'bowled') return `b ${sv3BowlerFallback}`;
            if (mLow === 'lbw') return `lbw b ${sv3BowlerFallback}`;
            if (mLow === 'caught & bowled') return `c & b ${sv3BowlerFallback}`;
            if (mLow === 'caught') return `caught b ${sv3BowlerFallback}`;
            if (mLow === 'stumped') return `st (wk) b ${sv3BowlerFallback}`;
            if (mLow === 'hit wicket') return `hit wicket b ${sv3BowlerFallback}`;
          }
          return mLow;
        };

        const sv3OnCreaseNameSet = new Set(
          [
            cleanNameClient(lookupPlayerName(sv3?.p1f || '') || String(sv3?.player_full_name1 || sv3?.pname1 || '')),
            cleanNameClient(lookupPlayerName(sv3?.p2f || '') || String(sv3?.player_full_name2 || sv3?.pname2 || '')),
          ]
            .map((n) => n.toLowerCase())
            .filter(Boolean)
        );
        const isBatterOnCreaseClient = (bObj: any) => {
          const idMatch = bObj.pId && onCreaseIds.includes(bObj.pId);
          const nameMatch = bObj.name && sv3OnCreaseNameSet.has(cleanNameClient(bObj.name).toLowerCase());
          return Boolean(idMatch || nameMatch);
        };

        const lwIdClient = typeof sv3?.lwfkey === 'string' ? sv3.lwfkey.replace(/^p_/, '').trim() : '';
        const lwNameNormClient = cleanNameClient(lastWicketBatter).toLowerCase();
        if (lwIdClient || lwNameNormClient) {
          for (let bi = 0; bi < activeInn.decodedBat.length; bi++) {
            const bObj = activeInn.decodedBat[bi];
            const matchesLw = (lwIdClient && bObj.pId === lwIdClient) || (lwNameNormClient && cleanNameClient(bObj.name).toLowerCase() === lwNameNormClient);
            if (matchesLw && !bObj.isOut && !isBatterOnCreaseClient(bObj)) {
              activeInn.decodedBat[bi] = {
                ...bObj,
                isOut: true,
                yetToBat: false,
                wicketType: (bObj.wicketType && bObj.wicketType !== 'not out' && bObj.wicketType !== 'out')
                  ? bObj.wicketType
                  : buildSv3FallbackWicketClient(lastWicketMethod),
              };
            }
          }
        }

        let curOutCountClient = activeInn.decodedBat.filter((bObj: any) => bObj.isOut).length;
        if (activeInn.innW > curOutCountClient && (onCreaseIds.length > 0 || sv3OnCreaseNameSet.size > 0)) {
          for (let bi = 0; bi < activeInn.decodedBat.length && curOutCountClient < activeInn.innW; bi++) {
            const bObj = activeInn.decodedBat[bi];
            if (!bObj.yetToBat && !bObj.isOut && !isBatterOnCreaseClient(bObj)) {
              activeInn.decodedBat[bi] = {
                ...bObj,
                isOut: true,
                yetToBat: false,
                wicketType: (bObj.wicketType && bObj.wicketType !== 'not out' && bObj.wicketType !== 'out')
                  ? bObj.wicketType
                  : buildSv3FallbackWicketClient(lastWicketMethod),
              };
              curOutCountClient++;
            }
          }
        }

        const upsertSv3Bw = (nameRaw: any, bwrRaw: any, ovRaw: any, ecoRaw: any, idRaw?: any) => {
          const bwName = cleanNameClient(nameRaw);
          const bwr = String(bwrRaw || '').trim();
          if (!bwName || isRawCrexCodeClient(bwName) || !bwr.includes('-')) return;
          const [wStr, rStr] = bwr.split('-');
          const wVal = parseInt(wStr, 10) || 0;
          const rVal = parseInt(rStr, 10) || 0;
          const ovStr = String(ovRaw || '0.0').replace(/[()]/g, '').trim();
          const [ow, ob] = ovStr.split('.');
          const bwBalls = (parseInt(ow || '0', 10) || 0) * bpo + (parseInt(ob || '0', 10) || 0);
          const econ = bwBalls > 0 ? (rVal / (bwBalls / bpo)).toFixed(2) : String(ecoRaw || '0.00');
          const pId = String(idRaw || '').split('.')[0].replace(/^p_/, '').trim();
          const idx = activeInn.decodedBowl.findIndex((b: any) => (pId && b.pId === pId) || cleanNameClient(b.name).toLowerCase() === bwName.toLowerCase());
          if (idx !== -1) {
            if (bwBalls >= (activeInn.decodedBowl[idx].balls || 0)) {
              activeInn.decodedBowl[idx] = { ...activeInn.decodedBowl[idx], name: bwName, wickets: wVal, runs: rVal, balls: bwBalls, overs: ovStr, economy: econ };
            }
          } else {
            activeInn.decodedBowl.push({ pId: pId || bwName, name: bwName, wickets: wVal, runs: rVal, balls: bwBalls, overs: ovStr, maidens: 0, economy: econ });
          }
        };
        if (sv3?.q && typeof sv3.q === 'string' && sv3.q.includes('.')) {
          const dq = decodeBowler(sv3.q);
          if (!dq.isRaw) upsertSv3Bw(dq.name, `${dq.wickets}-${dq.runs}`, dq.overs, dq.economy, dq.pId);
        }
        if (sv3?.lbname && sv3?.lbwicket) upsertSv3Bw(sv3.lbname, sv3.lbwicket, sv3.lbover, undefined);
        if (sv3?.lbname2 && sv3?.lbwicket2) upsertSv3Bw(sv3.lbname2, sv3.lbwicket2, sv3.lbover2, undefined);
        if ((sv3?.bowler_full_name || sv3?.bname) && sv3?.bwr) upsertSv3Bw(sv3.bowler_full_name || sv3.bname, sv3.bwr, sv3.bover, sv3.beco, sv3.b);

        for (const inn of inns) {
          const cleanBat = inn.decodedBat.map(({ pId: _p, isRaw: _r, ...rest }: any) => rest);
          const cleanBowl = inn.decodedBowl.map(({ pId: _p, isRaw: _r, balls: _b, ...rest }: any) => rest);
          if (inn.isT1) {
            if (cleanBat.length > 0) { team1BattingStats = cleanBat; playerList1 = cleanBat.map((p: any) => p.name); }
            if (cleanBowl.length > 0) team1BowlingStats = cleanBowl;
            if (inn.innFmt && inn.started) team1Score = inn.innFmt;
          } else {
            if (cleanBat.length > 0) { team2BattingStats = cleanBat; playerList2 = cleanBat.map((p: any) => p.name); }
            if (cleanBowl.length > 0) team2BowlingStats = cleanBowl;
            if (inn.innFmt && inn.started) team2Score = inn.innFmt;
          }
        }

        if (inns.length >= 2 && inns[0].started) {
          firstInningsScore = inns[0].innFmt;
          if (inns[0].innR > 0) target = inns[0].innR + 1;
        }
        battingTeam = activeInn.isT1 ? team1 : team2;
        bowlingTeam = activeInn.isT1 ? team2 : team1;
        score = activeInn.innR;
        wickets = activeInn.innW;
        overs = activeInn.innOw;
        ballsInOver = activeInn.innOb;

        const cleanActiveBat = activeInn.decodedBat.map(({ pId: _p, isRaw: _r, ...rest }: any) => rest);
        const notOuts = activeInn.decodedBat.map((b: any, i: number) => ({ ...b, i })).filter((b: any) => !b.isOut && !b.yetToBat);
        if (onCreaseIds[0]) {
          const idx1 = activeInn.decodedBat.findIndex((b: any) => !b.isOut && b.pId === onCreaseIds[0]);
          if (idx1 !== -1) activeBatsman1Idx = idx1;
        }
        if (onCreaseIds[1]) {
          const idx2 = activeInn.decodedBat.findIndex((b: any, i: number) => i !== activeBatsman1Idx && !b.isOut && b.pId === onCreaseIds[1]);
          if (idx2 !== -1) activeBatsman2Idx = idx2;
        }
        if (activeBatsman1Idx === undefined && notOuts[0]) activeBatsman1Idx = notOuts[0].i;
        if (activeBatsman2Idx === undefined) {
          const second = notOuts.find((n: any) => n.i !== activeBatsman1Idx);
          if (second) activeBatsman2Idx = second.i;
        }
        if (Number(sv3?.os2) === 1 && Number(sv3?.os1) !== 1) onStrikeIdx = 1;
        else if (Number(sv3?.os1) === 1) onStrikeIdx = 0;

        for (const no of notOuts.slice(0, 2)) {
          batsmen.push({ name: no.name, runs: no.runs, balls: no.balls, fours: no.fours, sixes: no.sixes, isOut: false });
        }
        if (activeInn.decodedBowl.length > 0) {
          const lastBw = activeInn.decodedBowl[activeInn.decodedBowl.length - 1];
          bowler = lastBw.name;
          liveBowlerStats = { name: lastBw.name, wickets: lastBw.wickets, runs: lastBw.runs, overs: lastBw.overs, maidens: lastBw.maidens, economy: lastBw.economy };
        }

        const enrichedOversRes = enrichRecentOversWithDismissals({
          recentOvers: recentOvers.length > 0 ? recentOvers : undefined,
          recentBalls,
          battingStats: cleanActiveBat,
          lastWicketBatter,
          lastWicketMethod,
          activeBowlerName: bowler,
          useShortCodes: false,
        });
        const finalRecentOvers = enrichedOversRes.recentOvers;
        const finalRecentBalls = enrichedOversRes.recentBalls || recentBalls;
        let finalLiveBallEvent = liveBallEvent;
        if (finalLiveBallEvent && isGenericWicketToken(finalLiveBallEvent)) {
          const fallbackMethod = classifyCricketDismissalLabel(lastWicketMethod) ||
            classifyCricketDismissalLabel(finalRecentBalls[finalRecentBalls.length - 1]);
          if (fallbackMethod) finalLiveBallEvent = fallbackMethod;
        }

        return {
          success: true,
          sport: 'cricket',
          team1: team1 || 'Team 1',
          team2: team2 || 'Team 2',
          battingTeam: battingTeam || team1,
          bowlingTeam: bowlingTeam || team2,
          score,
          wickets,
          overs,
          ballsInOver,
          totalBalls: overs * bpo + ballsInOver,
          maxOvers,
          format,
          target,
          firstInningsScore,
          firstInningsTotalScore: firstInningsScore,
          team1Score,
          team2Score,
          statusText: statusText || `${team1 || 'Team 1'} vs ${team2 || 'Team 2'}`,
          recentBalls: finalRecentBalls,
          recentOvers: finalRecentOvers && finalRecentOvers.length > 0 ? finalRecentOvers : undefined,
          lastBallSymbol: finalRecentBalls[finalRecentBalls.length - 1],
          liveBallEvent: finalLiveBallEvent,
          batsmen: batsmen.length > 0 ? batsmen : undefined,
          battingStats: cleanActiveBat.length > 0 ? cleanActiveBat : undefined,
          team1BattingStats: team1BattingStats.length > 0 ? team1BattingStats : undefined,
          team2BattingStats: team2BattingStats.length > 0 ? team2BattingStats : undefined,
          team1BowlingStats: team1BowlingStats.length > 0 ? team1BowlingStats : undefined,
          team2BowlingStats: team2BowlingStats.length > 0 ? team2BowlingStats : undefined,
          playerList1: playerList1.length > 0 ? playerList1 : undefined,
          playerList2: playerList2.length > 0 ? playerList2 : undefined,
          activeBatsman1Idx,
          activeBatsman2Idx,
          onStrikeIdx,
          bowler,
          liveBowlerStats,
          lastWicketBatter,
          lastWicketMethod,
          isUpcoming,
          isFinished,
          matchStartTime,
          matchStartTimeIso,
          lastUpdated: new Date().toLocaleTimeString(),
          isClientFallback: true,
        };
      }
    }

    // 2. __NEXT_DATA__ JSON fallback
    const nextDataEl = doc.getElementById('__NEXT_DATA__');
    if (nextDataEl && nextDataEl.textContent) {
      try {
        const parsed = JSON.parse(nextDataEl.textContent);
        const pageProps = parsed?.props?.pageProps;
        const liveInfo = pageProps?.liveScoreData || pageProps?.matchData || pageProps?.initialData || pageProps?.matchInfo;
        if (liveInfo) {
          const t1 = liveInfo.team1?.name || liveInfo.team1Name || team1 || 'Team 1';
          const t2 = liveInfo.team2?.name || liveInfo.team2Name || team2 || 'Team 2';
          const battingTeam = liveInfo.currentBattingTeam || liveInfo.battingTeam || t1;
          const bowlingTeam = battingTeam === t1 ? t2 : t1;
          const score = Number(liveInfo.currentScore ?? liveInfo.score ?? 0);
          const wickets = Number(liveInfo.currentWickets ?? liveInfo.wickets ?? 0);
          const overs = Number(liveInfo.currentOvers ?? liveInfo.overs ?? 0);
          const ballsInOver = Number(liveInfo.ballsInOver ?? 0);
          return {
            success: true,
            sport: 'cricket',
            team1: t1,
            team2: t2,
            battingTeam,
            bowlingTeam,
            score,
            wickets,
            overs,
            ballsInOver,
            totalBalls: Math.round(overs * 6) + ballsInOver,
            target: liveInfo.target,
            firstInningsScore: liveInfo.firstInningsScore,
            statusText: liveInfo.status || liveInfo.matchStatus || `${t1} vs ${t2}`,
            recentBalls: liveInfo.recentBalls || [],
            isUpcoming: Boolean(liveInfo.isUpcoming || liveInfo.status === 'upcoming'),
            isFinished: Boolean(liveInfo.isFinished || liveInfo.status === 'completed'),
            lastUpdated: new Date().toLocaleTimeString(),
            isClientFallback: true,
          };
        }
      } catch {}
    }

    // 3. Generic DOM text scraping fallback
    const scoreMatches = Array.from(bodyText.matchAll(/([A-Z]{2,15}|\b[A-Z][a-zA-Z\s]{1,15})\s*[:\-]?\s*(\d{1,3})(?:\/(\d{1,2}))?\s*(?:\((\d{1,2}(?:\.\d)?)\s*(?:ov|overs)?\))?/gi));
    if (scoreMatches.length > 0) {
      const primary = scoreMatches[scoreMatches.length - 1];
      const batTeam = primary[1]?.trim() || team1 || 'Team 1';
      const runs = parseInt(primary[2] || '0', 10);
      const wkts = primary[3] ? parseInt(primary[3], 10) : 0;
      const ovStr = primary[4] || '0.0';
      const [ovPart, ballPart] = ovStr.split('.').map((n) => parseInt(n || '0', 10));
      const statusMatch = bodyText.match(/(?:need\s+\d+\s+runs\s+in\s+\d+\s+balls|opt\s+to\s+(?:bowl|bat)|won\s+by\s+\d+\s+(?:runs|wickets)|match\s+yet\s+to\s+begin|toss\s+delayed|innings\s+break)/i);
      const statusText = statusMatch ? statusMatch[0] : `${team1 || batTeam} vs ${team2 || 'Team 2'}`;
      return {
        success: true,
        sport: 'cricket',
        team1: team1 || batTeam,
        team2: team2 || (batTeam === team1 ? 'Team 2' : team1),
        battingTeam: batTeam,
        bowlingTeam: batTeam === team1 ? team2 : team1,
        score: runs,
        wickets: wkts,
        overs: ovPart,
        ballsInOver: ballPart || 0,
        totalBalls: ovPart * 6 + (ballPart || 0),
        firstInningsScore: scoreMatches.length >= 2 ? `${scoreMatches[0][2]}${scoreMatches[0][3] ? '/' + scoreMatches[0][3] : ''}` : undefined,
        statusText,
        recentBalls: [],
        isUpcoming: /yet to begin|not started|scheduled/i.test(statusText),
        isFinished: /won by|match ended|completed/i.test(statusText),
        lastUpdated: new Date().toLocaleTimeString(),
        isClientFallback: true,
      };
    }
  } catch {}

  return null;
}

/**
 * Extract football team names from any Sofascore / FotMob / Flashscore / ESPN / 365Scores / LiveScore URL
 */
const CLIENT_KNOWN_MULTIWORD_FOOTBALL_TEAMS = [
  'brighton-and-hove-albion', 'wolverhampton-wanderers', 'bosnia-and-herzegovina',
  'paris-saint-germain', 'fatsa-belediyespor', 'sebat-genclikspor', 'republic-of-ireland',
  'manchester-united', 'borussia-dortmund', 'tottenham-hotspur', 'nottingham-forest',
  'bashundhara-kings', 'yeni-malatyaspor', 'bayer-leverkusen', 'newcastle-united',
  'sheffield-united', 'northern-ireland', 'fatih-karagumruk', 'adana-demirspor',
  'alanya-1221-fsk', 'atletico-madrid', 'manchester-city', 'west-ham-united',
  'athletic-bilbao', 'north-macedonia', 'alanya-1221-fk', 'crystal-palace',
  'leicester-city', 'rayo-vallecano', 'czech-republic', 'dhaka-abahani',
  'orduspor-1967', 'bayern-munich', 'real-sociedad', 'athletic-club',
  'united-states', 'kars-36-spor', 'gaziantep-fk', 'aston-villa',
  'inter-miami', 'inter-milan', 'real-madrid', 'al-nassr', 'al-hilal',
  'mahar-united', 'hantharwady-united', 'fc-alashkert', 'urartu-fc', 'fc-urartu',
  'south-korea', 'saudi-arabia', 'new-zealand', 'costa-rica', 'ivory-coast', 'south-africa',
];

function isValidClientFootballName(s?: string): boolean {
  return Boolean(
    s &&
    !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|দল\s*[এবি১২12]|tm[12ab]|t[12]|home|away|match\s*\d*)$/i.test(s.trim())
  );
}

function formatClientSlugTeam(slug: string): string {
  return slug
    .replace(/-/g, ' ')
    .trim()
    .replace(/\b\w/g, (l) => l.toUpperCase());
}

export function extractFootballTeamsFromUrlClient(inputUrl: string): { team1: string; team2: string; fromUrl: boolean } {
  try {
    const cleanScheme = inputUrl.split('#')[0].split('?')[0].trim().replace(/^[a-z0-9]+:\/\//i, '');
    const parts = cleanScheme.split('/').filter(Boolean);
    const ignoreSegments = new Set([
      'www.sofascore.com', 'sofascore.com', 'www.fotmob.com', 'fotmob.com',
      'www.flashscore.com', 'flashscore.com', 'flashscore.mobi', 'www.flashscore.in', 'flashscore.in',
      'www.livescore.com', 'livescore.com', 'www.goal.com', 'goal.com',
      'onefootball.com', 'www.onefootball.com', 'www.365scores.com', '365scores.com',
      'www.espn.com', 'espn.com', 'm.espn.com', 'www.aiscore.com', 'aiscore.com',
      'www.besoccer.com', 'besoccer.com', 'www.soccerway.com', 'soccerway.com',
      'www.futbol24.com', 'futbol24.com',
      'en', 'en-us', 'en-gb', 'bn', 'es', 'pt', 'de', 'fr', 'it',
      'football', 'soccer', 'match', 'matches', 'game', 'games', 'scores',
      'live', 'fixtures', 'results', 'h2h', 'summary', 'lineups', 'stats',
      'tracker', 'tournament', 'tournaments', 'event', 'events',
      'spain', 'england', 'italy', 'germany', 'france', 'europe', 'world',
      'south-america', 'asia', 'international', 'laliga', 'la-liga',
      'premier-league', 'english-premier-league', 'champions-league',
      'uefa-champions-league', 'serie-a', 'bundesliga', 'ligue-1',
      'copa-america', 'saudi-pro-league', 'mls', 'club-friendly-games',
      'world-cup', 'euro', 'uefa-nations-league', 'nations-league',
    ]);

    const hyphenCandidates = parts.filter((seg) => {
      const lower = seg.toLowerCase();
      if (ignoreSegments.has(lower)) return false;
      if (/^\d+$/.test(seg)) return false;
      if (!seg.includes('-')) return false;
      return true;
    });

    const vsSegment = hyphenCandidates.find((s) => /-vs-|-v-/i.test(s));
    const chosenSlug = (vsSegment || hyphenCandidates[hyphenCandidates.length - 1] || '')
      .replace(/-(?:live|scores?|match|updates?|preview|highlights?|stream|today|upcoming|not-started)$/gi, '')
      .replace(/(?:-|_)\d{5,}$/g, '')
      .toLowerCase();

    if (!chosenSlug) {
      return { team1: 'Team 1', team2: 'Team 2', fromUrl: false };
    }

    if (/-vs-|-v-/i.test(chosenSlug)) {
      const [raw1, raw2] = chosenSlug.split(/-vs-|-v-/i);
      const t1 = formatClientSlugTeam(raw1 || '');
      const t2 = formatClientSlugTeam(raw2 || '');
      if (t1 && t2) return { team1: t1, team2: t2, fromUrl: true };
    }

    for (const known of CLIENT_KNOWN_MULTIWORD_FOOTBALL_TEAMS) {
      if (chosenSlug.startsWith(known + '-')) {
        const rest = chosenSlug.slice(known.length + 1);
        if (rest) return { team1: formatClientSlugTeam(known), team2: formatClientSlugTeam(rest), fromUrl: true };
      }
      if (chosenSlug.endsWith('-' + known)) {
        const first = chosenSlug.slice(0, chosenSlug.length - known.length - 1);
        if (first) return { team1: formatClientSlugTeam(first), team2: formatClientSlugTeam(known), fromUrl: true };
      }
    }

    const rawWords = chosenSlug.split('-').filter(Boolean);
    const mergedWords: string[] = [];
    const prefixSet = new Set(['fc', 'ac', 'as', 'cf', 'sc', 'fk', 'sk', 'cd', 'ud', 'sd', 'ca', 'nk', 'hnk', 'afc', 'real', 'inter', 'dinamo', 'dynamo', 'spartak', 'lokomotiv', 'athletic', 'atletico', 'sporting', 'royal']);
    const suffixRegex = /^(?:spor|belediyespor|fsk|fk|sk|fc|cf|sc|fa|as|club|united|city|town|rovers|wanderers|albion|hotspur|athletic|u17|u19|u20|u21|u23|women)$/i;
    let pendingPrefix = '';
    for (let i = 0; i < rawWords.length; i++) {
      const w = rawWords[i];
      if (/^\d+$/.test(w) && mergedWords.length > 0) {
        mergedWords[mergedWords.length - 1] = `${mergedWords[mergedWords.length - 1]}-${w}`;
      } else if (suffixRegex.test(w) && mergedWords.length > 0 && !pendingPrefix) {
        if (
          /^(?:fc|ac|as|cf|sc|fk|sk)$/i.test(w) &&
          i < rawWords.length - 1 &&
          !suffixRegex.test(rawWords[i + 1]) &&
          mergedWords.length === 1 &&
          i >= 2
        ) {
          pendingPrefix = w;
        } else {
          mergedWords[mergedWords.length - 1] = `${mergedWords[mergedWords.length - 1]}-${w}`;
        }
      } else if (prefixSet.has(w) && i < rawWords.length - 1 && !pendingPrefix) {
        pendingPrefix = w;
      } else if (pendingPrefix) {
        mergedWords.push(`${pendingPrefix}-${w}`);
        pendingPrefix = '';
      } else {
        mergedWords.push(w);
      }
    }
    if (pendingPrefix) mergedWords.push(pendingPrefix);

    if (mergedWords.length >= 2) {
      const mid = Math.ceil(mergedWords.length / 2);
      return {
        team1: formatClientSlugTeam(mergedWords.slice(0, mid).join('-')),
        team2: formatClientSlugTeam(mergedWords.slice(mid).join('-')),
        fromUrl: true,
      };
    }
  } catch {}
  return { team1: 'Team 1', team2: 'Team 2', fromUrl: false };
}

function cleanFootballAscii(s: string): string {
  return String(s || '')
    .replace(/[ıİ]/g, 'i')
    .replace(/[ğĞ]/g, 'g')
    .replace(/[üÜ]/g, 'u')
    .replace(/[şŞ]/g, 's')
    .replace(/[öÖ]/g, 'o')
    .replace(/[çÇ]/g, 'c')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const CLIENT_GENERIC_FB_NORMS = new Set([
  'team1', 'team2', 'united', 'city', 'town', 'rovers', 'wanderers', 'athletic',
  'albion', 'county', 'olympic', 'real', 'inter', 'dynamo', 'dinamo', 'sparta',
  'spor', 'belediye', 'belediyespor', 'fc', 'sc', 'fk', 'sk', 'ac', 'as', 'cf',
]);

function normalizeFootballClientTeam(s: string): string {
  return cleanFootballAscii(s)
    .replace(/\b(?:fc|cf|sc|afc|ac|club|de|cd|ud|rcd|fk|nk|hnk|sk|bk|as|fsk|sporting)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

let clientEspnCache: { time: number; events: any[] } = { time: 0, events: [] };
let client365GamesCache: { time: number; games: any[] } = { time: 0, games: [] };
let clientLiveScoreCache: { time: number; stages: any[] } = { time: 0, stages: [] };

/**
 * Direct ESPN Soccer client resolver (ESPN supports Access-Control-Allow-Origin: *)
 */
async function fetchClientEspnSoccer(
  targetUrl: string,
  hintTeam1?: string,
  hintTeam2?: string
): Promise<ClientParsedLiveScore | null> {
  try {
    const now = Date.now();
    const espnGameIdMatch = targetUrl.match(/(?:\/gameId\/|[?&](?:gameId|eventId|event)=)(\d{5,12})/i);
    const espnGameId = espnGameIdMatch ? espnGameIdMatch[1] : '';

    if (!clientEspnCache.events.length || now - clientEspnCache.time > 4000) {
      const today = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
      const [mainData, todayData] = await Promise.all([
        fetchJsonWithCorsFallback('https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500', 4000),
        fetchJsonWithCorsFallback(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500&dates=${today}`, 4000),
      ]);
      const seen = new Set<string>();
      const merged: any[] = [];
      for (const src of [mainData?.events, todayData?.events]) {
        if (Array.isArray(src)) {
          for (const ev of src) {
            if (ev?.id && !seen.has(String(ev.id))) {
              seen.add(String(ev.id));
              merged.push(ev);
            }
          }
        }
      }
      if (merged.length > 0) {
        clientEspnCache = { time: now, events: merged };
      }
    }

    let matchedEvent: any = espnGameId
      ? clientEspnCache.events.find((ev) => String(ev.id) === espnGameId) || null
      : null;

    if (!matchedEvent && espnGameId) {
      const sumData = await fetchJsonWithCorsFallback(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${espnGameId}`,
        4500
      );
      const hdrComp = sumData?.header?.competitions?.[0];
      if (hdrComp && Array.isArray(hdrComp.competitors) && hdrComp.competitors.length >= 2) {
        matchedEvent = {
          id: espnGameId,
          date: hdrComp.date,
          competitions: [{ ...hdrComp, venue: sumData?.gameInfo?.venue || hdrComp.venue }],
          _preloadedSummary: sumData,
        };
      }
    }

    const { team1: extT1, team2: extT2, fromUrl } = extractFootballTeamsFromUrlClient(targetUrl);
    const t1Raw = fromUrl && extT1 !== 'Team 1' ? extT1 : (isValidClientFootballName(hintTeam1) ? hintTeam1!.trim() : extT1);
    const t2Raw = fromUrl && extT2 !== 'Team 2' ? extT2 : (isValidClientFootballName(hintTeam2) ? hintTeam2!.trim() : extT2);
    const n1 = normalizeFootballClientTeam(t1Raw);
    const n2 = normalizeFootballClientTeam(t2Raw);

    const doesTeamMatch = (compTeam: any, targetNorm: string): boolean => {
      if (!targetNorm || CLIENT_GENERIC_FB_NORMS.has(targetNorm) || targetNorm.length < 3) return false;
      const names = [compTeam?.displayName, compTeam?.shortDisplayName, compTeam?.name, compTeam?.location, compTeam?.abbreviation].filter(Boolean);
      for (const cand of names) {
        const normCand = normalizeFootballClientTeam(String(cand));
        if (!normCand || normCand.length < 3 || CLIENT_GENERIC_FB_NORMS.has(normCand)) continue;
        if (normCand === targetNorm || (normCand.length >= 4 && targetNorm.length >= 4 && (normCand.includes(targetNorm) || targetNorm.includes(normCand)))) {
          return true;
        }
      }
      return false;
    };

    if (!matchedEvent && n1 && n2 && !CLIENT_GENERIC_FB_NORMS.has(n1) && !CLIENT_GENERIC_FB_NORMS.has(n2)) {
      const hits = clientEspnCache.events.filter((ev) => {
        const competitors = ev.competitions?.[0]?.competitors || [];
        if (competitors.length < 2) return false;
        const c0 = competitors[0]?.team;
        const c1 = competitors[1]?.team;
        return (doesTeamMatch(c0, n1) && doesTeamMatch(c1, n2)) || (doesTeamMatch(c0, n2) && doesTeamMatch(c1, n1));
      });
      if (hits.length > 0) {
        matchedEvent = hits.find((ev) => String((ev.competitions?.[0]?.status || ev?.status)?.type?.state || '').toLowerCase() === 'in') || hits[0];
      }
    }

    if (!matchedEvent) return null;

    const parseScore = (compObj: any): number => {
      const raw = compObj?.score;
      if (typeof raw === 'number') return Math.round(raw);
      if (typeof raw === 'string') return parseInt(raw, 10) || 0;
      if (raw && typeof raw === 'object') return parseInt(String(raw.displayValue ?? raw.value ?? 0), 10) || 0;
      return 0;
    };

    const comp = matchedEvent.competitions?.[0];
    const competitors = comp?.competitors || [];
    const homeComp = competitors.find((c: any) => c.homeAway === 'home') || competitors[0];
    const awayComp = competitors.find((c: any) => c.homeAway === 'away') || competitors[1];
    const fTeam1 = homeComp?.team?.displayName || homeComp?.team?.name || t1Raw || 'Home';
    const fTeam2 = awayComp?.team?.displayName || awayComp?.team?.name || t2Raw || 'Away';
    let fScore1 = parseScore(homeComp);
    let fScore2 = parseScore(awayComp);

    const statusObj = comp?.status || matchedEvent?.status;
    const state = String(statusObj?.type?.state || 'in').toLowerCase();
    const shortDetail = String(statusObj?.type?.shortDetail || statusObj?.displayClock || '');
    const statusName = String(statusObj?.type?.name || '').toUpperCase();
    const periodNum = Number(statusObj?.period || 1);
    const isUpcoming = state === 'pre';
    const isFinished = state === 'post' || Boolean(statusObj?.type?.completed) || statusName.includes('FINAL') || statusName.includes('FULL_TIME');
    let fMinute = 'Live';
    let fPeriod = '2H';
    if (isUpcoming) {
      fMinute = 'Upcoming';
      fPeriod = 'Not started';
    } else if (isFinished) {
      fMinute = 'FT';
      fPeriod = 'FT';
    } else if (statusName.includes('HALFTIME') || shortDetail.toUpperCase() === 'HT') {
      fMinute = 'HT';
      fPeriod = 'HT';
    } else {
      fMinute = statusObj?.displayClock || shortDetail || (periodNum === 1 ? '1H' : '2H');
      fPeriod = periodNum === 1 ? '1H' : periodNum === 2 ? '2H' : 'ET';
    }

    let matchStartTime: string | undefined;
    let matchStartTimeIso: string | undefined;
    if (matchedEvent.date) {
      const d = new Date(matchedEvent.date);
      if (!isNaN(d.getTime())) {
        matchStartTimeIso = d.toISOString();
        matchStartTime =
          d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
          ', ' +
          d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      }
    }

    const homeTeamId = homeComp?.team?.id || homeComp?.id;
    const details = Array.isArray(comp?.details) ? comp.details : [];
    const formatMin = (m?: string) => (m ? String(m).trim().replace(/['’]\s*\+\s*(\d+)\s*['’]?/, "+$1'") : "45'");
    let footballGoals = details
      .filter((d: any) => Boolean(d.scoringPlay))
      .map((d: any, idx: number) => ({
        id: `espn-goal-${idx}`,
        minute: formatMin(d.clock?.displayValue),
        player: d.athletesInvolved?.[0]?.displayName || d.athletesInvolved?.[0]?.shortName || 'Goal',
        team: (String(d.team?.id) === String(homeTeamId) ? 'team1' : 'team2') as 'team1' | 'team2',
        isPenalty: Boolean(d.penaltyKick),
        isOwnGoal: Boolean(d.ownGoal),
      }));

    if (!isUpcoming && footballGoals.length === 0 && matchedEvent.id) {
      const sumData =
        matchedEvent._preloadedSummary ||
        (await fetchJsonWithCorsFallback(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${matchedEvent.id}`, 4000));
      const keyEvents = Array.isArray(sumData?.keyEvents) ? sumData.keyEvents : [];
      if (keyEvents.length > 0) {
        footballGoals = keyEvents
          .filter((k: any) => Boolean(k.scoringPlay))
          .map((k: any, idx: number) => ({
            id: `espn-goal-sum-${idx}`,
            minute: formatMin(k.clock?.displayValue),
            player: k.participants?.[0]?.athlete?.displayName || k.participants?.[0]?.athlete?.shortName || 'Goal',
            team: (String(k.team?.id) === String(homeTeamId) ? 'team1' : 'team2') as 'team1' | 'team2',
            isPenalty: /penalty/i.test(String(k.text || k.type?.text || '')),
            isOwnGoal: /own\s*goal/i.test(String(k.text || k.type?.text || '')),
          }));
      }
      const headerComp = sumData?.header?.competitions?.[0];
      if (headerComp && Array.isArray(headerComp.competitors)) {
        const sumHome = headerComp.competitors.find((c: any) => c.homeAway === 'home') || headerComp.competitors[0];
        const sumAway = headerComp.competitors.find((c: any) => c.homeAway === 'away') || headerComp.competitors[1];
        if (sumHome?.score !== undefined) fScore1 = parseScore(sumHome);
        if (sumAway?.score !== undefined) fScore2 = parseScore(sumAway);
      }
    }

    return {
      success: true,
      sport: 'football',
      team1: fTeam1,
      team2: fTeam2,
      footballScore1: fScore1,
      footballScore2: fScore2,
      footballMinute: fMinute,
      footballPeriod: fPeriod,
      isUpcoming,
      isFinished,
      matchStartTime,
      matchStartTimeIso,
      footballGoals,
      footballVenue: comp?.venue?.fullName || 'Official Stadium',
      statusText: isUpcoming
        ? `Match yet to begin${matchStartTime ? ` • Starts at ${matchStartTime}` : ''}`
        : isFinished
          ? `Finished • Full Time (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`
          : `${fPeriod} • ${fMinute} (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`,
      lastUpdated: new Date().toLocaleTimeString(),
      isClientFallback: true,
    };
  } catch {
    return null;
  }
}

/**
 * Direct 365Scores client resolver (365Scores supports Access-Control-Allow-Origin: *)
 */
async function fetchClient365ScoresSoccer(
  targetUrl: string,
  hintTeam1?: string,
  hintTeam2?: string
): Promise<ClientParsedLiveScore | null> {
  try {
    const now = Date.now();
    if (!client365GamesCache.games.length || now - client365GamesCache.time > 4000) {
      const [allRes, curRes] = await Promise.all([
        fetchJsonWithCorsFallback('https://webws.365scores.com/web/games/allscores/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&sports=1', 4200),
        fetchJsonWithCorsFallback('https://webws.365scores.com/web/games/current/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&sports=1', 3800),
      ]);
      const seen = new Set<number>();
      const combined: any[] = [];
      for (const list of [curRes?.games, allRes?.games]) {
        if (Array.isArray(list)) {
          for (const g of list) {
            if (g?.id && !seen.has(Number(g.id))) {
              seen.add(Number(g.id));
              combined.push(g);
            }
          }
        }
      }
      if (combined.length > 0) {
        client365GamesCache = { time: now, games: combined };
      }
    }

    const { team1: extT1, team2: extT2, fromUrl } = extractFootballTeamsFromUrlClient(targetUrl);
    const t1Raw = fromUrl && extT1 !== 'Team 1' ? extT1 : (isValidClientFootballName(hintTeam1) ? hintTeam1!.trim() : extT1);
    const t2Raw = fromUrl && extT2 !== 'Team 2' ? extT2 : (isValidClientFootballName(hintTeam2) ? hintTeam2!.trim() : extT2);

    const n1 = normalizeFootballClientTeam(t1Raw);
    const n2 = normalizeFootballClientTeam(t2Raw);

    const s365GameIdMatch = targetUrl.toLowerCase().includes('365scores')
      ? targetUrl.match(/(?:\/|-)(\d{6,10})(?:$|\?|#|\/)/) || targetUrl.match(/[?&]gameId=(\d{5,10})/i)
      : null;
    const explicitGameId = s365GameIdMatch ? Number(s365GameIdMatch[1]) : 0;

    if (!explicitGameId && (!n1 || CLIENT_GENERIC_FB_NORMS.has(n1)) && (!n2 || CLIENT_GENERIC_FB_NORMS.has(n2))) {
      return null;
    }

    const doesCompMatch = (comp: any, targetNorm: string): boolean => {
      if (!comp || !targetNorm || targetNorm.length < 3 || CLIENT_GENERIC_FB_NORMS.has(targetNorm)) return false;
      for (const cand of [comp.name, comp.shortName, comp.symbolicName, comp.nameForURL].filter(Boolean)) {
        const cn = normalizeFootballClientTeam(String(cand));
        if (!cn || cn.length < 3 || CLIENT_GENERIC_FB_NORMS.has(cn)) continue;
        if (cn === targetNorm || (cn.length >= 4 && targetNorm.length >= 4 && (cn.includes(targetNorm) || targetNorm.includes(cn)))) {
          return true;
        }
      }
      return false;
    };

    const hasBoth = Boolean(n1 && n2 && !CLIENT_GENERIC_FB_NORMS.has(n1) && !CLIENT_GENERIC_FB_NORMS.has(n2));
    let matchedGame: any = explicitGameId
      ? client365GamesCache.games.find((g) => Number(g?.id) === explicitGameId) || null
      : null;

    const searchPool = (gamesList: any[]) => {
      const bothHits: any[] = [];
      for (const g of gamesList) {
        if (!g?.homeCompetitor || !g?.awayCompetitor) continue;
        if (
          (doesCompMatch(g.homeCompetitor, n1) && doesCompMatch(g.awayCompetitor, n2)) ||
          (doesCompMatch(g.homeCompetitor, n2) && doesCompMatch(g.awayCompetitor, n1))
        ) {
          bothHits.push(g);
        }
      }
      if (bothHits.length > 0) {
        return bothHits.find((g) => g.statusGroup === 3) || bothHits[0];
      }
      return null;
    };

    if (!matchedGame && hasBoth) {
      matchedGame = searchPool(client365GamesCache.games);
    }

    if (!matchedGame && (n1 || n2)) {
      const searchTerms = [t1Raw, t2Raw].filter((q) => isValidClientFootballName(q) && q.length >= 3 && !CLIENT_GENERIC_FB_NORMS.has(normalizeFootballClientTeam(q)));
      for (const term of searchTerms) {
        if (matchedGame) break;
        const sData = await fetchJsonWithCorsFallback(
          `https://webws.365scores.com/web/search/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&query=${encodeURIComponent(term)}`,
          3800
        );
        const soccerComp = (sData?.competitors || []).find((c: any) => c.sportId === 1);
        if (soccerComp?.id) {
          const [cCur, cRes, cFix] = await Promise.all([
            fetchJsonWithCorsFallback(`https://webws.365scores.com/web/games/current/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&competitors=${soccerComp.id}`, 3500),
            fetchJsonWithCorsFallback(`https://webws.365scores.com/web/games/results/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&competitors=${soccerComp.id}`, 3500),
            fetchJsonWithCorsFallback(`https://webws.365scores.com/web/games/fixtures/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&competitors=${soccerComp.id}`, 3500),
          ]);
          const compGames = [...(cCur?.games || []), ...(cRes?.games || []), ...(cFix?.games || [])];
          if (hasBoth) {
            matchedGame = searchPool(compGames);
          } else if (compGames.length > 0) {
            matchedGame = compGames.find((g) => g.statusGroup === 3) || compGames[0];
          }
        }
      }
    }

    if (!matchedGame && explicitGameId) {
      matchedGame = { id: explicitGameId };
    }
    if (!matchedGame) return null;

    let detailedGame = matchedGame;
    const gameId = Number(matchedGame.id);
    if (gameId) {
      const dData = await fetchJsonWithCorsFallback(
        `https://webws.365scores.com/web/game/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&gameId=${gameId}`,
        3500
      );
      if (dData?.game) detailedGame = dData.game;
    }

    const homeComp = detailedGame.homeCompetitor || matchedGame.homeCompetitor;
    const awayComp = detailedGame.awayCompetitor || matchedGame.awayCompetitor;
    const fTeam1 = homeComp?.name || (isValidClientFootballName(t1Raw) ? t1Raw : 'Home');
    const fTeam2 = awayComp?.name || (isValidClientFootballName(t2Raw) ? t2Raw : 'Away');
    const rawS1 = Number(homeComp?.score);
    const rawS2 = Number(awayComp?.score);
    const fScore1 = !isNaN(rawS1) && rawS1 >= 0 ? Math.round(rawS1) : 0;
    const fScore2 = !isNaN(rawS2) && rawS2 >= 0 ? Math.round(rawS2) : 0;

    const statusGroup = Number(detailedGame.statusGroup || matchedGame.statusGroup || 3);
    const statusTextRaw = String(detailedGame.statusText || matchedGame.statusText || '');
    const shortStatusRaw = String(detailedGame.shortStatusText || matchedGame.shortStatusText || '');
    const gameTimeNum = Math.round(Number(detailedGame.gameTime ?? matchedGame.gameTime ?? 0));
    const gameTimeDisp = String(detailedGame.gameTimeDisplay || matchedGame.gameTimeDisplay || '').trim();
    const isUpcoming = statusGroup === 2 || /scheduled|not\s*started/i.test(statusTextRaw);
    const isFinished =
      statusGroup === 4 ||
      Boolean(detailedGame.justEnded) ||
      /^(?:ended|final|ft|full\s*time|after\s*penalties|aet)$/i.test(statusTextRaw.trim()) ||
      /^(?:ft|ended|aet|pen)$/i.test(shortStatusRaw.trim());
    const isHalftime = !isUpcoming && !isFinished && (/half\s*time|^ht$/i.test(statusTextRaw.trim()) || /^ht$/i.test(shortStatusRaw.trim()));

    const fMinute = isUpcoming
      ? 'Upcoming'
      : isFinished
        ? 'FT'
        : isHalftime
          ? 'HT'
          : gameTimeDisp
            ? (gameTimeDisp.endsWith("'") ? gameTimeDisp : `${gameTimeDisp}'`)
            : gameTimeNum > 0
              ? `${gameTimeNum}'`
              : 'Live';
    const fPeriod = isUpcoming ? 'Not started' : isFinished ? 'FT' : isHalftime ? 'HT' : (gameTimeNum > 45 ? '2H' : '1H');

    let matchStartTime: string | undefined;
    let matchStartTimeIso: string | undefined;
    if (detailedGame.startTime) {
      const d = new Date(detailedGame.startTime);
      if (!isNaN(d.getTime())) {
        matchStartTimeIso = d.toISOString();
        matchStartTime =
          d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
          ', ' +
          d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      }
    }

    const memberMap = new Map<number, string>();
    for (const mem of Array.isArray(detailedGame.members) ? detailedGame.members : []) {
      if (mem?.id && mem?.name) memberMap.set(Number(mem.id), String(mem.name));
    }
    const homeCompId = Number(homeComp?.id);
    const rawEvents = Array.isArray(detailedGame.events) ? detailedGame.events : [];
    const footballGoals = rawEvents
      .filter((ev: any) => ev?.eventType?.id === 1 || /goal/i.test(String(ev?.eventType?.name || '')))
      .map((ev: any, idx: number) => ({
        id: `365-goal-${gameId}-${idx}`,
        minute: ev.addedTime ? `${ev.gameTime}+${ev.addedTime}'` : ev.gameTimeDisplay || `${ev.gameTime || 45}'`,
        player: memberMap.get(Number(ev.playerId)) || 'Goal',
        team: (Number(ev.competitorId) === homeCompId ? 'team1' : 'team2') as 'team1' | 'team2',
        isPenalty: /penalty/i.test(String(ev?.eventType?.subTypeName || '')),
        isOwnGoal: /own\s*goal/i.test(String(ev?.eventType?.subTypeName || '')),
      }));

    const footballCards = rawEvents
      .filter((ev: any) => /card/i.test(String(ev?.eventType?.name || '')))
      .map((ev: any, idx: number) => ({
        id: `365-card-${gameId}-${idx}`,
        minute: ev.addedTime ? `${ev.gameTime}+${ev.addedTime}'` : ev.gameTimeDisplay || `${ev.gameTime || 45}'`,
        player: memberMap.get(Number(ev.playerId)) || 'Player',
        team: (Number(ev.competitorId) === homeCompId ? 'team1' : 'team2') as 'team1' | 'team2',
        type: (/red/i.test(String(ev?.eventType?.name || '')) ? 'red' : 'yellow') as 'yellow' | 'red',
      }));

    return {
      success: true,
      sport: 'football',
      team1: fTeam1,
      team2: fTeam2,
      footballScore1: fScore1,
      footballScore2: fScore2,
      footballMinute: fMinute,
      footballPeriod: fPeriod,
      isUpcoming,
      isFinished,
      matchStartTime,
      matchStartTimeIso,
      footballGoals,
      footballCards,
      footballVenue: detailedGame.venue?.name || detailedGame.competitionDisplayName || 'Official Stadium',
      statusText: isUpcoming
        ? `Match yet to begin${matchStartTime ? ` • Starts at ${matchStartTime}` : ''}`
        : isFinished
          ? `Finished • Full Time (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`
          : `${fPeriod} • ${fMinute} (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`,
      lastUpdated: new Date().toLocaleTimeString(),
      isClientFallback: true,
    };
  } catch {
    return null;
  }
}

/**
 * Direct LiveScore CDN client resolver (via CORS proxy fallback)
 */
async function fetchClientLiveScoreSoccer(
  targetUrl: string,
  hintTeam1?: string,
  hintTeam2?: string
): Promise<ClientParsedLiveScore | null> {
  try {
    const now = Date.now();
    if (!clientLiveScoreCache.stages.length || now - clientLiveScoreCache.time > 6000) {
      const todayStr = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
      const [liveJson, dateJson] = await Promise.all([
        fetchJsonWithCorsFallback('https://prod-cdn-public-api.livescore.com/v1/api/app/live/soccer/0.00?locale=en', 4500),
        fetchJsonWithCorsFallback(`https://prod-cdn-public-api.livescore.com/v1/api/app/date/soccer/${todayStr}/0.00?locale=en`, 4500),
      ]);
      const stages = [
        ...(Array.isArray(liveJson?.Stages) ? liveJson.Stages : []),
        ...(Array.isArray(dateJson?.Stages) ? dateJson.Stages : []),
      ];
      if (stages.length > 0) clientLiveScoreCache = { time: now, stages };
    }
    if (!clientLiveScoreCache.stages.length) return null;

    const { team1: extT1, team2: extT2, fromUrl } = extractFootballTeamsFromUrlClient(targetUrl);
    const t1Raw = fromUrl && extT1 !== 'Team 1' ? extT1 : (isValidClientFootballName(hintTeam1) ? hintTeam1!.trim() : extT1);
    const t2Raw = fromUrl && extT2 !== 'Team 2' ? extT2 : (isValidClientFootballName(hintTeam2) ? hintTeam2!.trim() : extT2);
    const n1 = normalizeFootballClientTeam(t1Raw);
    const n2 = normalizeFootballClientTeam(t2Raw);
    if (!n1 || !n2 || CLIENT_GENERIC_FB_NORMS.has(n1) || CLIENT_GENERIC_FB_NORMS.has(n2)) return null;

    const doesMatch = (teamArr: any[], targetNorm: string): boolean => {
      for (const cand of [String(teamArr?.[0]?.Nm || ''), String(teamArr?.[0]?.Abr || '')]) {
        const cn = normalizeFootballClientTeam(cand);
        if (!cn || cn.length < 3 || CLIENT_GENERIC_FB_NORMS.has(cn)) continue;
        if (cn === targetNorm || (cn.length >= 4 && targetNorm.length >= 4 && (cn.includes(targetNorm) || targetNorm.includes(cn)))) {
          return true;
        }
      }
      return false;
    };

    const hits: any[] = [];
    for (const st of clientLiveScoreCache.stages) {
      for (const ev of Array.isArray(st?.Events) ? st.Events : []) {
        if ((doesMatch(ev.T1, n1) && doesMatch(ev.T2, n2)) || (doesMatch(ev.T1, n2) && doesMatch(ev.T2, n1))) {
          hits.push(ev);
        }
      }
    }
    if (!hits.length) return null;
    const ev = hits.find((e) => Number(e.Epr) === 1 || /\d+['+]|^ht$|^live$/i.test(String(e.Eps || ''))) || hits[0];
    const eps = String(ev.Eps || '').trim();
    const epsUpper = eps.toUpperCase();
    const isUpcoming = epsUpper === 'NS' || epsUpper === 'SCH' || Number(ev.Epr) === 0;
    const isFinished = !isUpcoming && (/^(?:FT|AET|AP|FIN|ENDED)$/i.test(epsUpper) || Number(ev.Epr) === 2);
    const isHalftime = !isUpcoming && !isFinished && epsUpper === 'HT';

    const fTeam1 = ev.T1?.[0]?.Nm || t1Raw || 'Home';
    const fTeam2 = ev.T2?.[0]?.Nm || t2Raw || 'Away';
    const fScore1 = isUpcoming ? 0 : parseInt(String(ev.Tr1 ?? 0), 10) || 0;
    const fScore2 = isUpcoming ? 0 : parseInt(String(ev.Tr2 ?? 0), 10) || 0;
    const fMinute = isUpcoming ? 'Upcoming' : isFinished ? 'FT' : isHalftime ? 'HT' : eps || 'Live';
    const fPeriod = isUpcoming ? 'Not started' : isFinished ? 'FT' : isHalftime ? 'HT' : ((parseInt(fMinute.replace(/\D/g, ''), 10) || 0) > 45 ? '2H' : '1H');

    return {
      success: true,
      sport: 'football',
      team1: fTeam1,
      team2: fTeam2,
      footballScore1: fScore1,
      footballScore2: fScore2,
      footballMinute: fMinute,
      footballPeriod: fPeriod,
      isUpcoming,
      isFinished,
      statusText: isUpcoming
        ? `Match yet to begin • ${fTeam1} vs ${fTeam2}`
        : isFinished
          ? `Finished • Full Time (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`
          : `${fPeriod} • ${fMinute} (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`,
      lastUpdated: new Date().toLocaleTimeString(),
      isClientFallback: true,
    };
  } catch {
    return null;
  }
}

/**
 * Direct SofaScore fetcher from browser client
 */
export async function fetchClientSofaScoreEvent(
  targetUrl: string,
  hintTeam1?: string,
  hintTeam2?: string
): Promise<ClientParsedLiveScore | null> {
  try {
    const idMatch = targetUrl.match(/(?:#id:|\/event\/|[?&]id=|\/)(\d{7,10})\b/i);
    let sfEvent: any = null;

    if (idMatch && idMatch[1]) {
      const json = await fetchJsonWithCorsFallback(`https://api.sofascore.com/api/v1/event/${idMatch[1]}`, 4200);
      if (json?.event) sfEvent = json.event;
    }

    if (!sfEvent && isValidClientFootballName(hintTeam1) && isValidClientFootballName(hintTeam2)) {
      const q = encodeURIComponent(`${hintTeam1} ${hintTeam2}`);
      const json = await fetchJsonWithCorsFallback(`https://api.sofascore.com/api/v1/search/all?q=${q}`, 4200);
      const results = Array.isArray(json?.results) ? json.results : [];
      const evHit = results.find((item: any) => item?.type === 'event' && item?.entity);
      if (evHit?.entity) sfEvent = evHit.entity;
    }

    if (sfEvent) {
      const fTeam1 = sfEvent.homeTeam?.name || sfEvent.homeTeam?.shortName || hintTeam1 || 'Home';
      const fTeam2 = sfEvent.awayTeam?.name || sfEvent.awayTeam?.shortName || hintTeam2 || 'Away';
      const fScore1 = sfEvent.homeScore?.current ?? sfEvent.homeScore?.display ?? 0;
      const fScore2 = sfEvent.awayScore?.current ?? sfEvent.awayScore?.display ?? 0;
      const statusType = String(sfEvent.status?.type || '').toLowerCase();
      const isUpcoming = statusType === 'notstarted';
      const isFinished = statusType === 'finished';

      let matchStartTime: string | undefined;
      let matchStartTimeIso: string | undefined;
      if (sfEvent.startTimestamp) {
        const d = new Date(sfEvent.startTimestamp * 1000);
        if (!isNaN(d.getTime())) {
          matchStartTimeIso = d.toISOString();
          matchStartTime =
            d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
            ', ' +
            d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
        }
      }

      return {
        success: true,
        sport: 'football',
        team1: fTeam1,
        team2: fTeam2,
        footballScore1: fScore1,
        footballScore2: fScore2,
        footballMinute: isUpcoming ? 'Upcoming' : isFinished ? 'FT' : (sfEvent.status?.description || 'Live'),
        footballPeriod: isUpcoming ? 'Not started' : isFinished ? 'FT' : '2H',
        isUpcoming,
        isFinished,
        matchStartTime,
        matchStartTimeIso,
        statusText: isUpcoming
          ? `Match yet to begin${matchStartTime ? ` • Starts at ${matchStartTime}` : ''}`
          : isFinished
            ? `Finished • Full Time (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`
            : `${fTeam1} ${fScore1} - ${fScore2} ${fTeam2} • ${sfEvent.status?.description || 'Live'}`,
        lastUpdated: new Date().toLocaleTimeString(),
        isClientFallback: true,
      };
    }
  } catch {}

  return null;
}

/**
 * Full Football client resolver for static deployments (ESPN + 365Scores + LiveScore + Sofascore + CORS HTML title)
 */
export async function fetchClientFootballLive(
  targetUrl: string,
  hintTeam1?: string,
  hintTeam2?: string
): Promise<ClientParsedLiveScore | null> {
  const { team1: urlT1, team2: urlT2, fromUrl } = extractFootballTeamsFromUrlClient(targetUrl);
  const effT1 = fromUrl && urlT1 !== 'Team 1' ? urlT1 : (isValidClientFootballName(hintTeam1) ? hintTeam1!.trim() : urlT1);
  const effT2 = fromUrl && urlT2 !== 'Team 2' ? urlT2 : (isValidClientFootballName(hintTeam2) ? hintTeam2!.trim() : urlT2);

  // Query live feeds in parallel, preferring authoritative live/status match
  const [sfRes, espnRes, s365Res, lsRes] = await Promise.all([
    fetchClientSofaScoreEvent(targetUrl, effT1, effT2).catch(() => null),
    fetchClientEspnSoccer(targetUrl, effT1, effT2).catch(() => null),
    fetchClient365ScoresSoccer(targetUrl, effT1, effT2).catch(() => null),
    fetchClientLiveScoreSoccer(targetUrl, effT1, effT2).catch(() => null),
  ]);

  const candidates = [sfRes, espnRes, s365Res, lsRes].filter(Boolean) as ClientParsedLiveScore[];
  if (candidates.length > 0) {
    const liveHit = candidates.find((c) => !c.isUpcoming && !c.isFinished);
    return liveHit || candidates[0];
  }

  // CORS HTML fallback for extracting clean teams and score from <title> / og:title
  if (/^https?:\/\//i.test(targetUrl)) {
    const html = await fetchWithCorsProxy(targetUrl, 6000);
    if (html) {
      const ogTitleMatch = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i);
      const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      const rawTitle = (ogTitleMatch?.[1] || titleMatch?.[1] || '').trim();
      const scoreMatch = rawTitle.match(/(\d+)\s*[-–:]\s*(\d+)/);
      const vsMatch = rawTitle
        .replace(/live\s*score.*$/i, '')
        .replace(/\|.*$/, '')
        .match(/([A-Za-z0-9\s.'-]{2,32}?)\s+(?:vs?\.?|\d+\s*[-–:]\s*\d+)\s+([A-Za-z0-9\s.'-]{2,32})/i);
      const htmlT1 = vsMatch?.[1]?.trim() || effT1;
      const htmlT2 = vsMatch?.[2]?.trim() || effT2;
      if (scoreMatch || (isValidClientFootballName(htmlT1) && isValidClientFootballName(htmlT2))) {
        const s1 = scoreMatch ? parseInt(scoreMatch[1], 10) : 0;
        const s2 = scoreMatch ? parseInt(scoreMatch[2], 10) : 0;
        return {
          success: true,
          sport: 'football',
          team1: htmlT1,
          team2: htmlT2,
          footballScore1: s1,
          footballScore2: s2,
          footballMinute: scoreMatch ? 'Live' : "0'",
          footballPeriod: scoreMatch ? 'Live' : '1H',
          noLiveFeedMatch: !scoreMatch,
          isFallback: !scoreMatch,
          statusText: `${htmlT1} ${s1} - ${s2} ${htmlT2}`,
          lastUpdated: new Date().toLocaleTimeString(),
          isClientFallback: true,
        };
      }
    }
  }

  return null;
}

/**
 * Universal client fallback resolver for live matches when Express server is unreachable
 */
export async function fetchLiveMatchDirectClient(
  targetUrl: string,
  hintTeam1?: string,
  hintTeam2?: string,
  sport: 'cricket' | 'football' = 'cricket'
): Promise<ClientParsedLiveScore | null> {
  const lower = targetUrl.toLowerCase();
  const isCricketUrl =
    lower.includes('crex.') ||
    lower.includes('cricbuzz.') ||
    lower.includes('espncricinfo.') ||
    lower.includes('cricinfo.') ||
    lower.includes('/cricket/');

  const isFb =
    sport === 'football' ||
    (!isCricketUrl &&
      (lower.includes('sofascore') ||
        lower.includes('football') ||
        lower.includes('soccer') ||
        lower.includes('fotmob') ||
        lower.includes('flashscore') ||
        lower.includes('livescore') ||
        lower.includes('365scores') ||
        lower.includes('aiscore') ||
        lower.includes('soccerway') ||
        lower.includes('futbol24')));

  if (isFb) {
    const fbRes = await fetchClientFootballLive(targetUrl, hintTeam1, hintTeam2);
    if (fbRes) return fbRes;
    return null;
  }

  const isCrex = lower.includes('crex.com');
  const crexScorecardUrl = isCrex && /\/live(?:[/?#]|$)/i.test(targetUrl)
    ? targetUrl.replace(/\/live([/?#]|$)/i, '/scorecard$1')
    : undefined;

  const [html, scHtml] = await Promise.all([
    fetchWithCorsProxy(targetUrl, 7000),
    crexScorecardUrl ? fetchWithCorsProxy(crexScorecardUrl, 6000) : Promise.resolve(null),
  ]);

  if (html || scHtml) {
    const primaryHtml = html || scHtml || '';
    const crkRes = parseClientCricketHtml(primaryHtml, targetUrl, hintTeam1, hintTeam2, scHtml || undefined);
    if (crkRes) return crkRes;
  }

  return null;
}
