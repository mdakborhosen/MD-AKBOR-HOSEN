/**
 * Client-Side Live Match Sync & Fallback
 * Designed for static hosting environments like Cloudflare Pages,
 * GitHub Pages, Netlify, and Vercel where the Express server.ts is not running.
 */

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
  lastUpdated: string;
  isClientFallback?: boolean;
}

const CORS_PROXIES = [
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url: string) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
];

async function fetchWithCorsProxy(url: string, timeoutMs = 6500): Promise<string | null> {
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
        if (text && text.length > 200) {
          return text;
        }
      }
    } catch {
      // Try next proxy
    }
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
          const ingestPlayerEntry = (p: any) => {
            if (!p || typeof p !== 'object') return;
            const rawKey = p.f_key ?? p.fkey ?? p.playerId ?? p.id;
            const rawName = p.n ?? p.name ?? p.fullName ?? p.fn ?? p.playerName;
            if (rawKey && rawName && typeof rawName === 'string') {
              const kNorm = String(rawKey).replace(/^p_/, '').trim();
              const nNorm = rawName.trim();
              if (kNorm && nNorm && (!playerMap[kNorm] || nNorm.length > playerMap[kNorm].length)) {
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

      if (sv3 && typeof sv3 === 'object') {
        if (typeof sv3.p1f === 'string' && (sv3.player_full_name1 || sv3.pname1)) {
          playerMap[sv3.p1f.replace(/^p_/, '').trim()] = String(sv3.player_full_name1 || sv3.pname1).trim();
        }
        if (typeof sv3.p2f === 'string' && (sv3.player_full_name2 || sv3.pname2)) {
          playerMap[sv3.p2f.replace(/^p_/, '').trim()] = String(sv3.player_full_name2 || sv3.pname2).trim();
        }
        if (typeof sv3.lwfkey === 'string' && sv3.lwname1) {
          const klw = sv3.lwfkey.replace(/^p_/, '').trim();
          playerMap[klw] = String(sv3.lwname1).trim();
          lastWicketBatter = String(sv3.lwname1).trim();
        } else if (typeof sv3.lwname1 === 'string' && sv3.lwname1.trim()) {
          lastWicketBatter = sv3.lwname1.trim();
        }
        if (typeof sv3.x === 'string' && sv3.x.includes('.')) {
          const outCode = sv3.x.split('.')[6];
          if (outCode === '1') lastWicketMethod = 'Bowled';
          else if (outCode === '2') lastWicketMethod = 'Caught';
          else if (outCode === '3') lastWicketMethod = 'LBW';
          else if (outCode === '4') lastWicketMethod = 'Run Out';
          else if (outCode === '5') lastWicketMethod = 'Stumped';
          else if (outCode === '6') lastWicketMethod = 'Hit Wicket';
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
        const mapped = lookupPlayerName(pId);
        const name = mapped || pId || 'Bowler';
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
        const mapped = lookupPlayerName(pId);
        const name = mapped || pId || 'Player';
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
        const bwName = parts[8] ? (lookupPlayerName(parts[8]) || parts[8]) : '';
        const fldName = parts[9] ? (lookupPlayerName(parts[9]) || parts[9]) : '';
        let wicketType = 'out';
        if (outCode === '1') wicketType = bwName ? `b ${bwName}` : 'bowled';
        else if (outCode === '2') wicketType = fldName && bwName ? (fldName === bwName ? `c & b ${bwName}` : `c ${fldName} b ${bwName}`) : (bwName ? `caught b ${bwName}` : 'caught');
        else if (outCode === '3') wicketType = bwName ? `lbw b ${bwName}` : 'lbw';
        else if (outCode === '4') wicketType = fldName ? `run out (${fldName})` : 'run out';
        else if (outCode === '5') wicketType = (fldName && bwName) ? `st ${fldName} b ${bwName}` : 'stumped';
        return { pId, name, isRaw, runs, balls, fours, sixes, isOut: outCode !== '7', yetToBat: false, wicketType };
      };

      const domBatters: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number }> = [];
      const domBatRegex = /([A-Z][A-Za-z.'\s-]{1,28}?)\*?\s+(\d{1,3})\s*\(\s*(\d{1,3})\s*\)\s*(?:4s:\s*(\d{1,2})\s*6s:\s*(\d{1,2}))?/g;
      let dmB: RegExpExecArray | null;
      while ((dmB = domBatRegex.exec(bodyText)) !== null && domBatters.length < 4) {
        const cName = dmB[1].replace(/^\+\s*/, '').replace(/\*+$/, '').trim();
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
          if (typeof sVal !== 'string' || !sVal.trim()) return {};
          const parseNums = (half: string) => {
            const nums = half.replace(/\*/g, '').trim().split('.').map((t) => parseInt(t.replace(/\D/g, ''), 10));
            return nums.length >= 2 && !isNaN(nums[0]) && !isNaN(nums[1])
              ? { runs: nums[0], balls: nums[1], fours: !isNaN(nums[2]) ? nums[2] : 0, sixes: !isNaN(nums[3]) ? nums[3] : 0 }
              : undefined;
          };
          if (sVal.includes('/')) {
            const [h1, h2] = sVal.split('/');
            return { half1: parseNums(h1), half2: parseNums(h2) };
          }
          const single = parseNums(sVal);
          if (!single) return {};
          return (Number(sv3?.os2) === 1 && Number(sv3?.os1) !== 1) ? { half2: single } : { half1: single };
        };
        const compactPair = parseCompactS(sv3?.s);

        const syncBatterFromSv3 = (pIdRaw: any, fallbackName: any, rRaw: any, bRaw: any, fRaw: any, s6Raw: any, compact?: any) => {
          const pId = String(pIdRaw || '').replace(/^p_/, '').trim();
          const bName = (lookupPlayerName(pId) || String(fallbackName || pId)).replace(/\*+$/, '').trim();
          if (!bName || isRawCrexCodeClient(bName)) return;
          const bLower = bName.toLowerCase();
          const surname = bLower.split(/\s+/).pop() || '';
          const domMatch = domBatters.find((db) => db.name.toLowerCase() === bLower || (surname.length >= 3 && db.name.toLowerCase().endsWith(' ' + surname)));
          const rVal = Math.max(parseInt(String(rRaw ?? ''), 10) || compact?.runs || 0, domMatch?.runs || 0);
          const bVal = Math.max(parseInt(String(bRaw ?? ''), 10) || compact?.balls || 0, domMatch?.balls || 0);
          const f4Val = Math.max(parseInt(String(fRaw ?? ''), 10) || compact?.fours || 0, domMatch?.fours || 0);
          const s6Val = Math.max(parseInt(String(s6Raw ?? ''), 10) || compact?.sixes || 0, domMatch?.sixes || 0);

          const idx = activeInn.decodedBat.findIndex((x: any) => (pId && x.pId === pId) || x.name.toLowerCase() === bLower);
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

        const upsertSv3Bw = (nameRaw: any, bwrRaw: any, ovRaw: any, ecoRaw: any, idRaw?: any) => {
          const bwName = String(nameRaw || '').replace(/\*+$/, '').trim();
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
          const idx = activeInn.decodedBowl.findIndex((b: any) => (pId && b.pId === pId) || b.name.toLowerCase() === bwName.toLowerCase());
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
          recentBalls,
          recentOvers: recentOvers.length > 0 ? recentOvers : undefined,
          lastBallSymbol: recentBalls[recentBalls.length - 1],
          liveBallEvent,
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
      const res = await fetch(`https://api.sofascore.com/api/v1/event/${idMatch[1]}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const json = await res.json();
        sfEvent = json?.event;
      }
    }

    if (!sfEvent && hintTeam1 && hintTeam2) {
      const q = encodeURIComponent(`${hintTeam1} ${hintTeam2}`);
      const res = await fetch(`https://api.sofascore.com/api/v1/search/all?q=${q}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const json = await res.json();
        const results = Array.isArray(json?.results) ? json.results : [];
        const evHit = results.find((item: any) => item?.type === 'event' && item?.entity);
        if (evHit?.entity) sfEvent = evHit.entity;
      }
    }

    if (sfEvent) {
      const fTeam1 = sfEvent.homeTeam?.name || sfEvent.homeTeam?.shortName || hintTeam1 || 'Team 1';
      const fTeam2 = sfEvent.awayTeam?.name || sfEvent.awayTeam?.shortName || hintTeam2 || 'Team 2';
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
 * Universal client fallback resolver for live matches when Express server is unreachable
 */
export async function fetchLiveMatchDirectClient(
  targetUrl: string,
  hintTeam1?: string,
  hintTeam2?: string,
  sport: 'cricket' | 'football' = 'cricket'
): Promise<ClientParsedLiveScore | null> {
  const isFb = sport === 'football' || targetUrl.toLowerCase().includes('sofascore') || targetUrl.toLowerCase().includes('football');

  if (isFb) {
    const fbRes = await fetchClientSofaScoreEvent(targetUrl, hintTeam1, hintTeam2);
    if (fbRes) return fbRes;
  }

  const isCrex = targetUrl.toLowerCase().includes('crex.com');
  const crexScorecardUrl = isCrex && /\/live(?:[/?#]|$)/i.test(targetUrl)
    ? targetUrl.replace(/\/live([/?#]|$)/i, '/scorecard$1')
    : undefined;

  const [html, scHtml] = await Promise.all([
    fetchWithCorsProxy(targetUrl, 7000),
    crexScorecardUrl ? fetchWithCorsProxy(crexScorecardUrl, 6000) : Promise.resolve(null),
  ]);

  if (html || scHtml) {
    const primaryHtml = html || scHtml || '';
    if (isFb) {
      const titleMatch = primaryHtml.match(/<title>([^<]+)<\/title>/i);
      const title = titleMatch ? titleMatch[1] : '';
      const scoreMatch = title.match(/(\d+)\s*[-–]\s*(\d+)/);
      if (scoreMatch) {
        return {
          success: true,
          sport: 'football',
          team1: hintTeam1 || 'Team 1',
          team2: hintTeam2 || 'Team 2',
          footballScore1: parseInt(scoreMatch[1], 10),
          footballScore2: parseInt(scoreMatch[2], 10),
          footballMinute: 'Live',
          footballPeriod: 'Live',
          statusText: `${hintTeam1 || 'Team 1'} ${scoreMatch[1]} - ${scoreMatch[2]} ${hintTeam2 || 'Team 2'}`,
          lastUpdated: new Date().toLocaleTimeString(),
          isClientFallback: true,
        };
      }
    } else {
      const crkRes = parseClientCricketHtml(primaryHtml, targetUrl, hintTeam1, hintTeam2, scHtml || undefined);
      if (crkRes) return crkRes;
    }
  }

  return null;
}
