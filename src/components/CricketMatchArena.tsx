import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Globe,
  Share2,
  Edit3,
  Clock,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Plus,
  Check,
  X,
  Users,
  TrendingUp,
  TrendingDown,
  Target,
  Calendar,
  Sparkles,
  UserPlus,
  Award,
  Flame,
  ArrowLeftRight,
  Trash2,
  BarChart3,
  User,
  ShieldAlert
} from 'lucide-react';
import { toast } from 'sonner';
import { MatchState, PlayerStats, BowlerStats, getShortTeamName } from '../types';
import { formatMatchDateTimeDisplay, MatchCountdownBadge, toBengaliDigits } from './MatchCountdown';
import { PerformanceSummaryChart } from './PerformanceSummaryChart';
import { WicketAnalysisModal } from './WicketAnalysisModal';
import { WinProbabilityBar } from './WinProbabilityBar';
import { LiveMatchVideoAnimation } from './LiveMatchVideoAnimation';
import { cn } from '@/lib/utils';
import {
  isRawUnmappedCodeString,
  isUnmappedPlayerCode,
  selectFresherBattingStats,
  resolveActiveBatterIndices,
  mergeBowlingStatsLists,
  applyBallToBowlingStats,
  normalizePlayerNameKey,
  reconcileRecentOversWithBallCount,
  classifyCricketDismissalLabel,
  mapWicketTypeToShortBallCode,
  enrichRecentOversWithDismissals,
  formatCricketDismissal,
  buildDismissalString,
  cleanPlayerDisplayName,
  isGenericDismissalText,
  CricketDismissalLabel
} from '../utils/batterStatsSync';

interface CricketMatchArenaProps {
  match: MatchState;
  onUpdateMatch: React.Dispatch<React.SetStateAction<MatchState>>;
  lang: 'bn' | 'en';
  t: any;
  isUpcomingMatch: boolean;
  ballsPerOver: number;
  runRate: string;
  rotatedMilestone: any;
  rotatedMilestoneData: any;
  scoreFlicker?: boolean;
  onOpenEditTeams: () => void;
  onOpenLiveModal: () => void;
  onFetchLive?: (url?: string, isManual?: boolean) => void;
  onOpenStartTimeEditor?: () => void;
  onOpenTargetManager: (focus?: 'over' | 'target' | 'multiple') => void;
  onShareResult: (m: MatchState) => void;
  onSwapStrike: () => void;
  onSelectBatter: (slot: 1 | 2, idx: number) => void;
  onEditPlayer: (idx: number) => void;
  onEditTeamScore: () => void;
  onApplyOvers: (overs: number, balls: number) => void;
  onSaveT1TotalScore: (val: string) => void;
  onSaveTeamScoreGeneric: (teamNum: 1 | 2, val: string) => void;
  onSaveTargetRuns: (val: string) => void;
  onOpenRunRateChart: () => void;
  getMatchSourceHref: (m: MatchState) => string;
  areCricketTeamsSame: (a: string, b: string) => boolean;
  isInUpcomingSection?: boolean;
  onToggleSection?: () => void;
  onDeleteMatch?: () => void;
  onOpenPlayerProfile?: (playerName: string, teamName?: string) => void;
  resolvedBattingInfo: {
    cleanT1: string;
    cleanT2: string;
    isT2Batting: boolean;
    battingTeamName: string;
    bowlingTeamName: string;
    team1DisplayScore: string;
    team2DisplayScore: string;
    isTeam1YetToBat: boolean;
    isTeam2YetToBat: boolean;
  };
}

export const CricketMatchArena: React.FC<CricketMatchArenaProps> = ({
  match,
  onUpdateMatch,
  lang,
  t,
  isUpcomingMatch,
  ballsPerOver,
  runRate,
  rotatedMilestone,
  rotatedMilestoneData,
  scoreFlicker,
  onOpenEditTeams,
  onOpenLiveModal,
  onFetchLive,
  onOpenStartTimeEditor,
  onOpenTargetManager,
  onShareResult,
  onSwapStrike,
  onSelectBatter,
  onEditPlayer,
  onEditTeamScore,
  onApplyOvers,
  onSaveTeamScoreGeneric,
  onSaveTargetRuns,
  onOpenRunRateChart,
  getMatchSourceHref,
  isInUpcomingSection,
  onToggleSection,
  onDeleteMatch,
  onOpenPlayerProfile,
  resolvedBattingInfo
}) => {
  const dateTimeInfo = formatMatchDateTimeDisplay(match.matchStartTime, match.matchStartTimeIso, lang, match.matchDate);
  const isFinished = Boolean(match.isFinished);
  const {
    cleanT1,
    cleanT2,
    isT2Batting,
    battingTeamName,
    team1DisplayScore,
    team2DisplayScore,
    isTeam1YetToBat,
    isTeam2YetToBat
  } = resolvedBattingInfo;

  // Which team's player scorecard dropdown is open beneath the teams ('team1' | 'team2' | 'both' | null)
  const [expandedTeamDropdown, setExpandedTeamDropdown] = useState<'team1' | 'team2' | 'both' | null>(null);
  // Which individual player row is expanded for detailed view inside the scorecard dropdown
  const [expandedPlayerKey, setExpandedPlayerKey] = useState<string | null>(null);
  const [showPerformanceSummary, setShowPerformanceSummary] = useState(false);
  const [showWicketAnalysis, setShowWicketAnalysis] = useState(false);

  // Inline editors state
  const [isEditingOversInline, setIsEditingOversInline] = useState(false);
  const [overInput, setOverInput] = useState('0');
  const [ballInput, setBallInput] = useState('0');

  const [editingTeamScoreSide, setEditingTeamScoreSide] = useState<'team1' | 'team2' | null>(null);
  const [teamScoreInput, setTeamScoreInput] = useState('');

  const [isEditingTargetInline, setIsEditingTargetInline] = useState(false);
  const [targetInput, setTargetInput] = useState('');

  const [newPlayerTeam1, setNewPlayerTeam1] = useState('');
  const [newPlayerTeam2, setNewPlayerTeam2] = useState('');
  const [showAddPlayerInput, setShowAddPlayerInput] = useState<'team1' | 'team2' | null>(null);
  const [newBowlerName, setNewBowlerName] = useState('');
  const [showAddBowlerForTeam, setShowAddBowlerForTeam] = useState<1 | 2 | null>(null);

  type InlineDismissalMethod = 'Caught' | 'Bowled' | 'LBW' | 'Run Out' | 'Stumped' | 'Caught & Bowled' | 'Hit Wicket' | 'Retired Out';
  const [editingDismissalKey, setEditingDismissalKey] = useState<string | null>(null);
  const [dismissalMethodInput, setDismissalMethodInput] = useState<InlineDismissalMethod>('Caught');
  const [dismissalBowlerInput, setDismissalBowlerInput] = useState('');
  const [dismissalFielderInput, setDismissalFielderInput] = useState('');

  const curOversNum = Math.floor(match.balls / ballsPerOver);
  const curBallsInOver = match.balls % ballsPerOver;
  const oversDisplay = curBallsInOver > 0
    ? `${curOversNum}.${curBallsInOver}`
    : `${curOversNum}.0`;

  const maxOversVal = match.maxOvers || (match.format === '10' ? 10 : match.format === '50' ? 50 : 20);
  const formatLabel = match.format === '100'
    ? '100-Ball'
    : match.format === '50'
      ? `ODI • ${maxOversVal} Ov`
      : match.format === '10'
        ? `T10 • ${maxOversVal} Ov`
        : `T20 • ${maxOversVal} Ov`;

  const otherTeamRawScore = isT2Batting ? team1DisplayScore : team2DisplayScore;
  const isOtherTeamYetToBat = isT2Batting ? isTeam1YetToBat : isTeam2YetToBat;
  const isSecondInnings = !isUpcomingMatch && !isOtherTeamYetToBat;

  const parsedFirstInningsRuns = isSecondInnings
    ? parseInt(
        String(match.firstInningsTotalScore || match.firstInningsScore || otherTeamRawScore || ''),
        10
      )
    : NaN;
  const derivedTargetFromFirstInnings = !isNaN(parsedFirstInningsRuns) && parsedFirstInningsRuns > 0 ? parsedFirstInningsRuns + 1 : 0;

  const currentTargetVal = isSecondInnings
    ? (rotatedMilestone
        ? (rotatedMilestone.condition === 'more' ? rotatedMilestone.runs + 1 : rotatedMilestone.runs)
        : (match.target || derivedTargetFromFirstInnings || match.targetMilestones?.[0]?.runs || 0))
    : 0;

  const handleSwitchBattingTeam = (targetTeamNum: 1 | 2) => {
    const isAlreadyBatting = (targetTeamNum === 1 && !isT2Batting) || (targetTeamNum === 2 && isT2Batting);
    if (isAlreadyBatting) return;

    onUpdateMatch((prev) => {
      const bpo = prev.format === '100' ? 5 : 6;
      const prevOvStr = prev.balls > 0 ? ` (${Math.floor(prev.balls / bpo)}.${prev.balls % bpo})` : '';
      const prevFormatted = `${prev.score}/${prev.wickets}${prevOvStr}`;
      const wasT2Batting = ! (targetTeamNum === 2);

      // Save current batting team's score & player stats before switching
      const hasCurrentProgress = prev.score > 0 || prev.wickets > 0 || prev.balls > 0;
      const nextTeam1Score = !wasT2Batting && hasCurrentProgress ? prevFormatted : prev.team1Score;
      const nextTeam2Score = wasT2Batting && hasCurrentProgress ? prevFormatted : prev.team2Score;
      const nextT1Stats = !wasT2Batting && prev.battingStats ? prev.battingStats : prev.team1BattingStats;
      const nextT2Stats = wasT2Batting && prev.battingStats ? prev.battingStats : prev.team2BattingStats;

      // Determine new batting team's existing score (if they already batted) or 0/0 for 2nd innings start
      const targetStoredScore = targetTeamNum === 1 ? nextTeam1Score : nextTeam2Score;
      let nextScore = 0;
      let nextWickets = 0;
      let nextBalls = 0;
      if (targetStoredScore && !/yet\s+to\s+bat/i.test(String(targetStoredScore))) {
        const rw = String(targetStoredScore).match(/(\d{1,3})[\/-](\d{1,2})/);
        if (rw) {
          nextScore = parseInt(rw[1], 10) || 0;
          nextWickets = Math.min(10, parseInt(rw[2], 10) || 0);
        }
        const ovM = String(targetStoredScore).match(/\(\s*(\d{1,2})(?:\.(\d))?/);
        if (ovM) {
          nextBalls = (parseInt(ovM[1], 10) || 0) * bpo + (parseInt(ovM[2] || '0', 10) || 0);
        }
      }

      const newBattingName = targetTeamNum === 1 ? cleanT1 : cleanT2;
      const newBowlingName = targetTeamNum === 1 ? cleanT2 : cleanT1;
      const otherSavedScore = targetTeamNum === 1 ? nextTeam2Score : nextTeam1Score;
      const nextFirstInnings = otherSavedScore || prev.firstInningsScore;
      const firstRunsNum = parseInt(String(nextFirstInnings || ''), 10);

      const fallbackT1Stats = (prev.playerList1 || []).map((name, idx) => ({
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        yetToBat: idx > 1,
        wicketType: idx <= 1 ? 'not out' : undefined
      }));
      const fallbackT2Stats = (prev.playerList2 || []).map((name, idx) => ({
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        yetToBat: idx > 1,
        wicketType: idx <= 1 ? 'not out' : undefined
      }));

      const targetBattingPool = (targetTeamNum === 1
        ? (nextT1Stats && nextT1Stats.length > 0 ? nextT1Stats : fallbackT1Stats)
        : (nextT2Stats && nextT2Stats.length > 0 ? nextT2Stats : fallbackT2Stats)
      ).map(p => ({ ...p }));
      const resolvedNextPair = resolveActiveBatterIndices(targetBattingPool);
      if (typeof resolvedNextPair.active1Idx === 'number' && targetBattingPool[resolvedNextPair.active1Idx]) {
        targetBattingPool[resolvedNextPair.active1Idx] = { ...targetBattingPool[resolvedNextPair.active1Idx], yetToBat: false, wicketType: 'not out' };
      }
      if (typeof resolvedNextPair.active2Idx === 'number' && targetBattingPool[resolvedNextPair.active2Idx]) {
        targetBattingPool[resolvedNextPair.active2Idx] = { ...targetBattingPool[resolvedNextPair.active2Idx], yetToBat: false, wicketType: 'not out' };
      }

      return {
        ...prev,
        battingTeam: newBattingName,
        bowlingTeam: newBowlingName,
        score: nextScore,
        wickets: nextWickets,
        balls: nextBalls,
        history: [],
        liveRecentBalls: [],
        liveRecentOvers: [],
        liveBallEvent: undefined,
        liveStatusText: undefined,
        liveBowler: undefined,
        liveBowlerStats: undefined,
        team1Score: nextTeam1Score,
        team2Score: nextTeam2Score,
        firstInningsScore: nextFirstInnings,
        firstInningsTotalScore: nextFirstInnings,
        target: (!isNaN(firstRunsNum) && firstRunsNum > 0 && (!prev.target || prev.target <= 0)) ? firstRunsNum + 1 : prev.target,
        team1BattingStats: targetTeamNum === 1 ? targetBattingPool : nextT1Stats,
        team2BattingStats: targetTeamNum === 2 ? targetBattingPool : nextT2Stats,
        battingStats: targetBattingPool,
        activeBatsman1Idx: resolvedNextPair.active1Idx ?? 0,
        activeBatsman2Idx: resolvedNextPair.active2Idx ?? 1,
        onStrikeIdx: 0
      };
    });

    const switchedTeam = targetTeamNum === 1 ? cleanT1 : cleanT2;
    toast.success(lang === 'bn' ? `${switchedTeam} ব্যাটিংয়ে সেট করা হয়েছে (উভয় দলের স্কোর সংরক্ষিত)` : `${switchedTeam} set as Batting Team (both team scores preserved)`);
  };

  // Build player stats list for Team 1 and Team 2 (strictly separated per team so scores never mix)
  const isUnmappedShortCode = (p: PlayerStats) => isUnmappedPlayerCode(p);

  const getTeamPlayersStats = (teamNum: 1 | 2): { players: PlayerStats[]; isCurrentlyBatting: boolean } => {
    const isTeamBatting = teamNum === 1 ? !isT2Batting : isT2Batting;
    const rawDedicatedStats = teamNum === 1 ? match.team1BattingStats : match.team2BattingStats;
    const chosenBaseStats = isTeamBatting
      ? selectFresherBattingStats(match.battingStats, rawDedicatedStats)
      : (Array.isArray(rawDedicatedStats) ? rawDedicatedStats : []);
    const hasMeaningfulChosen = chosenBaseStats.some(p => !isUnmappedShortCode(p));
    const rawList = (teamNum === 1 ? (match.playerList1 || []) : (match.playerList2 || [])).filter(
      n => n && !isRawUnmappedCodeString(n)
    );
    const teamLabel = teamNum === 1 ? cleanT1 : cleanT2;

    const dedupeTeamPlayers = (list: PlayerStats[]): PlayerStats[] => {
      const result: PlayerStats[] = [];
      for (const item of list) {
        if (!item || isUnmappedShortCode(item)) continue;
        const cleanName = cleanPlayerDisplayName(item.name);
        const key = normalizePlayerNameKey(cleanName);
        if (!key) continue;
        const existingIdx = result.findIndex((x) => normalizePlayerNameKey(x.name) === key);
        if (existingIdx === -1) {
          result.push({ ...item, name: cleanName });
        } else {
          const cur = result[existingIdx];
          const mergedOut = Boolean(cur.isOut || item.isOut);
          const curWT = cur.wicketType;
          const incWT = item.wicketType;
          const nextWT = mergedOut
            ? (!isGenericDismissalText(incWT) && (isGenericDismissalText(curWT) || String(incWT || '').length >= String(curWT || '').length)
                ? incWT
                : (curWT || incWT || 'out'))
            : (curWT || incWT);
          result[existingIdx] = {
            ...cur,
            ...item,
            name: cleanName.length >= cur.name.length ? cleanName : cur.name,
            runs: Math.max(Number(cur.runs) || 0, Number(item.runs) || 0),
            balls: Math.max(Number(cur.balls) || 0, Number(item.balls) || 0),
            fours: Math.max(Number(cur.fours) || 0, Number(item.fours) || 0),
            sixes: Math.max(Number(cur.sixes) || 0, Number(item.sixes) || 0),
            isOut: mergedOut,
            yetToBat: mergedOut || !cur.yetToBat || !item.yetToBat ? false : true,
            wicketType: nextWT,
          };
        }
      }
      return result;
    };

    if (hasMeaningfulChosen) {
      const dedupedChosen = dedupeTeamPlayers(chosenBaseStats);
      const existingKeys = new Set(dedupedChosen.map((d) => normalizePlayerNameKey(d.name)));
      const extra: PlayerStats[] = [];
      for (const rawName of rawList) {
        const cleanName = cleanPlayerDisplayName(rawName);
        const key = normalizePlayerNameKey(cleanName);
        if (!key || existingKeys.has(key)) continue;
        existingKeys.add(key);
        extra.push({
          name: cleanName,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          yetToBat: true
        });
      }
      return {
        players: [...dedupedChosen, ...extra],
        isCurrentlyBatting: isTeamBatting
      };
    }

    if (rawList.length > 0) {
      const seenKeys = new Set<string>();
      const uniquePlayers: PlayerStats[] = [];
      for (const rawName of rawList) {
        const cleanName = cleanPlayerDisplayName(rawName);
        const key = normalizePlayerNameKey(cleanName);
        if (!key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        uniquePlayers.push({
          name: cleanName,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          yetToBat: true
        });
      }
      return {
        players: uniquePlayers,
        isCurrentlyBatting: isTeamBatting
      };
    }

    // Default placeholder squad if no players added yet
    const defaultPlayers: PlayerStats[] = Array.from({ length: 6 }, (_, i) => ({
      name: lang === 'bn' ? `${teamLabel} প্লেয়ার ${i + 1}` : `${teamLabel} Player ${i + 1}`,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      yetToBat: true
    }));

    return {
      players: defaultPlayers,
      isCurrentlyBatting: isTeamBatting
    };
  };

  const team1Data = getTeamPlayersStats(1);
  const team2Data = getTeamPlayersStats(2);

  const computeBowlerEcon = (runsVal: number, oversStr: string | undefined, fallbackEcon?: string): string => {
    const bpo = ballsPerOver || 6;
    const rawOv = String(oversStr || '').trim();
    const ovM = rawOv.match(/^(\d+)(?:\.(\d+))?/);
    if (ovM) {
      const whole = parseInt(ovM[1], 10) || 0;
      const part = Math.min(bpo - 1, parseInt(ovM[2] || '0', 10) || 0);
      const totalBalls = whole * bpo + part;
      if (totalBalls > 0) {
        return (runsVal / (totalBalls / bpo)).toFixed(2);
      }
    }
    const parsedFallback = parseFloat(String(fallbackEcon || ''));
    return !isNaN(parsedFallback) && parsedFallback >= 0 ? parsedFallback.toFixed(2) : '0.00';
  };

  const normalizeBowlerStats = (bw: BowlerStats): BowlerStats => {
    const cleanName = String(bw.name || '').replace(/\*+$/, '').trim();
    const cleanOvers = String(bw.overs || '0.0').trim() || '0.0';
    const runsVal = Math.max(0, Number(bw.runs) || 0);
    return {
      ...bw,
      name: cleanName || bw.name,
      overs: cleanOvers,
      runs: runsVal,
      wickets: Math.max(0, Number(bw.wickets) || 0),
      maidens: Math.max(0, Number(bw.maidens) || 0),
      economy: computeBowlerEcon(runsVal, cleanOvers, bw.economy)
    };
  };

  const getTeamBowlingStats = (teamNum: 1 | 2): BowlerStats[] => {
    const isTeamBatting = teamNum === 1 ? !isT2Batting : isT2Batting;
    const rawDedicated = (teamNum === 1 ? match.team1BowlingStats : match.team2BowlingStats)?.filter(
      b => b && b.name && !isRawUnmappedCodeString(b.name)
    ) || [];

    const bowlersList: BowlerStats[] = (
      mergeBowlingStatsLists(
        rawDedicated,
        undefined,
        isTeamBatting ? match.liveBowlerStats : undefined,
        ballsPerOver || 6
      ) || rawDedicated
    ).map(normalizeBowlerStats);

    if (bowlersList.length === 0) {
      const inningsBatters = (teamNum === 1 ? team1Data.players : team2Data.players) || [];
      const derivedMap = new Map<string, number>();
      for (const p of inningsBatters) {
        if (p.isOut && p.wicketType) {
          const bm = p.wicketType.match(/\bb\s+([A-Za-z][A-Za-z.'\s-]{2,25})$/i);
          if (bm && bm[1]) {
            const bName = bm[1].trim();
            derivedMap.set(bName, (derivedMap.get(bName) || 0) + 1);
          }
        }
      }
      for (const [name, wkts] of derivedMap.entries()) {
        bowlersList.push({
          name,
          wickets: wkts,
          runs: 0,
          overs: '0.0',
          maidens: 0,
          economy: '0.00'
        });
      }
    }

    return bowlersList;
  };

  const team1Bowlers = getTeamBowlingStats(1);
  const team2Bowlers = getTeamBowlingStats(2);

  const active1Idx = match.activeBatsman1Idx ?? 0;
  const active2Idx = match.activeBatsman2Idx ?? 1;
  const onStrikeIdx = match.onStrikeIdx ?? 0;

  const toggleTeamDropdown = (side: 'team1' | 'team2') => {
    setExpandedTeamDropdown((prev) => {
      if (prev === side) return null;
      if (prev === 'both') return side === 'team1' ? 'team2' : 'team1';
      return side;
    });
  };

  const handleAddPlayerToTeam = (teamNum: 1 | 2) => {
    const rawName = (teamNum === 1 ? newPlayerTeam1 : newPlayerTeam2).trim();
    if (!rawName) return;

    onUpdateMatch((prev) => {
      const listKey = teamNum === 1 ? 'playerList1' : 'playerList2';
      const existingList = [...(prev[listKey] || [])];
      if (existingList.length >= 13) {
        toast.error(lang === 'bn' ? 'সর্বোচ্চ ১৩ জন প্লেয়ার যোগ করা যাবে' : 'Maximum 13 players allowed');
        return prev;
      }
      existingList.push(rawName);

      const isThisTeamBatting = (teamNum === 1 && !isT2Batting) || (teamNum === 2 && isT2Batting);
      const rawDedicated = teamNum === 1 ? prev.team1BattingStats : prev.team2BattingStats;
      const baseTeamStats = isThisTeamBatting
        ? selectFresherBattingStats(prev.battingStats, rawDedicated)
        : (Array.isArray(rawDedicated) ? rawDedicated : []);
      const nextTeamStats = [
        ...baseTeamStats.map(p => ({ ...p })),
        {
          name: rawName,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          yetToBat: true
        }
      ];

      return {
        ...prev,
        [listKey]: existingList,
        team1BattingStats: teamNum === 1 ? nextTeamStats : prev.team1BattingStats,
        team2BattingStats: teamNum === 2 ? nextTeamStats : prev.team2BattingStats,
        battingStats: isThisTeamBatting ? nextTeamStats : prev.battingStats
      };
    });

    if (teamNum === 1) setNewPlayerTeam1('');
    else setNewPlayerTeam2('');
    setShowAddPlayerInput(null);
    toast.success(lang === 'bn' ? `${rawName} স্কোরকার্ডে যুক্ত হয়েছে` : `${rawName} added to scorecard`);
  };

  const handleQuickPlayerRun = (teamNum: 1 | 2, playerIdx: number, addRuns: number) => {
    onUpdateMatch((prev) => {
      const bpo = prev.format === '100' ? 5 : (ballsPerOver || 6);
      const isThisTeamBatting = (teamNum === 1 && !isT2Batting) || (teamNum === 2 && isT2Batting);
      const dedicatedStats = teamNum === 1 ? prev.team1BattingStats : prev.team2BattingStats;
      const fresherStats = isThisTeamBatting
        ? selectFresherBattingStats(prev.battingStats, dedicatedStats)
        : (Array.isArray(dedicatedStats) ? dedicatedStats : []);
      const renderedPlayers = teamNum === 1 ? team1Data.players : team2Data.players;
      const baseStats = (fresherStats.length >= renderedPlayers.length ? fresherStats : renderedPlayers).map(p => ({ ...p }));

      const targetPlayer = baseStats[playerIdx];
      if (!targetPlayer) return prev;

      baseStats[playerIdx] = {
        ...targetPlayer,
        runs: Math.max(0, (targetPlayer.runs || 0) + addRuns),
        balls: (targetPlayer.balls || 0) + 1,
        fours: addRuns === 4 ? (targetPlayer.fours || 0) + 1 : (targetPlayer.fours || 0),
        sixes: addRuns === 6 ? (targetPlayer.sixes || 0) + 1 : (targetPlayer.sixes || 0),
        yetToBat: false,
        wicketType: targetPlayer.isOut ? targetPlayer.wicketType : 'not out'
      };

      if (!isThisTeamBatting) {
        return {
          ...prev,
          team1BattingStats: teamNum === 1 ? baseStats : prev.team1BattingStats,
          team2BattingStats: teamNum === 2 ? baseStats : prev.team2BattingStats
        };
      }

      const nextScore = Math.max(0, prev.score + addRuns);
      const nextBalls = prev.balls + 1;
      const updatedScoreStr = `${nextScore}/${prev.wickets} (${Math.floor(nextBalls / bpo)}.${nextBalls % bpo})`;
      const ballTok = addRuns === 0 ? '0' : String(addRuns);
      const nextRecentBalls = [...(prev.liveRecentBalls || []).slice(-35), ballTok];

      const { nextLiveBowlerStats, nextTeamBowlingStats } = applyBallToBowlingStats({
        liveBowlerStats: prev.liveBowlerStats,
        liveBowlerName: prev.liveBowler,
        bowlerList: teamNum === 1 ? prev.playerList2 : prev.playerList1,
        teamBowlingStats: teamNum === 1 ? prev.team1BowlingStats : prev.team2BowlingStats,
        bowlerRunsToAdd: addRuns,
        isLegalBall: true,
        isWicket: false,
        ballsPerOver: bpo,
      });

      const resolvedActive = resolveActiveBatterIndices(baseStats, prev.activeBatsman1Idx, prev.activeBatsman2Idx);
      const nextActive1 = resolvedActive.active1Idx ?? prev.activeBatsman1Idx;
      const nextActive2 = resolvedActive.active2Idx ?? prev.activeBatsman2Idx;

      const ballEv = {
        id: Date.now().toString() + Math.random().toString(36).substring(2, 6),
        type: (addRuns === 0 ? 'dot' : 'run') as 'dot' | 'run',
        runs: addRuns,
        runsOnly: addRuns,
        isWicket: false,
        isExtra: false,
        score: nextScore,
        wickets: prev.wickets,
        balls: nextBalls,
        totalBallsAtEvent: nextBalls,
        timestamp: Date.now(),
        strikerIdx: playerIdx,
        active1Idx: prev.activeBatsman1Idx,
        active2Idx: prev.activeBatsman2Idx,
        onStrikeIdx: prev.onStrikeIdx,
      };

      return {
        ...prev,
        isUpcoming: false,
        score: nextScore,
        balls: nextBalls,
        team1Score: teamNum === 1 ? updatedScoreStr : prev.team1Score,
        team2Score: teamNum === 2 ? updatedScoreStr : prev.team2Score,
        battingStats: baseStats,
        team1BattingStats: teamNum === 1 ? baseStats : prev.team1BattingStats,
        team2BattingStats: teamNum === 2 ? baseStats : prev.team2BattingStats,
        team1BowlingStats: teamNum === 1 ? nextTeamBowlingStats : prev.team1BowlingStats,
        team2BowlingStats: teamNum === 2 ? nextTeamBowlingStats : prev.team2BowlingStats,
        liveBowlerStats: nextLiveBowlerStats,
        liveBowler: nextLiveBowlerStats?.name || prev.liveBowler,
        liveRecentBalls: nextRecentBalls,
        liveRecentOvers: undefined,
        liveBallEvent: ballTok,
        history: [ballEv, ...(prev.history || []).slice(0, 49)],
        activeBatsman1Idx: nextActive1,
        activeBatsman2Idx: nextActive2,
      };
    });
  };

  const handleSelectActiveBowler = (teamNum: 1 | 2, targetBowler: BowlerStats) => {
    const cleanName = String(targetBowler.name || '').replace(/\*+$/, '').trim();
    if (!cleanName) return;
    onUpdateMatch((prev) => {
      const bpo = prev.format === '100' ? 5 : (ballsPerOver || 6);
      const existingList = (teamNum === 1 ? prev.team1BowlingStats : prev.team2BowlingStats) || [];
      const mergedList = mergeBowlingStatsLists(
        existingList,
        [targetBowler],
        prev.liveBowlerStats,
        bpo
      ) || [normalizeBowlerStats(targetBowler)];
      const chosen =
        mergedList.find((b) => normalizePlayerNameKey(b.name) === normalizePlayerNameKey(cleanName)) ||
        normalizeBowlerStats(targetBowler);
      return {
        ...prev,
        liveBowler: chosen.name,
        liveBowlerStats: chosen,
        team1BowlingStats: teamNum === 1 ? mergedList : prev.team1BowlingStats,
        team2BowlingStats: teamNum === 2 ? mergedList : prev.team2BowlingStats,
      };
    });
    toast.success(lang === 'bn' ? `${cleanName} এখন বোলিং করছেন` : `${cleanName} set as active bowler`);
  };

  const handleAddBowlerToTeam = (teamNum: 1 | 2) => {
    const cleanName = newBowlerName.trim();
    if (!cleanName) return;
    const isThisTeamBatting = (teamNum === 1 && !isT2Batting) || (teamNum === 2 && isT2Batting);
    onUpdateMatch((prev) => {
      const bpo = prev.format === '100' ? 5 : (ballsPerOver || 6);
      const existingList = (teamNum === 1 ? prev.team1BowlingStats : prev.team2BowlingStats) || [];
      const newEntry: BowlerStats = {
        name: cleanName,
        wickets: 0,
        runs: 0,
        overs: '0.0',
        maidens: 0,
        economy: '0.00',
        balls: 0,
      };
      const mergedList = mergeBowlingStatsLists(
        existingList,
        [newEntry],
        isThisTeamBatting ? prev.liveBowlerStats : undefined,
        bpo
      ) || [newEntry];
      const addedOrMatched =
        mergedList.find((b) => normalizePlayerNameKey(b.name) === normalizePlayerNameKey(cleanName)) || newEntry;
      return {
        ...prev,
        team1BowlingStats: teamNum === 1 ? mergedList : prev.team1BowlingStats,
        team2BowlingStats: teamNum === 2 ? mergedList : prev.team2BowlingStats,
        liveBowler: isThisTeamBatting ? addedOrMatched.name : prev.liveBowler,
        liveBowlerStats: isThisTeamBatting ? addedOrMatched : prev.liveBowlerStats,
      };
    });
    setNewBowlerName('');
    setShowAddBowlerForTeam(null);
    toast.success(lang === 'bn' ? `${cleanName} বোলিং স্কোরকার্ডে যুক্ত হয়েছে` : `${cleanName} added to bowling scorecard`);
  };

  const handleTogglePlayerOut = (teamNum: 1 | 2, playerIdx: number) => {
    onUpdateMatch((prev) => {
      const bpo = prev.format === '100' ? 5 : (ballsPerOver || 6);
      const isThisTeamBatting = (teamNum === 1 && !isT2Batting) || (teamNum === 2 && isT2Batting);
      const dedicatedStats = teamNum === 1 ? prev.team1BattingStats : prev.team2BattingStats;
      const fresherStats = isThisTeamBatting
        ? selectFresherBattingStats(prev.battingStats, dedicatedStats)
        : (Array.isArray(dedicatedStats) ? dedicatedStats : []);
      const renderedPlayers = teamNum === 1 ? team1Data.players : team2Data.players;
      const baseStats = (fresherStats.length >= renderedPlayers.length ? fresherStats : renderedPlayers).map(p => ({ ...p }));

      const targetPlayer = baseStats[playerIdx];
      if (!targetPlayer) return prev;

      const nextOutState = !targetPlayer.isOut;
      baseStats[playerIdx] = {
        ...targetPlayer,
        isOut: nextOutState,
        yetToBat: false,
        wicketType: nextOutState
          ? (targetPlayer.wicketType && targetPlayer.wicketType !== 'not out' ? targetPlayer.wicketType : (lang === 'bn' ? 'আউট' : 'Out'))
          : 'not out'
      };

      let nextA1 = prev.activeBatsman1Idx;
      let nextA2 = prev.activeBatsman2Idx;
      let nextStrike = prev.onStrikeIdx ?? 0;
      let nextWkts = prev.wickets;

      if (isThisTeamBatting) {
        nextWkts = nextOutState
          ? Math.min(prev.maxWickets || 10, prev.wickets + 1)
          : Math.max(0, prev.wickets - 1);

        // Materialize an upcoming batter if none are waiting yet
        const hasWaiting = baseStats.some((p, idx) => idx !== playerIdx && !p.isOut && !isUnmappedPlayerCode(p) && idx !== prev.activeBatsman1Idx && idx !== prev.activeBatsman2Idx);
        if (nextOutState && !hasWaiting) {
          const teamNames = (teamNum === 1 ? prev.playerList1 : prev.playerList2) || [];
          const existingKeys = new Set(baseStats.map(p => normalizePlayerNameKey(p.name)));
          const unusedName = teamNames.find(n => {
            const k = normalizePlayerNameKey(n);
            return Boolean(k && !existingKeys.has(k));
          });
          if (unusedName) {
            baseStats.push({ name: unusedName.trim(), runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, yetToBat: false, wicketType: 'not out' });
          } else if (baseStats.length < 11) {
            baseStats.push({ name: `Batter ${baseStats.length + 1}`, runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, yetToBat: false, wicketType: 'not out' });
          }
        }

        const cand1 = nextOutState && prev.activeBatsman1Idx === playerIdx ? undefined : prev.activeBatsman1Idx;
        const cand2 = nextOutState && prev.activeBatsman2Idx === playerIdx ? undefined : prev.activeBatsman2Idx;
        const resolved = resolveActiveBatterIndices(baseStats, cand1, cand2);
        nextA1 = resolved.active1Idx;
        nextA2 = resolved.active2Idx;
        if (typeof nextA1 === 'number' && baseStats[nextA1]) {
          baseStats[nextA1] = { ...baseStats[nextA1], yetToBat: false, wicketType: 'not out' };
        }
        if (typeof nextA2 === 'number' && baseStats[nextA2]) {
          baseStats[nextA2] = { ...baseStats[nextA2], yetToBat: false, wicketType: 'not out' };
        }
        if (nextStrike === 1 && nextA2 === null && nextA1 !== null) nextStrike = 0;
        else if (nextStrike === 0 && nextA1 === null && nextA2 !== null) nextStrike = 1;
      }

      const updatedTeamScoreStr = isThisTeamBatting
        ? `${prev.score}/${nextWkts} (${Math.floor(prev.balls / bpo)}.${prev.balls % bpo})`
        : undefined;

      return {
        ...prev,
        wickets: isThisTeamBatting ? nextWkts : prev.wickets,
        team1Score: teamNum === 1 && updatedTeamScoreStr ? updatedTeamScoreStr : prev.team1Score,
        team2Score: teamNum === 2 && updatedTeamScoreStr ? updatedTeamScoreStr : prev.team2Score,
        battingStats: isThisTeamBatting ? baseStats : prev.battingStats,
        team1BattingStats: teamNum === 1 ? baseStats : prev.team1BattingStats,
        team2BattingStats: teamNum === 2 ? baseStats : prev.team2BattingStats,
        activeBatsman1Idx: isThisTeamBatting ? nextA1 : prev.activeBatsman1Idx,
        activeBatsman2Idx: isThisTeamBatting ? nextA2 : prev.activeBatsman2Idx,
        onStrikeIdx: isThisTeamBatting ? nextStrike : prev.onStrikeIdx,
      };
    });
  };

  const openInlineDismissalEditor = (pKey: string, teamNum: 1 | 2, player: PlayerStats) => {
    const raw = String(player.wicketType || '').trim();
    const isTeamBatting = teamNum === 1 ? !isT2Batting : isT2Batting;
    const defaultBowler = isTeamBatting
      ? cleanPlayerDisplayName(match.liveBowlerStats?.name || match.liveBowler)
      : '';
    let method: InlineDismissalMethod = 'Caught';
    let bowler = defaultBowler;
    let fielder = '';

    if (raw && !isGenericDismissalText(raw) && !/^not\s*out$/i.test(raw)) {
      if (/^c\s*&\s*b\b/i.test(raw)) {
        method = 'Caught & Bowled';
        bowler = cleanPlayerDisplayName(raw.replace(/^c\s*&\s*b\s*/i, '')) || defaultBowler;
      } else if (/^st(?:umped)?\b/i.test(raw)) {
        method = 'Stumped';
        const m = raw.match(/^st(?:umped)?\s+(.+?)(?:\s+b\s+(.+))?$/i);
        if (m) {
          fielder = cleanPlayerDisplayName(m[1]).replace(/^\(wk\)$/i, '');
          bowler = cleanPlayerDisplayName(m[2]) || bowler;
        }
      } else if (/^run[\s_-]*out\b/i.test(raw)) {
        method = 'Run Out';
        bowler = '';
        const m = raw.match(/^run[\s_-]*out\s*\(([^)]+)\)/i);
        if (m) fielder = m[1].trim();
      } else if (/^lbw\b/i.test(raw)) {
        method = 'LBW';
        bowler = cleanPlayerDisplayName(raw.replace(/^lbw(?:\s+b)?\s*/i, '')) || defaultBowler;
      } else if (/^hit[\s_-]*wicket\b/i.test(raw)) {
        method = 'Hit Wicket';
        bowler = cleanPlayerDisplayName(raw.replace(/^hit[\s_-]*wicket(?:\s+b)?\s*/i, '')) || defaultBowler;
      } else if (/^retired/i.test(raw)) {
        method = 'Retired Out';
        bowler = '';
      } else if (/^(?:b|bowled)\b/i.test(raw)) {
        method = 'Bowled';
        bowler = cleanPlayerDisplayName(raw.replace(/^(?:b|bowled)\s+/i, '')) || defaultBowler;
      } else if (/^(?:c|caught)\b/i.test(raw)) {
        method = 'Caught';
        const m = raw.match(/^(?:c|caught)\s+(?:(.+?)\s+)?b\s+(.+)$/i);
        if (m) {
          fielder = cleanPlayerDisplayName(m[1] || '');
          bowler = cleanPlayerDisplayName(m[2]) || defaultBowler;
        }
      }
    }

    setDismissalMethodInput(method);
    setDismissalBowlerInput(bowler);
    setDismissalFielderInput(fielder);
    setEditingDismissalKey(pKey);
  };

  const handleApplyPlayerDismissal = (teamNum: 1 | 2, playerIdx: number) => {
    const customWicketType = buildDismissalString({
      method: dismissalMethodInput,
      bowler: dismissalBowlerInput,
      catcher: dismissalMethodInput === 'Caught' ? dismissalFielderInput : undefined,
      keeper: dismissalMethodInput === 'Stumped' ? dismissalFielderInput : undefined,
      fielder: dismissalMethodInput === 'Run Out' ? dismissalFielderInput : undefined,
    });

    onUpdateMatch((prev) => {
      const bpo = prev.format === '100' ? 5 : (ballsPerOver || 6);
      const isThisTeamBatting = (teamNum === 1 && !isT2Batting) || (teamNum === 2 && isT2Batting);
      const dedicatedStats = teamNum === 1 ? prev.team1BattingStats : prev.team2BattingStats;
      const fresherStats = isThisTeamBatting
        ? selectFresherBattingStats(prev.battingStats, dedicatedStats)
        : (Array.isArray(dedicatedStats) ? dedicatedStats : []);
      const renderedPlayers = teamNum === 1 ? team1Data.players : team2Data.players;
      const baseStats = (fresherStats.length >= renderedPlayers.length ? fresherStats : renderedPlayers).map(p => ({ ...p }));

      const targetPlayer = baseStats[playerIdx];
      if (!targetPlayer) return prev;
      const wasAlreadyOut = Boolean(targetPlayer.isOut);

      baseStats[playerIdx] = {
        ...targetPlayer,
        isOut: true,
        yetToBat: false,
        wicketType: customWicketType,
      };

      let nextA1 = prev.activeBatsman1Idx;
      let nextA2 = prev.activeBatsman2Idx;
      let nextStrike = prev.onStrikeIdx ?? 0;
      let nextWkts = prev.wickets;

      if (isThisTeamBatting && !wasAlreadyOut) {
        nextWkts = Math.min(prev.maxWickets || 10, prev.wickets + 1);
        const hasWaiting = baseStats.some((p, idx) => idx !== playerIdx && !p.isOut && !isUnmappedPlayerCode(p) && idx !== prev.activeBatsman1Idx && idx !== prev.activeBatsman2Idx);
        if (!hasWaiting) {
          const teamNames = (teamNum === 1 ? prev.playerList1 : prev.playerList2) || [];
          const existingKeys = new Set(baseStats.map(p => normalizePlayerNameKey(p.name)));
          const unusedName = teamNames.find(n => {
            const k = normalizePlayerNameKey(n);
            return Boolean(k && !existingKeys.has(k));
          });
          if (unusedName) {
            baseStats.push({ name: cleanPlayerDisplayName(unusedName), runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, yetToBat: false, wicketType: 'not out' });
          } else if (baseStats.length < 11) {
            baseStats.push({ name: `Batter ${baseStats.length + 1}`, runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, yetToBat: false, wicketType: 'not out' });
          }
        }
        const cand1 = prev.activeBatsman1Idx === playerIdx ? undefined : prev.activeBatsman1Idx;
        const cand2 = prev.activeBatsman2Idx === playerIdx ? undefined : prev.activeBatsman2Idx;
        const resolved = resolveActiveBatterIndices(baseStats, cand1, cand2);
        nextA1 = resolved.active1Idx;
        nextA2 = resolved.active2Idx;
        if (typeof nextA1 === 'number' && baseStats[nextA1]) {
          baseStats[nextA1] = { ...baseStats[nextA1], yetToBat: false, wicketType: 'not out' };
        }
        if (typeof nextA2 === 'number' && baseStats[nextA2]) {
          baseStats[nextA2] = { ...baseStats[nextA2], yetToBat: false, wicketType: 'not out' };
        }
        if (nextStrike === 1 && nextA2 === null && nextA1 !== null) nextStrike = 0;
        else if (nextStrike === 0 && nextA1 === null && nextA2 !== null) nextStrike = 1;
      }

      const updatedTeamScoreStr = isThisTeamBatting && !wasAlreadyOut
        ? `${prev.score}/${nextWkts} (${Math.floor(prev.balls / bpo)}.${prev.balls % bpo})`
        : undefined;

      return {
        ...prev,
        wickets: isThisTeamBatting ? nextWkts : prev.wickets,
        team1Score: teamNum === 1 && updatedTeamScoreStr ? updatedTeamScoreStr : prev.team1Score,
        team2Score: teamNum === 2 && updatedTeamScoreStr ? updatedTeamScoreStr : prev.team2Score,
        battingStats: isThisTeamBatting ? baseStats : prev.battingStats,
        team1BattingStats: teamNum === 1 ? baseStats : prev.team1BattingStats,
        team2BattingStats: teamNum === 2 ? baseStats : prev.team2BattingStats,
        activeBatsman1Idx: isThisTeamBatting ? nextA1 : prev.activeBatsman1Idx,
        activeBatsman2Idx: isThisTeamBatting ? nextA2 : prev.activeBatsman2Idx,
        onStrikeIdx: isThisTeamBatting ? nextStrike : prev.onStrikeIdx,
      };
    });

    setEditingDismissalKey(null);
    toast.success(lang === 'bn' ? 'আউটের ধরন ও ফিল্ডার/বোলারের নাম সংরক্ষণ করা হয়েছে' : 'Dismissal details updated');
  };

  const renderTeamScorecardPanel = (teamNum: 1 | 2) => {
    const teamName = teamNum === 1 ? cleanT1 : cleanT2;
    const { players, isCurrentlyBatting } = teamNum === 1 ? team1Data : team2Data;
    const teamDisplayScore = teamNum === 1 ? team1DisplayScore : team2DisplayScore;
    const isYetToBat = teamNum === 1 ? isTeam1YetToBat : isTeam2YetToBat;

    const panelResolved = !isFinished && isCurrentlyBatting
      ? resolveActiveBatterIndices(players, active1Idx, active2Idx)
      : { active1Idx: null, active2Idx: null };
    const panelActive1Idx = panelResolved.active1Idx ?? undefined;
    const panelActive2Idx = panelResolved.active2Idx ?? undefined;

    const safePanelActive1Idx = typeof panelActive1Idx === 'number' && panelActive1Idx >= 0 ? panelActive1Idx : undefined;
    const safePanelActive2Idx = typeof panelActive2Idx === 'number' && panelActive2Idx >= 0 ? panelActive2Idx : undefined;
    const b1 = typeof safePanelActive1Idx === 'number' ? players[safePanelActive1Idx] : null;
    const b2 = typeof safePanelActive2Idx === 'number' ? players[safePanelActive2Idx] : null;
    const panelStrikerBatter = onStrikeIdx === 1 ? b2 : b1;
    const panelNonStrikerBatter = onStrikeIdx === 1 ? b1 : b2;
    const panelStrikerSlot: 1 | 2 = onStrikeIdx === 1 ? 2 : 1;
    const panelNonStrikerSlot: 1 | 2 = onStrikeIdx === 1 ? 1 : 2;
    const panelStrikerIdx = onStrikeIdx === 1 ? safePanelActive2Idx : safePanelActive1Idx;
    const panelNonStrikerIdx = onStrikeIdx === 1 ? safePanelActive1Idx : safePanelActive2Idx;

    return (
      <div
        key={`scorecard-panel-team-${teamNum}`}
        className="rounded-2xl bg-slate-950/90 border border-emerald-500/30 shadow-xl overflow-hidden"
      >
        {/* Dropdown Panel Top Header */}
        <div className="px-3.5 py-2.5 bg-gradient-to-r from-emerald-950/80 via-slate-900 to-slate-900 border-b border-white/10 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-[10px] font-black text-emerald-300 shrink-0">
              {getShortTeamName(teamName, teamNum === 1 ? 'T1' : 'T2').slice(0, 3)}
            </span>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-black text-white text-xs sm:text-sm truncate">
                {teamName} {lang === 'bn' ? 'স্কোরকার্ড' : 'Scorecard'}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-black border ${
                isCurrentlyBatting
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}>
                {isYetToBat ? (lang === 'bn' ? 'ব্যাটিং করেনি' : 'Yet to bat') : teamDisplayScore}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAddPlayerInput(showAddPlayerInput === `team${teamNum}` ? null : `team${teamNum}`)}
              className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
            >
              <UserPlus size={11} />
              <span>{lang === 'bn' ? '+ প্লেয়ার' : '+ Player'}</span>
            </button>
            <button
              type="button"
              onClick={() => toggleTeamDropdown(teamNum === 1 ? 'team1' : 'team2')}
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-slate-300 hover:text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
              title={lang === 'bn' ? 'স্কোরকার্ড কলাপ্স করুন' : 'Collapse scorecard'}
            >
              <ChevronUp size={12} />
              <span>{lang === 'bn' ? 'কলাপ্স' : 'Collapse'}</span>
            </button>
          </div>
        </div>

        {/* Add Player Input Row */}
        <AnimatePresence>
          {showAddPlayerInput === `team${teamNum}` && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-b border-white/10 bg-slate-900/90"
            >
              <div className="p-2.5 flex items-center gap-2">
                <input
                  type="text"
                  value={teamNum === 1 ? newPlayerTeam1 : newPlayerTeam2}
                  onChange={(e) => teamNum === 1 ? setNewPlayerTeam1(e.target.value) : setNewPlayerTeam2(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddPlayerToTeam(teamNum);
                  }}
                  placeholder={lang === 'bn' ? `${teamName} প্লেয়ারের নাম লিখুন...` : `Enter ${teamName} player name...`}
                  className="flex-1 bg-slate-950 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => handleAddPlayerToTeam(teamNum)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  {lang === 'bn' ? 'যোগ করুন' : 'Add'}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active On-Crease Striker & Non-Striker Summary (if this team is currently batting) */}
        {isCurrentlyBatting && !isUpcomingMatch && (b1 || b2) && (
          <div className="p-2.5 bg-slate-900/60 border-b border-white/5">
            <div className="flex items-center justify-between mb-1.5 px-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                <Flame size={11} />
                {lang === 'bn' ? 'বর্তমানে ক্রিজে ব্যাটিংরত' : 'Currently at the Crease'}
              </span>
              <button
                type="button"
                onClick={onSwapStrike}
                className="px-2 py-0.5 rounded-md bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-indigo-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
              >
                <RefreshCw size={10} />
                <span>{lang === 'bn' ? 'স্ট্রাইক বদল' : 'Swap Strike'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
              {[
                { batter: panelStrikerBatter, slot: panelStrikerSlot, idx: panelStrikerIdx, isStrike: true },
                { batter: panelNonStrikerBatter, slot: panelNonStrikerSlot, idx: panelNonStrikerIdx, isStrike: false }
              ].map(({ batter, slot, idx, isStrike }) => (
                <motion.div
                  layout
                  key={`crease-b-${batter?.name || slot}-${isStrike ? 'striker' : 'nonstriker'}`}
                  onClick={() => typeof idx === 'number' && onSelectBatter(slot, idx)}
                  className={`p-2 sm:p-2.5 rounded-xl border transition-all ${typeof idx === 'number' ? 'cursor-pointer' : 'opacity-65'} flex flex-col justify-between gap-1 min-w-0 ${
                    isStrike
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-white shadow-sm'
                      : 'bg-slate-900/90 border-white/10 text-slate-200 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-0.5 min-w-0">
                      <span className="text-[11px] sm:text-xs font-black truncate">
                        {batter
                          ? (String(batter.name || '').replace(/\*+$/, '').trim() || (lang === 'bn' ? `ব্যাটার ${slot}` : `Batter ${slot}`))
                          : (lang === 'bn' ? 'অপেক্ষমাণ' : 'Next Batter')}
                      </span>
                      {batter && isStrike && (
                        <span className="text-emerald-400 font-black text-xs shrink-0">*</span>
                      )}
                    </div>
                    <div className="text-right shrink-0 font-mono leading-none whitespace-nowrap">
                      <span className="text-sm sm:text-lg font-black text-emerald-300">{batter?.runs ?? 0}</span>
                      <span className="text-[10px] sm:text-[11px] text-slate-400 ml-0.5">({batter?.balls ?? 0})</span>
                    </div>
                  </div>
                  <div className="text-[9.5px] sm:text-[10px] text-slate-400 font-mono whitespace-nowrap truncate">
                    4s: {batter?.fours ?? 0} • 6s: {batter?.sixes ?? 0} • SR: {batter && batter.balls > 0 ? ((batter.runs / batter.balls) * 100).toFixed(0) : '0'}
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        )}

        {/* Expandable Players Table */}
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse table-fixed sm:table-auto">
            <thead>
              <tr className="bg-slate-900/90 text-[9px] sm:text-[10px] uppercase font-black tracking-wide sm:tracking-wider text-slate-400 border-b border-white/5">
                <th className="py-2 pl-2 pr-1 sm:pl-3 sm:pr-2">{lang === 'bn' ? 'প্লেয়ার' : 'Player'}</th>
                <th className="py-2 px-0.5 sm:px-1.5 w-[24px] sm:w-auto text-center">{lang === 'bn' ? 'রান' : 'R'}</th>
                <th className="py-2 px-0.5 sm:px-1.5 w-[24px] sm:w-auto text-center">{lang === 'bn' ? 'বল' : 'B'}</th>
                <th className="py-2 px-0.5 sm:px-1.5 w-[20px] sm:w-auto text-center">4s</th>
                <th className="py-2 px-0.5 sm:px-1.5 w-[20px] sm:w-auto text-center">6s</th>
                <th className="py-2 px-0.5 sm:px-1.5 w-[34px] sm:w-auto text-center">SR</th>
                <th className="py-2 pl-0.5 pr-1.5 sm:pl-1.5 sm:pr-3 w-[64px] sm:w-auto text-right">{lang === 'bn' ? 'বিস্তারিত' : 'Info'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-[11px] sm:text-xs">
              {players.map((p, idx) => {
                if (isUnmappedShortCode(p)) return null;
                const visibleOrder = players.slice(0, idx).filter(x => !isUnmappedShortCode(x)).length + 1;
                const pKey = `team-${teamNum}-p-${idx}`;
                const isRowExpanded = expandedPlayerKey === pKey;
                const isActiveB1 = isCurrentlyBatting && !isFinished && idx === safePanelActive1Idx && !p.isOut && !p.yetToBat;
                const isActiveB2 = isCurrentlyBatting && !isFinished && idx === safePanelActive2Idx && !p.isOut && !p.yetToBat;
                const isOnStrike = (isActiveB1 && onStrikeIdx === 0) || (isActiveB2 && onStrikeIdx === 1);
                const isEffectivelyYetToBat = Boolean(p.yetToBat) || (!p.isOut && p.balls === 0 && p.runs === 0 && !isActiveB1 && !isActiveB2 && p.wicketType !== 'not out');
                const srVal = p.balls > 0 ? ((p.runs / p.balls) * 100).toFixed(1) : '0.0';
                const boundaryRuns = (p.fours || 0) * 4 + (p.sixes || 0) * 6;
                const boundaryPct = p.runs > 0 ? Math.min(100, Math.round((boundaryRuns / p.runs) * 100)) : 0;
                const dismInfo = p.isOut ? formatCricketDismissal(p.wicketType, lang) : null;
                const cleanDispName = cleanPlayerDisplayName(p.name) || String(p.name || '').replace(/\*+$/, '').trim();

                return (
                  <React.Fragment key={pKey}>
                    <tr
                      onClick={() => setExpandedPlayerKey(isRowExpanded ? null : pKey)}
                      className={`transition-colors cursor-pointer ${
                        isActiveB1 || isActiveB2
                          ? 'bg-emerald-500/10 hover:bg-emerald-500/15 font-bold text-white'
                          : 'hover:bg-white/5 text-slate-200'
                      }`}
                    >
                      <td className="py-2 sm:py-2.5 pl-2 pr-1 sm:pl-3 sm:pr-2 font-bold min-w-0">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                            <span className="text-[9px] font-mono text-slate-500 w-3.5 shrink-0">{visibleOrder}.</span>
                            <span className="leading-tight break-words sm:truncate min-w-0">{cleanDispName}</span>
                            {onOpenPlayerProfile && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenPlayerProfile(cleanDispName, teamName);
                                }}
                                className="p-0.5 rounded bg-indigo-500/15 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-400/30 cursor-pointer shrink-0 transition-colors"
                                title={lang === 'bn' ? 'প্লেয়ার প্রোফাইল দেখুন' : 'View Player Profile'}
                              >
                                <User size={9} />
                              </button>
                            )}
                            {isOnStrike && (
                              <span className="px-1 sm:px-1.5 py-0.2 rounded bg-emerald-500/25 border border-emerald-400/50 text-emerald-300 text-[9px] font-black shrink-0">
                                *
                              </span>
                            )}
                            {isActiveB1 && !isOnStrike && (
                              <span className="px-1 py-0.2 rounded bg-indigo-500/20 text-indigo-300 text-[8px] font-black shrink-0">B1</span>
                            )}
                            {isActiveB2 && !isOnStrike && (
                              <span className="px-1 py-0.2 rounded bg-cyan-500/20 text-cyan-300 text-[8px] font-black shrink-0">B2</span>
                            )}
                          </div>
                          {p.isOut && dismInfo && (
                            <span className="text-[9.5px] sm:text-[10px] font-normal text-rose-300/90 pl-4 sm:pl-5 whitespace-normal break-words leading-snug">
                              {dismInfo.detail || dismInfo.badge}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono font-black text-white tabular-nums whitespace-nowrap">{isEffectivelyYetToBat ? '-' : p.runs}</td>
                      <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono text-slate-400 tabular-nums whitespace-nowrap">{isEffectivelyYetToBat ? '-' : p.balls}</td>
                      <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono text-amber-300 tabular-nums whitespace-nowrap">{isEffectivelyYetToBat ? '-' : p.fours}</td>
                      <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono text-purple-300 tabular-nums whitespace-nowrap">{isEffectivelyYetToBat ? '-' : p.sixes}</td>
                      <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono text-cyan-300 text-[10px] sm:text-[11px] tabular-nums whitespace-nowrap">{isEffectivelyYetToBat ? '-' : srVal}</td>
                      <td className="py-2 sm:py-2.5 pl-0.5 pr-1.5 sm:pl-1.5 sm:pr-3 text-right">
                        <div className="inline-flex items-center justify-end gap-0.5 sm:gap-1.5 max-w-full">
                          {p.isOut ? (
                            <span className="px-1 sm:px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[8px] sm:text-[9px] font-black uppercase whitespace-nowrap">
                              {dismInfo?.badge || (lang === 'bn' ? 'আউট' : 'Out')}
                            </span>
                          ) : !isEffectivelyYetToBat ? (
                            <span className="px-1 sm:px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[8px] sm:text-[9px] font-black uppercase whitespace-nowrap">
                              <span className="sm:hidden">{lang === 'bn' ? 'নট' : 'NO'}</span>
                              <span className="hidden sm:inline">{lang === 'bn' ? 'নট আউট' : 'Not Out'}</span>
                            </span>
                          ) : (
                            <span className="px-1 sm:px-1.5 py-0.5 rounded-full bg-white/5 text-slate-400 text-[8px] sm:text-[9px] font-bold whitespace-nowrap">
                              <span className="sm:hidden">{lang === 'bn' ? 'বাকি' : 'YTB'}</span>
                              <span className="hidden sm:inline">{lang === 'bn' ? 'অপেক্ষমাণ' : 'Yet to Bat'}</span>
                            </span>
                          )}
                          {isRowExpanded ? (
                            <ChevronUp size={12} className="text-emerald-400 shrink-0" />
                          ) : (
                            <ChevronDown size={12} className="text-slate-400 shrink-0" />
                          )}
                        </div>
                      </td>
                    </tr>

                    {/* Per-Player Expandable Details & Quick Edit Dropdown */}
                    <AnimatePresence>
                      {isRowExpanded && (
                        <motion.tr
                          key={`${pKey}-expanded`}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                        >
                          <td colSpan={7} className="p-0 bg-slate-900/95 border-b border-emerald-500/20">
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="overflow-hidden"
                            >
                              <div className="p-3 space-y-2.5">
                                {/* Detailed Stats Badges */}
                                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-center font-mono">
                                  <div className="p-1.5 rounded-xl bg-slate-950/90 border border-white/10">
                                    <div className="text-[9px] text-slate-400 uppercase font-sans">{lang === 'bn' ? 'রান (বল)' : 'Runs (Balls)'}</div>
                                    <div className="text-xs font-black text-white">{p.runs} ({p.balls})</div>
                                  </div>
                                  <div className="p-1.5 rounded-xl bg-slate-950/90 border border-white/10">
                                    <div className="text-[9px] text-slate-400 uppercase font-sans">{lang === 'bn' ? 'স্ট্রাইক রেট' : 'Strike Rate'}</div>
                                    <div className="text-xs font-black text-cyan-300">{srVal}</div>
                                  </div>
                                  <div className="p-1.5 rounded-xl bg-slate-950/90 border border-white/10">
                                    <div className="text-[9px] text-slate-400 uppercase font-sans">{lang === 'bn' ? 'চার / ছয়' : '4s / 6s'}</div>
                                    <div className="text-xs font-black text-amber-300">{p.fours} / {p.sixes}</div>
                                  </div>
                                  <div className="p-1.5 rounded-xl bg-slate-950/90 border border-white/10">
                                    <div className="text-[9px] text-slate-400 uppercase font-sans">{lang === 'bn' ? 'বাউন্ডারি রান' : 'Boundary %'}</div>
                                    <div className="text-xs font-black text-emerald-300">{boundaryRuns} ({boundaryPct}%)</div>
                                  </div>
                                  <div className="p-1.5 rounded-xl bg-slate-950/90 border border-white/10 col-span-3 sm:col-span-1">
                                    <div className="text-[9px] text-slate-400 uppercase font-sans">{lang === 'bn' ? 'স্ট্যাটাস' : 'Status'}</div>
                                    <div className="text-xs font-black text-indigo-300 whitespace-normal break-words">
                                      {p.isOut ? (dismInfo?.detail || dismInfo?.badge || (lang === 'bn' ? 'আউট' : 'Out')) : (lang === 'bn' ? 'নট আউট' : 'Not Out')}
                                    </div>
                                  </div>
                                </div>

                                {/* Inline Dismissal Editor (when marking out or editing out details) */}
                                {editingDismissalKey === pKey && (() => {
                                  const oppBowlers = (teamNum === 1 ? team1Bowlers : team2Bowlers).map((b) => cleanPlayerDisplayName(b.name)).filter(Boolean);
                                  const oppSquad = ((teamNum === 1 ? match.playerList2 : match.playerList1) || [])
                                    .map((nm) => cleanPlayerDisplayName(nm))
                                    .filter((nm) => Boolean(nm && !isRawUnmappedCodeString(nm)));
                                  const fielderOptions = Array.from(new Set([...oppSquad, ...oppBowlers]));
                                  const needsBowler = dismissalMethodInput !== 'Run Out' && dismissalMethodInput !== 'Retired Out';
                                  const needsFielder = dismissalMethodInput === 'Caught' || dismissalMethodInput === 'Stumped' || dismissalMethodInput === 'Run Out';
                                  const fielderLabel = dismissalMethodInput === 'Stumped'
                                    ? (lang === 'bn' ? 'কিপারের নাম' : 'Wicketkeeper Name')
                                    : dismissalMethodInput === 'Run Out'
                                      ? (lang === 'bn' ? 'রান আউট কারীর নাম' : 'Run Out Fielder(s)')
                                      : (lang === 'bn' ? 'ক্যাচারের নাম' : 'Catcher Name');
                                  return (
                                    <div
                                      onClick={(e) => e.stopPropagation()}
                                      className="p-2.5 rounded-xl bg-slate-950/95 border border-rose-500/35 space-y-2"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-black uppercase tracking-wider text-rose-300">
                                          {lang === 'bn' ? 'আউটের ধরন ও বোলার/ফিল্ডার নির্বাচন' : 'Set Dismissal Type & Fielder/Bowler'}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => setEditingDismissalKey(null)}
                                          className="text-slate-400 hover:text-white cursor-pointer"
                                        >
                                          <X size={13} />
                                        </button>
                                      </div>

                                      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1">
                                        {([
                                          { val: 'Caught', bn: 'ক্যাচ' },
                                          { val: 'Bowled', bn: 'বোল্ড' },
                                          { val: 'LBW', bn: 'এলবিডব্লিউ' },
                                          { val: 'Run Out', bn: 'রান আউট' },
                                          { val: 'Stumped', bn: 'স্টাম্পিং' },
                                          { val: 'Caught & Bowled', bn: 'কট ও বোল্ড' },
                                          { val: 'Hit Wicket', bn: 'হিট উই.' },
                                          { val: 'Retired Out', bn: 'রিটায়ার্ড' },
                                        ] as Array<{ val: InlineDismissalMethod; bn: string }>).map((opt) => (
                                          <button
                                            key={opt.val}
                                            type="button"
                                            onClick={() => setDismissalMethodInput(opt.val)}
                                            className={`py-1 px-1.5 rounded-lg text-[10px] font-bold border cursor-pointer transition-all ${
                                              dismissalMethodInput === opt.val
                                                ? 'bg-rose-600 text-white border-rose-400'
                                                : 'bg-slate-900 text-slate-300 border-white/10 hover:border-white/25'
                                            }`}
                                          >
                                            {lang === 'bn' ? opt.bn : opt.val}
                                          </button>
                                        ))}
                                      </div>

                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {needsBowler && (
                                          <div className="space-y-1">
                                            <label className="text-[9px] font-bold uppercase text-slate-400">
                                              {lang === 'bn' ? 'বোলারের নাম' : 'Bowler Name'}
                                            </label>
                                            <input
                                              type="text"
                                              value={dismissalBowlerInput}
                                              onChange={(e) => setDismissalBowlerInput(e.target.value)}
                                              placeholder={lang === 'bn' ? 'বোলারের নাম...' : 'Bowler name...'}
                                              className="w-full bg-slate-900 border border-slate-700 focus:border-rose-400 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                            />
                                            {oppBowlers.length > 0 && (
                                              <div className="flex flex-wrap gap-1">
                                                {oppBowlers.slice(0, 6).map((bwName) => (
                                                  <button
                                                    key={bwName}
                                                    type="button"
                                                    onClick={() => setDismissalBowlerInput(bwName)}
                                                    className="px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/25 text-[9px] cursor-pointer"
                                                  >
                                                    {bwName}
                                                  </button>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        )}

                                        {needsFielder && (
                                          <div className="space-y-1">
                                            <label className="text-[9px] font-bold uppercase text-slate-400">{fielderLabel}</label>
                                            <input
                                              type="text"
                                              value={dismissalFielderInput}
                                              onChange={(e) => setDismissalFielderInput(e.target.value)}
                                              placeholder={fielderLabel}
                                              className="w-full bg-slate-900 border border-slate-700 focus:border-rose-400 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                            />
                                            {fielderOptions.length > 0 && (
                                              <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                                                {fielderOptions.slice(0, 11).map((fName) => (
                                                  <button
                                                    key={fName}
                                                    type="button"
                                                    onClick={() => setDismissalFielderInput(fName)}
                                                    className="px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/30 text-amber-200 border border-amber-400/25 text-[9px] cursor-pointer"
                                                  >
                                                    {fName}
                                                  </button>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>

                                      <div className="flex items-center justify-end gap-1.5 pt-1">
                                        <button
                                          type="button"
                                          onClick={() => setEditingDismissalKey(null)}
                                          className="px-2.5 py-1 rounded-lg bg-white/10 text-slate-300 text-[10px] font-bold cursor-pointer"
                                        >
                                          {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleApplyPlayerDismissal(teamNum, idx)}
                                          className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                        >
                                          <Check size={11} />
                                          <span>{lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save Out'}</span>
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })()}

                                {/* Quick Player Action Controls */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                  <div className="flex flex-wrap items-center gap-1">
                                    {[0, 1, 2, 4, 6].map((rVal) => (
                                      <button
                                        key={rVal}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleQuickPlayerRun(teamNum, idx, rVal);
                                        }}
                                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-black border cursor-pointer transition-all active:scale-95 ${
                                          rVal === 4
                                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                                            : rVal === 6
                                              ? 'bg-purple-500/20 border-purple-400/40 text-purple-300'
                                              : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
                                        }`}
                                      >
                                        +{rVal}
                                      </button>
                                    ))}
                                    {p.isOut ? (
                                      <>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openInlineDismissalEditor(pKey, teamNum, p);
                                          }}
                                          className="px-2 py-1 rounded-lg text-[10px] font-bold border bg-rose-500/20 border-rose-400/40 text-rose-200 cursor-pointer transition-all"
                                        >
                                          {lang === 'bn' ? 'আউটের ধরণ' : 'Edit Out'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setEditingDismissalKey(null);
                                            handleTogglePlayerOut(teamNum, idx);
                                          }}
                                          className="px-2 py-1 rounded-lg text-[10px] font-bold border bg-emerald-500/20 border-emerald-400/40 text-emerald-300 cursor-pointer transition-all"
                                        >
                                          {lang === 'bn' ? 'নট আউট করুন' : 'Mark Not Out'}
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openInlineDismissalEditor(pKey, teamNum, p);
                                        }}
                                        className="px-2 py-1 rounded-lg text-[10px] font-bold border bg-rose-500/20 border-rose-400/40 text-rose-300 cursor-pointer transition-all"
                                      >
                                        {lang === 'bn' ? 'আউট করুন' : 'Mark Out'}
                                      </button>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    {onOpenPlayerProfile && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onOpenPlayerProfile(cleanDispName, teamName);
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                      >
                                        <User size={10} />
                                        <span>{lang === 'bn' ? 'প্রোফাইল' : 'Profile'}</span>
                                      </button>
                                    )}
                                    {isCurrentlyBatting && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onEditPlayer(idx);
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                      >
                                        <Edit3 size={10} />
                                        <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setExpandedPlayerKey(null);
                                      }}
                                      className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <ChevronUp size={11} />
                                      <span>{lang === 'bn' ? 'কলাপ্স' : 'Collapse'}</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </motion.div>
                          </td>
                        </motion.tr>
                      )}
                    </AnimatePresence>
                  </React.Fragment>
                );
              })}
            </tbody>
            {!isYetToBat && (
              <tfoot>
                <tr className="bg-slate-900/95 border-t border-emerald-500/20 text-[11px] sm:text-xs font-black">
                  <td className="py-2 pl-2 pr-1 sm:pl-3 sm:pr-2 text-emerald-300 uppercase tracking-wider text-[10px]">
                    {lang === 'bn' ? 'মোট স্কোর' : 'Total'}
                  </td>
                  <td colSpan={6} className="py-2 pl-1 pr-2 sm:pl-2 sm:pr-3 text-right font-mono text-white">
                    {teamDisplayScore}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Fall of Wickets (if any) */}
        {isCurrentlyBatting && match.history && match.history.some(e => e.isWicket) && (
          <div className="p-2.5 bg-slate-900/70 border-t border-white/5">
            <div className="flex items-center gap-1.5 mb-1.5">
              <TrendingDown size={12} className="text-rose-400" />
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                {t.fallOfWickets || (lang === 'bn' ? 'উইকেটের পতন' : 'Fall of Wickets')}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[...match.history]
                .reverse()
                .filter(e => e.isWicket)
                .map((e, wIdx) => (
                  <span
                    key={wIdx}
                    className="px-2 py-0.5 rounded-lg bg-slate-950 border border-rose-500/25 text-[10px] font-mono text-slate-300"
                  >
                    <strong className="text-rose-400">{e.score}/{wIdx + 1}</strong> ({Math.floor(e.totalBallsAtEvent / ballsPerOver)}.{e.totalBallsAtEvent % ballsPerOver} ov)
                  </span>
                ))}
            </div>
          </div>
        )}

        {/* Bowling Scorecard Section for this Innings */}
        {(() => {
          const inningsBowlers = teamNum === 1 ? team1Bowlers : team2Bowlers;
          const bowlingTeamLabel = teamNum === 1 ? cleanT2 : cleanT1;
          return (
            <div className="border-t border-white/10 bg-slate-950/95">
              <div className="px-3.5 py-2 bg-gradient-to-r from-cyan-950/70 via-slate-900 to-slate-900 border-b border-white/10 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs">🎯</span>
                  <span className="text-[11px] font-black uppercase tracking-wider text-cyan-300">
                    {lang === 'bn'
                      ? `বোলিং স্কোরকার্ড (${bowlingTeamLabel})`
                      : `Bowling Scorecard (${bowlingTeamLabel})`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-slate-400">
                    {inningsBowlers.length} {lang === 'bn' ? 'বোলার' : 'Bowlers'}
                  </span>
                  {!isFinished && (
                    <button
                      type="button"
                      onClick={() => setShowAddBowlerForTeam(showAddBowlerForTeam === teamNum ? null : teamNum)}
                      className="px-2 py-0.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
                    >
                      <Plus size={10} />
                      <span>{lang === 'bn' ? 'বোলার' : 'Bowler'}</span>
                    </button>
                  )}
                </div>
              </div>
              <AnimatePresence>
                {showAddBowlerForTeam === teamNum && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden border-b border-white/10 bg-slate-900/90"
                  >
                    <div className="p-2.5 flex items-center gap-2">
                      <input
                        type="text"
                        value={newBowlerName}
                        onChange={(e) => setNewBowlerName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddBowlerToTeam(teamNum);
                        }}
                        placeholder={lang === 'bn' ? `${bowlingTeamLabel} বোলারের নাম লিখুন...` : `Enter ${bowlingTeamLabel} bowler name...`}
                        className="flex-1 bg-slate-950 border border-slate-700 focus:border-cyan-400 rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleAddBowlerToTeam(teamNum)}
                        className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'bn' ? 'যোগ করুন' : 'Add'}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="w-full overflow-x-auto">
                <table className="w-full text-left border-collapse table-fixed sm:table-auto">
                  <thead>
                    <tr className="bg-slate-900/90 text-[9px] sm:text-[10px] font-black uppercase tracking-wide sm:tracking-wider text-slate-400 border-b border-white/10">
                      <th className="py-2 pl-2 pr-1 sm:pl-3 sm:pr-2">{lang === 'bn' ? 'বোলার' : 'Bowler'}</th>
                      <th className="py-2 px-0.5 sm:px-1.5 w-[32px] sm:w-auto text-center">O</th>
                      <th className="py-2 px-0.5 sm:px-1.5 w-[22px] sm:w-auto text-center">M</th>
                      <th className="py-2 px-0.5 sm:px-1.5 w-[28px] sm:w-auto text-center">R</th>
                      <th className="py-2 px-0.5 sm:px-1.5 w-[26px] sm:w-auto text-center">W</th>
                      <th className="py-2 pl-0.5 pr-2 sm:pl-1.5 sm:pr-3 w-[44px] sm:w-auto text-right">ECON</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-[11px] sm:text-xs">
                    {inningsBowlers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-4 px-3 text-center text-[11px] font-bold text-slate-400">
                          {lang === 'bn' ? 'এই ইনিংসের বোলিং ডাটা এখনও শুরু হয়নি' : 'No bowling figures recorded for this innings yet'}
                        </td>
                      </tr>
                    ) : inningsBowlers.map((bw, bIdx) => {
                      const isActiveBowler =
                        isCurrentlyBatting &&
                        !isFinished &&
                        match.liveBowlerStats &&
                        normalizePlayerNameKey(match.liveBowlerStats.name) === normalizePlayerNameKey(bw.name);
                      return (
                        <tr
                          key={`team-${teamNum}-bw-${bIdx}-${bw.name}`}
                          onClick={() => onOpenPlayerProfile?.(bw.name, bowlingTeamLabel)}
                          className={`transition-colors ${onOpenPlayerProfile ? 'cursor-pointer' : ''} ${
                            isActiveBowler
                              ? 'bg-cyan-500/10 font-bold text-white'
                              : 'hover:bg-white/5 text-slate-200'
                          }`}
                        >
                          <td className="py-2 sm:py-2.5 pl-2 pr-1 sm:pl-3 sm:pr-2 font-bold min-w-0">
                            <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                              <span className="text-[9px] font-mono text-slate-500 w-3.5 shrink-0">{bIdx + 1}.</span>
                              <span className="truncate min-w-0">{bw.name}</span>
                              {onOpenPlayerProfile && (
                                <User size={9} className="text-cyan-400/80 shrink-0" />
                              )}
                              {isActiveBowler ? (
                                <span className="px-1 sm:px-1.5 py-0.2 rounded bg-cyan-500/25 border border-cyan-400/50 text-cyan-300 text-[8px] font-black uppercase shrink-0">
                                  BOWL
                                </span>
                              ) : (isCurrentlyBatting && !isFinished && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSelectActiveBowler(teamNum, bw);
                                  }}
                                  className="px-1 sm:px-1.5 py-0.2 rounded bg-white/10 hover:bg-cyan-500/25 border border-white/15 hover:border-cyan-400/50 text-slate-300 hover:text-cyan-200 text-[8px] font-bold uppercase cursor-pointer shrink-0 transition-colors"
                                  title={lang === 'bn' ? 'এই বোলারকে সক্রিয় করুন' : 'Set as active bowler'}
                                >
                                  {lang === 'bn' ? 'বোলিং' : 'Bowl'}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono text-slate-300 tabular-nums whitespace-nowrap">{bw.overs || '0.0'}</td>
                          <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono text-slate-400 tabular-nums whitespace-nowrap">{bw.maidens ?? 0}</td>
                          <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono font-bold text-white tabular-nums whitespace-nowrap">{bw.runs ?? 0}</td>
                          <td className="py-2 sm:py-2.5 px-0.5 sm:px-1.5 text-center font-mono font-black tabular-nums whitespace-nowrap">
                            {(bw.wickets ?? 0) > 0 ? (
                              <span className="px-1 sm:px-1.5 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-emerald-300">
                                {bw.wickets}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="py-2 sm:py-2.5 pl-0.5 pr-2 sm:pl-1.5 sm:pr-3 text-right font-mono text-amber-300 text-[10px] sm:text-[11px] tabular-nums whitespace-nowrap">
                            {bw.economy || '0.00'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {/* Bottom Collapse Bar */}
        <button
          type="button"
          onClick={() => toggleTeamDropdown(teamNum === 1 ? 'team1' : 'team2')}
          className="w-full py-2 bg-slate-900/90 hover:bg-slate-800/90 border-t border-white/10 text-[11px] font-black text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <ChevronUp size={14} />
          <span>{lang === 'bn' ? `${teamName} স্কোরকার্ড কলাপ্স করুন` : `Collapse ${teamName} Scorecard`}</span>
        </button>
      </div>
    );
  };

  const splitRunsAndWickets = (mainScore: string): { runsPart: string; wicketsPart: string | null } => {
    const slashIdx = mainScore.indexOf('/');
    if (slashIdx !== -1) {
      return {
        runsPart: mainScore.slice(0, slashIdx),
        wicketsPart: mainScore.slice(slashIdx + 1)
      };
    }
    return { runsPart: mainScore, wicketsPart: null };
  };

  const t1ScoreParts = (() => {
    const trimmed = (team1DisplayScore || '').trim();
    const m = trimmed.match(/^(\d+(?:\/\d+)?)\s*\(([^)]+)\)$/);
    const mainScore = m
      ? m[1]
      : (!isT2Batting && !isUpcomingMatch ? (trimmed || `${match.score}/${match.wickets}`) : (trimmed || '0/0'));
    const oversPart = m
      ? `(${m[2].replace(/\s*ov$/i, '')})`
      : (!isT2Batting && !isUpcomingMatch ? `(${oversDisplay})` : '');
    return { mainScore, oversPart, ...splitRunsAndWickets(mainScore) };
  })();

  const t2ScoreParts = (() => {
    const trimmed = (team2DisplayScore || '').trim();
    const m = trimmed.match(/^(\d+(?:\/\d+)?)\s*\(([^)]+)\)$/);
    const mainScore = m
      ? m[1]
      : (isT2Batting && !isUpcomingMatch ? (trimmed || `${match.score}/${match.wickets}`) : (trimmed || '0/0'));
    const oversPart = m
      ? `(${m[2].replace(/\s*ov$/i, '')})`
      : (isT2Batting && !isUpcomingMatch ? `(${oversDisplay})` : '');
    return { mainScore, oversPart, ...splitRunsAndWickets(mainScore) };
  })();

  // Active Batting & Bowling Players for the 3-Column Broadcast Bar (Batter* | Batter | Bowler)
  const activeBattingTeamData = isT2Batting ? team2Data : team1Data;
  const activeBowlingTeamBowlers = isT2Batting ? team2Bowlers : team1Bowlers;
  const activeBattingPlayers = activeBattingTeamData.players;
  const { active1Idx: cardResolved1, active2Idx: cardResolved2 } = resolveActiveBatterIndices(
    activeBattingPlayers,
    active1Idx,
    active2Idx
  );

  const resolvedB1Idx = cardResolved1;
  const resolvedB2Idx = cardResolved2 !== null && cardResolved2 !== resolvedB1Idx ? cardResolved2 : null;

  const strikerIdx = onStrikeIdx === 1 ? (resolvedB2Idx ?? resolvedB1Idx ?? -1) : (resolvedB1Idx ?? resolvedB2Idx ?? -1);
  const nonStrikerIdx = strikerIdx === resolvedB1Idx ? (resolvedB2Idx ?? -1) : (resolvedB1Idx ?? -1);

  const rawStriker = strikerIdx >= 0 ? activeBattingPlayers[strikerIdx] : undefined;
  const rawNonStriker = nonStrikerIdx >= 0 ? activeBattingPlayers[nonStrikerIdx] : undefined;

  const strikerBatter = {
    ...(rawStriker || { runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false }),
    name: rawStriker
      ? (String(rawStriker.name || '').replace(/\*+$/, '').trim() || (lang === 'bn' ? 'ব্যাটসম্যান ১' : 'Batter 1'))
      : (lang === 'bn' ? 'অপেক্ষমাণ ব্যাটার' : 'Next Batter')
  };
  const nonStrikerBatter = {
    ...(rawNonStriker || { runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false }),
    name: rawNonStriker
      ? (String(rawNonStriker.name || '').replace(/\*+$/, '').trim() || (lang === 'bn' ? 'ব্যাটসম্যান ২' : 'Batter 2'))
      : (lang === 'bn' ? 'অপেক্ষমাণ ব্যাটার' : 'Next Batter')
  };

  const strikerSR = strikerBatter.balls > 0 ? ((strikerBatter.runs / strikerBatter.balls) * 100).toFixed(1) : '0.0';
  const nonStrikerSR = nonStrikerBatter.balls > 0 ? ((nonStrikerBatter.runs / nonStrikerBatter.balls) * 100).toFixed(1) : '0.0';

  const safeStr = (val: any, fallback = ''): string => {
    if (val === null || val === undefined) return fallback;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed === '[object Object]' || trimmed.includes('[object Object]')) return fallback;
      return trimmed;
    }
    if (typeof val === 'number') return String(val);
    if (typeof val === 'object') {
      const candidate = val.name ?? val.u ?? val.b ?? val.val ?? val.runs ?? val.symbol ?? val.text;
      if (candidate !== undefined && candidate !== null && typeof candidate !== 'object') {
        const s = String(candidate).trim();
        if (s && s !== '[object Object]') return s;
      }
      return fallback;
    }
    return fallback;
  };

  const matchedCardBowler = (() => {
    const candidateName = safeStr(match.liveBowlerStats?.name) || safeStr(match.liveBowler);
    if (candidateName) {
      const found = activeBowlingTeamBowlers.find(b => b.name.toLowerCase() === candidateName.toLowerCase());
      if (found) return found;
    }
    if (activeBowlingTeamBowlers.length > 0) {
      return activeBowlingTeamBowlers[activeBowlingTeamBowlers.length - 1];
    }
    return undefined;
  })();

  const rawBowlerCandidate =
    safeStr(match.liveBowlerStats?.name) ||
    safeStr(match.liveBowler) ||
    safeStr(matchedCardBowler?.name) ||
    (lang === 'bn' ? 'বোলার' : 'Bowler');
  const cleanBowlerName = ((!rawBowlerCandidate || rawBowlerCandidate === '[object Object]')
    ? (lang === 'bn' ? 'বোলার' : 'Bowler')
    : rawBowlerCandidate).replace(/\*+$/, '').trim();

  const bwRunsVal = isUpcomingMatch ? 0 : (match.liveBowlerStats?.runs ?? matchedCardBowler?.runs ?? 0);
  const bwWktsVal = isUpcomingMatch ? 0 : (match.liveBowlerStats?.wickets ?? matchedCardBowler?.wickets ?? 0);
  const bwOversStr = isUpcomingMatch ? '0.0' : (safeStr(match.liveBowlerStats?.overs) || safeStr(matchedCardBowler?.overs) || '0.0');
  const bwMaidensVal = match.liveBowlerStats?.maidens ?? matchedCardBowler?.maidens ?? 0;
  const bwEconStr = isUpcomingMatch
    ? '0.00'
    : computeBowlerEcon(bwRunsVal, bwOversStr, safeStr(match.liveBowlerStats?.economy) || safeStr(matchedCardBowler?.economy));

  const activeBowlerStats = {
    name: cleanBowlerName,
    wickets: bwWktsVal,
    runs: bwRunsVal,
    overs: bwOversStr,
    maidens: bwMaidensVal,
    economy: bwEconStr
  };

  const formatBallSymbolToCallout = (sym?: any): string => {
    const s = safeStr(sym);
    if (!s || s === '[object Object]') return '';
    if (/^(?:ball|ball\s*start|ball\s*in\s*air|bowling|bowler\s*running|in\s*air)$/i.test(s)) return 'Ball';
    if (/^(?:0|•|\.|dot|dot\s*ball|0\s*runs?|no\s*run)$/i.test(s)) return '.';
    const runM = s.match(/^([1-6])(?:\s*runs?)?$/i);
    if (runM) return runM[1];
    if (/^four$/i.test(s)) return '4';
    if (/^six$/i.test(s)) return '6';

    // Free Hit -> Fire
    if (/^(?:free\s*hit|fh)(?:\s*🔥)?$/i.test(s)) return 'Free Hit 🔥';

    // Wide/NoBall + Wicket (e.g. WD+W, NB+W)
    if (/^(?:wd|wide)(?:\s*\+\s*|\s*)(?:w|wkt|wicket|out)$/i.test(s) || /^(?:w|wkt)(?:\s*\+\s*|\s*)(?:wd|wide)$/i.test(s)) {
      return 'WD+W';
    }
    if (/^(?:nb|no\s*ball)(?:\s*\+\s*|\s*)(?:w|wkt|wicket|out)(?:\s*🔥)?$/i.test(s) || /^(?:w|wkt)(?:\s*\+\s*|\s*)(?:nb|no\s*ball)(?:\s*🔥)?$/i.test(s)) {
      return 'NB+W';
    }

    // No Ball: NB, NB+1 .. NB+6 (Fire)
    if (/^(?:nb|no\s*ball|0\s*nb|nb\s*\+?\s*0)(?:\s*🔥)?$/i.test(s)) return 'NB 🔥';
    const nbM = s.match(/^(?:(\d+)\s*(?:nb|no\s*ball)|(?:nb|no\s*ball)\s*\+?\s*(\d+))(?:\s*🔥)?$/i);
    if (nbM) {
      const r = parseInt(nbM[1] || nbM[2] || '0', 10);
      if (r === 7) return 'NB+6 🔥';
      if (r > 0) return `NB+${r} 🔥`;
      return 'NB 🔥';
    }

    // Wide: WD, WD+1 .. WD+4
    if (/^(?:wd|wide|wides|0\s*wd|wd\s*\+?\s*0)$/i.test(s)) return 'WD';
    const wdM = s.match(/^(?:(\d+)\s*(?:wd|wide|wides)|(?:wd|wide|wides)\s*\+?\s*(\d+))$/i);
    if (wdM) {
      const r = parseInt(wdM[1] || wdM[2] || '0', 10);
      if (r === 5) return 'WD+4';
      if (r > 0) return `WD+${r}`;
      return 'WD';
    }

    // Leg Bye Wicket (LBW) -> LBW (Red)
    const lbwM = s.match(/^(?:lbw|leg\s*bye\s*wicket|এলবিডব্লিউ)(?:\s*\+\s*(\d+))?$/i);
    if (lbwM) {
      const r = parseInt(lbwM[1] || '0', 10);
      return r > 0 ? `LBW+${r}` : 'LBW';
    }

    // Leg Bye: 1lb, 2lb, 3lb, 4lb...
    if (/^(?:lb|leg\s*bye|leg\s*byes|1\s*lb|lb\s*\+?\s*1|leg\s*bye\s*1)$/i.test(s)) return '1lb';
    const lbM = s.match(/^(?:(\d+)\s*(?:lb|leg\s*bye|leg\s*byes)|(?:lb|leg\s*bye|leg\s*byes)\s*\+?\s*(\d+))$/i);
    if (lbM) {
      const r = parseInt(lbM[1] || lbM[2] || '1', 10);
      return `${Math.max(1, r)}lb`;
    }

    // Caught Wicket (check before bare B for c & b)
    const caughtM = s.match(/^(?:c\s*&\s*b|caught(?:\s*&\s*bowled)?|caught(?:\s+wicket)?|c|ক্যাচ|কট)(?:\s*(?:\+|,)\s*(\d+))?$/i);
    if (caughtM) {
      const r = parseInt(caughtM[1] || '0', 10);
      return r > 0 ? `C+${r}` : 'C';
    }

    // Bowled Wicket: 'B', 'Bowled', 'Bowled+runs', 'বোল্ড' -> B (never match 1b which starts with a digit)
    const bowledM = s.match(/^(?:B|bowled(?:\s+wicket)?|বোল্ড)(?:\s*(?:\+|,)\s*(\d+))?$/i);
    if (bowledM && !/^\d/.test(s)) {
      const r = parseInt(bowledM[1] || '0', 10);
      return r > 0 ? `B+${r}` : 'B';
    }

    // Bye: 1b, 2b, 3b, 4b...
    if (/^(?:by|bye|byes|1\s*b|1\s*by|by\s*\+?\s*1|b\s*\+?\s*1|bye\s*1)$/i.test(s)) return '1b';
    const byeM = s.match(/^(?:(\d+)\s*(?:b|by|bye|byes)|(?:by|bye|byes)\s*\+?\s*(\d+)|b\s*\+\s*(\d+)|b([1-9]\d*))$/i);
    if (byeM) {
      const r = parseInt(byeM[1] || byeM[2] || byeM[3] || byeM[4] || '1', 10);
      return `${Math.max(1, r)}b`;
    }

    // Run Out -> RO, RO+1, RO+2, RO+3... (Red)
    const roM = s.match(/^(?:ro|r|run\s*out|রান\s*আউট)(?:\s*\+\s*(\d+)|\s+(\d+))?$/i);
    if (roM) {
      const r = parseInt(roM[1] || roM[2] || '0', 10);
      return r > 0 ? `RO+${r}` : 'RO';
    }

    // Stumped -> ST, ST+1...
    const stM = s.match(/^(?:st|stumped(?:\s+out)?|স্টাম্পড)(?:\s*\+\s*(\d+))?$/i);
    if (stM) {
      const r = parseInt(stM[1] || '0', 10);
      return r > 0 ? `ST+${r}` : 'ST';
    }

    // Hit Wicket -> HW, HW+1...
    const hwM = s.match(/^(?:hw|hit\s*wicket|হিট\s*উইকেট)(?:\s*\+\s*(\d+))?$/i);
    if (hwM) {
      const r = parseInt(hwM[1] || '0', 10);
      return r > 0 ? `HW+${r}` : 'HW';
    }

    // Retired Out / Hurt -> RET
    if (/^(?:ret|retired(?:\s*(?:out|hurt))?|রিটায়ার্ড(?:\s*আউট)?)$/i.test(s)) {
      return 'RET';
    }

    // Full scorecard dismissal notation fallback (e.g. "c Harsh Thaker b Sukhjinder Singh", "b Singh", "lbw b Ali", "run out (Sub)")
    if (!/^\d/.test(s) && !/^(?:by|bye|byes)\b/i.test(s)) {
      const dismissalLbl = classifyCricketDismissalLabel(s);
      if (dismissalLbl) {
        const shortCode = mapWicketTypeToShortBallCode(dismissalLbl);
        const plusM = s.match(/(?:\+|,)\s*(\d+)\s*$/);
        const r = parseInt(plusM?.[1] || '0', 10);
        return r > 0 ? `${shortCode}+${r}` : shortCode;
      }
    }

    // Other / Generic Wickets
    const wPlusM = s.match(/^(?:w|wkt|wicket|wickets|out|উইকেট)(?:\s*\+\s*(\d+))?$/i);
    if (wPlusM) {
      const r = parseInt(wPlusM[1] || '0', 10);
      return r > 0 ? `W+${r}` : 'W';
    }
    if (/^(?:over|ov)$/i.test(s)) return 'Over';
    return s;
  };

  const getWicketMicroLabel = (codeStr: string): string | null => {
    const clean = codeStr.trim().toUpperCase();
    if (clean === 'C' || clean.startsWith('C+')) return lang === 'bn' ? 'ক্যাচ' : 'Caught';
    if (clean === 'B' || clean.startsWith('B+')) return lang === 'bn' ? 'বোল্ড' : 'Bowled';
    if (clean === 'LBW' || clean.startsWith('LBW+')) return lang === 'bn' ? 'এলবিডব্লিউ' : 'LBW';
    if (clean === 'RO' || clean.startsWith('RO+') || clean === 'R' || clean.startsWith('R+')) return lang === 'bn' ? 'রান আউট' : 'Run Out';
    if (clean === 'ST' || clean.startsWith('ST+')) return lang === 'bn' ? 'স্টাম্প' : 'Stump';
    if (clean === 'HW' || clean.startsWith('HW+')) return lang === 'bn' ? 'হিট উই.' : 'Hit Wkt';
    if (clean === 'RET') return lang === 'bn' ? 'রিটায়ার' : 'Retd';
    if (clean === 'WD+W') return lang === 'bn' ? 'ওয়াইড+উ.' : 'Wd+Wkt';
    if (clean === 'NB+W') return lang === 'bn' ? 'নোবল+উ.' : 'Nb+Wkt';
    if (clean === 'W' || clean.startsWith('W+')) return lang === 'bn' ? 'আউট' : 'Out';
    return null;
  };

  const lastRecentBallSym =
    match.liveRecentBalls && match.liveRecentBalls.length > 0
      ? match.liveRecentBalls[match.liveRecentBalls.length - 1]
      : undefined;

  const getOrdinalOver = (num: number): string => {
    const j = num % 10;
    const k = num % 100;
    if (j === 1 && k !== 11) return `${num}st`;
    if (j === 2 && k !== 12) return `${num}nd`;
    if (j === 3 && k !== 13) return `${num}rd`;
    return `${num}th`;
  };

  const renderRecentBallBadge = (b: any, key: string | number) => {
    const normalized = formatBallSymbolToCallout(b);
    const rawB = normalized || safeStr(b, '0').trim();
    const disp = rawB === '.' || rawB === '•' || rawB === '' ? '0' : rawB;

    const isSix = disp === '6';
    const isFour = disp === '4';
    const isWkt = /^(?:W|C|B|LBW|RO|R|ST|HW|RET|WD\+W|NB\+W)(?:\+\d+)?$/i.test(disp) ||
      /^(?:Wkt|Wickets|Caught|Bowled|Run Out|Stumped|Hit Wicket|Retired Out)(?:\+\d+)?$/i.test(disp);
    const isExtra = !isWkt && (/^WD(?:\+\d+)?$/i.test(disp) || /^NB(?:\+\d+)?/i.test(disp) || /^\d+(?:lb|b)$/i.test(disp) || disp.includes('🔥'));
    const wktMicro = isWkt ? getWicketMicroLabel(disp) : null;

    return (
      <div
        key={key}
        title={wktMicro ? `${disp} — ${wktMicro}` : disp}
        className={cn(
          "min-w-8 h-8 sm:min-w-9 sm:h-9 px-1.5 rounded-[10px] flex flex-col items-center justify-center font-bold font-sans shrink-0 select-none shadow-xs transition-transform",
          isSix
            ? "bg-[#FA5A2A] text-white font-black border-0 text-xs sm:text-sm"
            : isFour
            ? "bg-[#2563EB] text-white font-black border-0 text-xs sm:text-sm"
            : isWkt
            ? "bg-[#DC2626] text-white font-black border border-red-400/60 leading-none py-0.5"
            : isExtra
            ? "bg-amber-500/20 text-amber-300 border border-amber-500/60 font-black text-[10px] sm:text-[11px]"
            : "bg-white dark:bg-[#1a2234] text-black dark:text-white border-[1.5px] border-black/90 dark:border-slate-500 text-xs sm:text-sm"
        )}
      >
        {isWkt ? (
          <>
            <span className="text-[11px] sm:text-xs font-black tracking-tight">{disp}</span>
            {wktMicro && (
              <span className="text-[7px] sm:text-[8px] font-bold opacity-95 uppercase tracking-tighter mt-0.2 whitespace-nowrap">
                {wktMicro}
              </span>
            )}
          </>
        ) : (
          disp
        )}
      </div>
    );
  };

  // Render an individual ball badge according to color & styling specs
  const renderBallBadge = (b: any, key: string | number) => {
    const rawB = safeStr(b, '.');
    const formattedB = formatBallSymbolToCallout(rawB) || (rawB !== '[object Object]' ? rawB : '.');
    const isWktBadge = /^(?:C|B|LBW|RO|R|ST|HW|RET|WD\+W|NB\+W|W)(?:\+\d+)?$/i.test(formattedB) ||
      /^(?:Wickets|Caught|Bowled|Run Out|Stumped|Hit Wicket|Retired Out)(?:\+\d+)?$/i.test(formattedB);
    const isFireBadge = !isWktBadge && (formattedB.includes('🔥') || /^(?:NB(?:\+\d+)?|Free\s*Hit)/i.test(formattedB));
    const isBoundaryBadge = formattedB === '4' || formattedB === '6' || formattedB === 'WD+4' || formattedB === '4b' || formattedB === '4lb';
    const isWideBadge = !isWktBadge && /^WD(?:\+\d+)?$/i.test(formattedB);

    return (
      <span
        key={key}
        className={`min-w-[20px] h-5 px-1.5 rounded-md flex items-center justify-center font-mono font-bold text-[10px] whitespace-nowrap shadow-sm transition-transform hover:scale-105 shrink-0 ${
          isWktBadge
            ? 'bg-red-600 text-white border border-red-400 font-black shadow-red-500/30'
            : isFireBadge
              ? 'bg-gradient-to-r from-orange-500 to-red-600 text-white border border-orange-300 font-black shadow-orange-500/30'
              : isBoundaryBadge
                ? 'bg-amber-400 text-black font-black shadow-amber-400/30'
                : isWideBadge
                  ? 'bg-teal-600/90 text-white border border-teal-400/60 font-black'
                  : 'bg-white/10 text-emerald-100 border border-white/10'
        }`}
      >
        {formattedB}
      </span>
    );
  };

  // Calculate full two overs (including all extra balls) aligned with the ongoing innings
  const recentTwoOvers = useMemo(() => {
    type BallItem = { symbol: string; isExtra: boolean; isWicket: boolean; runs: number };
    type OverItem = { overNumber: number; balls: BallItem[]; runs: number; wickets: number };

    const bpo = ballsPerOver || 6;

    // Helper: determine whether a ball symbol is a re-bowled extra (wide, no ball)
    const isRebowledExtra = (s: string): boolean =>
      Boolean(s && /^(?:WD(?:\+\d+|\+W)?|NB(?:\+\d+|\+W)?(?:\s*🔥)?)$/i.test(s.trim()));

    // Helper: determine whether a ball symbol is a wicket
    const isWktSym = (s: string): boolean =>
      Boolean(s && (
        /^(?:C|B|LBW|RO|R|ST|HW|RET|WD\+W|NB\+W|W)(?:\+\d+)?$/i.test(s.trim()) ||
        /^(?:Wickets|Caught|Bowled|Run Out|Stumped|Hit Wicket|Retired Out)(?:\+\d+)?$/i.test(s.trim())
      ));

    // 1. Determine the completed overs, current balls in over, and current over number of the ONGOING INNINGS
    const { ongoingCompletedOvers, ongoingBallsInCurrentOver, ongoingCurrentOverNum } = (() => {
      // ONLY parse oversPart like "(15.4)" — never parse run totals like "172/2" as over 172!
      const rawOversCandidate = isT2Batting
        ? (t2ScoreParts.oversPart || '')
        : (t1ScoreParts.oversPart || '');

      const m = String(rawOversCandidate).match(/(\d+)(?:\.(\d+))?/);
      if (m && (match.balls || 0) === 0) {
        const comp = parseInt(m[1], 10);
        const inOv = parseInt(m[2] || '0', 10);
        const curOv = inOv > 0 ? comp + 1 : Math.max(1, comp);
        return {
          ongoingCompletedOvers: comp,
          ongoingBallsInCurrentOver: inOv,
          ongoingCurrentOverNum: curOv
        };
      }

      // Prefer match.balls for exact legal ball count
      const curBalls = match.balls || 0;
      if (curBalls > 0) {
        const comp = Math.floor(curBalls / bpo);
        const inOv = curBalls % bpo;
        const curOv = inOv > 0 ? comp + 1 : Math.max(1, comp);
        return {
          ongoingCompletedOvers: comp,
          ongoingBallsInCurrentOver: inOv,
          ongoingCurrentOverNum: curOv
        };
      }

      if (m) {
        const comp = parseInt(m[1], 10);
        const inOv = parseInt(m[2] || '0', 10);
        const curOv = inOv > 0 ? comp + 1 : Math.max(1, comp);
        return {
          ongoingCompletedOvers: comp,
          ongoingBallsInCurrentOver: inOv,
          ongoingCurrentOverNum: curOv
        };
      }

      return {
        ongoingCompletedOvers: 0,
        ongoingBallsInCurrentOver: 0,
        ongoingCurrentOverNum: 1
      };
    })();

    // 2. If structured live recent overs exist (e.g. from Crex sv3.lastovers), reconcile 1-ball lag against total legal balls
    if (match.liveRecentOvers && match.liveRecentOvers.length > 0) {
      const enrichedInputOvers = enrichRecentOversWithDismissals({
        recentOvers: match.liveRecentOvers,
        battingStats: activeBattingPlayers,
        history: match.history,
        activeBowlerName: cleanBowlerName,
        lastWicketMethod: match.liveBallEvent,
        useShortCodes: true,
      }).recentOvers || match.liveRecentOvers;
      const normalizedLiveOvers = enrichedInputOvers.map((ov) => ({
        overNumber: ov.overNumber,
        balls: (ov.balls || []).map((s) => formatBallSymbolToCallout(s) || s).filter(Boolean),
      }));
      const totalLegalFromState = ongoingCompletedOvers * bpo + ongoingBallsInCurrentOver;
      const liveEvCallout = formatBallSymbolToCallout(match.liveBallEvent);
      const reconciledLiveOvers = reconcileRecentOversWithBallCount({
        recentOvers: normalizedLiveOvers,
        totalLegalBalls: totalLegalFromState,
        ballsPerOver: bpo,
        liveBallEventCallout: liveEvCallout,
      });
      const baseLiveOvers = reconciledLiveOvers.overs || normalizedLiveOvers;
      const liveOvers = enrichRecentOversWithDismissals({
        recentOvers: baseLiveOvers,
        battingStats: activeBattingPlayers,
        history: match.history,
        activeBowlerName: cleanBowlerName,
        lastWicketMethod: match.liveBallEvent,
        useShortCodes: true,
      }).recentOvers || baseLiveOvers;
      const res: OverItem[] = [];
      const len = liveOvers.length;
      if (len >= 2) {
        const prevOvData = liveOvers[len - 2];
        const curOvData = liveOvers[len - 1];
        const curNormalizedBalls = curOvData.balls.map(s => formatBallSymbolToCallout(s) || s);
        const curHasExtraOnly = curNormalizedBalls.length > 0 && curNormalizedBalls.every(sym => isRebowledExtra(sym));
        const fallbackCurOver = (ongoingBallsInCurrentOver === 0 && curHasExtraOnly && ongoingCompletedOvers > 0)
          ? ongoingCompletedOvers + 1
          : ongoingCurrentOverNum;
        const resolvedCurOver = (typeof curOvData.overNumber === 'number' && curOvData.overNumber > 0)
          ? curOvData.overNumber
          : fallbackCurOver;
        const resolvedPrevOver = (typeof prevOvData.overNumber === 'number' && prevOvData.overNumber > 0)
          ? prevOvData.overNumber
          : Math.max(1, resolvedCurOver - 1);

        // Ongoing/Current over first on the left, with latest ball on the left
        res.push({
          overNumber: resolvedCurOver,
          balls: [...curNormalizedBalls].reverse().map(sym => ({
            symbol: sym,
            isExtra: isRebowledExtra(sym),
            isWicket: isWktSym(sym),
            runs: 0
          })),
          runs: 0,
          wickets: 0
        });
        // Previous completed over second on the right, with latest ball on the left
        res.push({
          overNumber: resolvedPrevOver,
          balls: [...prevOvData.balls].reverse().map(s => {
            const sym = formatBallSymbolToCallout(s) || s;
            return { symbol: sym, isExtra: isRebowledExtra(sym), isWicket: isWktSym(sym), runs: 0 };
          }),
          runs: 0,
          wickets: 0
        });
        return res;
      } else if (len === 1) {
        const curOvData = liveOvers[0];
        const curNormalizedBalls = curOvData.balls.map(s => formatBallSymbolToCallout(s) || s);
        const curHasExtraOnly = curNormalizedBalls.length > 0 && curNormalizedBalls.every(sym => isRebowledExtra(sym));
        const fallbackCurOver = (ongoingBallsInCurrentOver === 0 && curHasExtraOnly && ongoingCompletedOvers > 0)
          ? ongoingCompletedOvers + 1
          : ongoingCurrentOverNum;
        const resolvedCurOver = (typeof curOvData.overNumber === 'number' && curOvData.overNumber > 0)
          ? curOvData.overNumber
          : fallbackCurOver;
        res.push({
          overNumber: resolvedCurOver,
          balls: [...curNormalizedBalls].reverse().map(sym => ({
            symbol: sym,
            isExtra: isRebowledExtra(sym),
            isWicket: isWktSym(sym),
            runs: 0
          })),
          runs: 0,
          wickets: 0
        });
        return res;
      }
    }

    // 3. Fallback: Extract raw ball sequence from liveRecentBalls or match.history
    const rawFromLive: string[] = (match.liveRecentBalls && match.liveRecentBalls.length > 0)
      ? match.liveRecentBalls.map(s => formatBallSymbolToCallout(s) || s).filter(Boolean)
      : [];

    const rawFromHistory: string[] = [];
    if (match.history && match.history.length > 0) {
      for (const e of [...match.history].reverse()) {
        if (e.type === 'bulk_over') {
          const bulkCount = Math.max(0, Number(e.bulkBalls) || 0);
          for (let bi = 0; bi < bulkCount; bi++) {
            rawFromHistory.push(bi === 0 && e.runs > 0 ? String(e.runs) : '.');
          }
          continue;
        }
        if (e.isWicket) {
          const code = mapWicketTypeToShortBallCode(e.wicketType);
          const runsAdded = (e.runsOnly !== undefined ? e.runsOnly : (e.runs || 0));
          rawFromHistory.push(runsAdded > 0 ? `${code}+${runsAdded}` : code);
          continue;
        }
        if (e.isNoBall) {
          const r = (e.runsOnly !== undefined ? e.runsOnly : Math.max(0, (e.runs || 1) - 1));
          rawFromHistory.push(r > 0 ? `NB+${r} 🔥` : 'NB 🔥');
          continue;
        }
        if (e.isWide) {
          const r = (e.runsOnly !== undefined ? e.runsOnly : Math.max(0, (e.runs || 1) - 1));
          rawFromHistory.push(r > 0 ? `WD+${r}` : 'WD');
          continue;
        }
        if (e.isLegBye) { rawFromHistory.push(`${e.runs || 1}lb`); continue; }
        if (e.isBye) { rawFromHistory.push(`${e.runs || 1}b`); continue; }
        if (e.wasFreeHit) { rawFromHistory.push((e.runs || 0) === 0 ? 'Free Hit 🔥' : `${e.runs} 🔥`); continue; }
        const r = e.runs ?? 0;
        rawFromHistory.push(r === 0 ? '.' : String(r));
      }
    }

    const ballSequence = rawFromHistory.length >= rawFromLive.length && rawFromHistory.length > 0
      ? rawFromHistory
      : (rawFromLive.length > 0 ? rawFromLive : rawFromHistory);

    if (ballSequence.length === 0) return [];

    // Chunk ballSequence from oldest to newest by legal ball boundaries
    const chunks: string[][] = [];
    let currentChunk: string[] = [];
    let chunkLegal = 0;

    for (let i = 0; i < ballSequence.length; i++) {
      const sym = ballSequence[i];
      currentChunk.push(sym);
      if (!isRebowledExtra(sym)) {
        chunkLegal++;
      }
      if (chunkLegal >= bpo) {
        chunks.push(currentChunk);
        currentChunk = [];
        chunkLegal = 0;
      }
    }
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }

    if (chunks.length === 0) return [];

    const latestChunk = chunks[chunks.length - 1];
    const latestChunkExtraOnly = latestChunk.length > 0 && latestChunk.every(sym => isRebowledExtra(sym));
    const displayCurrentOverNum = (ongoingBallsInCurrentOver === 0 && latestChunkExtraOnly && ongoingCompletedOvers > 0)
      ? ongoingCompletedOvers + 1
      : ongoingCurrentOverNum;

    const maxAllowedOvers = Math.max(displayCurrentOverNum, ongoingCompletedOvers + (ongoingBallsInCurrentOver > 0 ? 1 : 0));
    const resultOvers: OverItem[] = [];

    if (maxAllowedOvers <= 1 || chunks.length === 1) {
      resultOvers.push({
        overNumber: displayCurrentOverNum,
        balls: [...latestChunk].reverse().map(s => ({
          symbol: s,
          isExtra: isRebowledExtra(s),
          isWicket: isWktSym(s),
          runs: 0
        })),
        runs: 0,
        wickets: 0
      });
    } else {
      const prevChunk = chunks[chunks.length - 2];
      const curChunk = chunks[chunks.length - 1];

      resultOvers.push({
        overNumber: displayCurrentOverNum,
        balls: [...curChunk].reverse().map(s => ({
          symbol: s,
          isExtra: isRebowledExtra(s),
          isWicket: isWktSym(s),
          runs: 0
        })),
        runs: 0,
        wickets: 0
      });

      resultOvers.push({
        overNumber: Math.max(1, displayCurrentOverNum - 1),
        balls: [...prevChunk].reverse().map(s => ({
          symbol: s,
          isExtra: isRebowledExtra(s),
          isWicket: isWktSym(s),
          runs: 0
        })),
        runs: 0,
        wickets: 0
      });
    }

    return resultOvers;
  }, [match.history, match.liveRecentBalls, match.liveRecentOvers, match.liveBallEvent, match.balls, ballsPerOver, isT2Batting, t1ScoreParts, t2ScoreParts, activeBattingPlayers, cleanBowlerName]);

  const sanitizeStatusStr = (raw?: string): string => {
    if (!raw) return '';
    return raw
      .replace(/<[^>]*>?/g, '')
      .replace(/^\d+\s+(?=[A-Za-z])/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const rawSanitizedStatus = sanitizeStatusStr(match.liveStatusText);
  // Suppress any stale/invalid "need X runs" status when batting in the 1st innings
  const cleanLiveStatusText = (!isSecondInnings && /\bneed[s]?\s+-?\d+\s+runs?\b/i.test(rawSanitizedStatus))
    ? ''
    : rawSanitizedStatus;
  const cleanLiveBallEvent = sanitizeStatusStr(match.liveBallEvent);

  const isInningsBreak =
    !isUpcomingMatch &&
    !isFinished &&
    (/innings\s*break/i.test(cleanLiveStatusText) ||
      /innings\s*break/i.test(cleanLiveBallEvent) ||
      (!isSecondInnings &&
        match.balls > 0 &&
        ((maxOversVal > 0 && match.balls >= maxOversVal * ballsPerOver) ||
          match.wickets >= (match.maxWickets ?? 10))));

  // Resolve dismissal type subtitle (e.g. "Caught Out" / "ক্যাচ আউট", "Bowled Out" / "বোল্ড আউট", "Run Out", "LBW Out", "Stumped Out") when a wicket occurs
  const toLocalizedDismissal = (label: CricketDismissalLabel): string => {
    if (label === 'Caught') return lang === 'bn' ? 'ক্যাচ আউট' : 'Caught Out';
    if (label === 'Bowled') return lang === 'bn' ? 'বোল্ড আউট' : 'Bowled Out';
    if (label === 'LBW') return lang === 'bn' ? 'এলবিডব্লিউ আউট' : 'LBW Out';
    if (label === 'Run Out') return lang === 'bn' ? 'রান আউট' : 'Run Out';
    if (label === 'Stumped') return lang === 'bn' ? 'স্টাম্পড আউট' : 'Stumped Out';
    if (label === 'Hit Wicket') return lang === 'bn' ? 'হিট উইকেট' : 'Hit Wicket';
    return lang === 'bn' ? 'রিটায়ার্ড আউট' : 'Retired Out';
  };

  const wicketDismissalSubText = (() => {
    const checkSource = (raw?: string): string | null => {
      if (!raw) return null;
      const s = raw.trim();
      if (/^(?:wd\+w)$/i.test(s)) return lang === 'bn' ? 'ওয়াইড + উইকেট' : 'Stumped / Run Out (Wide)';
      if (/^(?:nb\+w)$/i.test(s)) return lang === 'bn' ? 'নো বল + রান আউট' : 'Run Out (No Ball)';
      if (!/^\d/.test(s) && !/^(?:by|bye|byes)\b/i.test(s)) {
        const directLbl = classifyCricketDismissalLabel(s);
        if (directLbl) return toLocalizedDismissal(directLbl);
      }
      if (/^(?:w|wkt|wicket|wickets|out|উইকেট)(?:\+\d+)?$/i.test(s)) {
        const lastHistWt = match.history?.[0]?.isWicket ? match.history[0].wicketType : undefined;
        const histLbl = lastHistWt ? classifyCricketDismissalLabel(lastHistWt) : null;
        if (histLbl) return toLocalizedDismissal(histLbl);

        const candidateStats = activeBattingPlayers.length > 0 ? activeBattingPlayers : (match.battingStats || []);
        const outBatters = candidateStats.filter(p => p.isOut && p.wicketType);
        for (let i = outBatters.length - 1; i >= 0; i--) {
          const bLbl = classifyCricketDismissalLabel(outBatters[i].wicketType);
          if (bLbl) return toLocalizedDismissal(bLbl);
        }

        if (cleanLiveStatusText && !/wicket\s+maiden/i.test(cleanLiveStatusText)) {
          const stLbl = classifyCricketDismissalLabel(cleanLiveStatusText);
          if (stLbl) return toLocalizedDismissal(stLbl);
        }
        return lang === 'bn' ? 'উইকেট' : 'Wicket';
      }
      return null;
    };

    const fromEvent = checkSource(cleanLiveBallEvent);
    if (fromEvent) return fromEvent;
    const fromRecent = checkSource(lastRecentBallSym);
    if (fromRecent && (!cleanLiveBallEvent || checkSource(cleanLiveBallEvent) !== null || cleanLiveBallEvent === lastRecentBallSym)) {
      return fromRecent;
    }
    return null;
  })();

  const wicketsRemaining = Math.max(0, (match.maxWickets ?? 10) - (match.wickets ?? 0));

  const needRunsFormattedText = (() => {
    if (isFinished || isInningsBreak || isUpcomingMatch) return '';
    let remRuns = 0;
    let ballsLeft = 0;
    let reqRunsPerOver = '0';

    if (rotatedMilestoneData && rotatedMilestoneData.remaining > 0) {
      remRuns = Math.max(0, rotatedMilestoneData.remaining);
      ballsLeft = rotatedMilestoneData.ballsLeft;
      const num = parseFloat(String(rotatedMilestoneData.requiredRR));
      reqRunsPerOver = isNaN(num) ? '0' : (Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.00$/, ''));
    } else if (isSecondInnings && currentTargetVal > 0 && (currentTargetVal - match.score) > 0) {
      remRuns = Math.max(0, currentTargetVal - match.score);
      const totalMaxBalls = maxOversVal * ballsPerOver;
      ballsLeft = Math.max(0, totalMaxBalls - match.balls);
      const rateMult = match.format === '100' ? 1 : ballsPerOver;
      const num = ballsLeft > 0 ? (remRuns / ballsLeft) * rateMult : 0;
      reqRunsPerOver = Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.00$/, '');
    } else {
      const statusChaseM = cleanLiveStatusText.match(/need[s]?\s+(\d+)\s+runs?\s+in\s+(\d+)\s+balls?/i);
      if (statusChaseM) {
        remRuns = parseInt(statusChaseM[1], 10) || 0;
        ballsLeft = parseInt(statusChaseM[2], 10) || 0;
        const rateMult = match.format === '100' ? 1 : ballsPerOver;
        const num = ballsLeft > 0 ? (remRuns / ballsLeft) * rateMult : 0;
        reqRunsPerOver = Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.00$/, '');
      }
    }

    if (remRuns > 0) {
      return lang === 'bn'
        ? `${battingTeamName} এর ${ballsLeft} বলে ${remRuns} রান প্রয়োজন (ওভার প্রতি ${reqRunsPerOver}, ${wicketsRemaining} উইকেট)`
        : `${battingTeamName} need ${remRuns} runs in ${ballsLeft} balls (${reqRunsPerOver} per over, ${wicketsRemaining} ${wicketsRemaining === 1 ? 'wicket' : 'wickets'})`;
    }
    return '';
  })();

  const isWicketCallout = (() => {
    if (isUpcomingMatch || isFinished || isInningsBreak) return false;
    if (wicketDismissalSubText) return true;
    const isWktVal = (s?: string) =>
      Boolean(s && (
        /^(?:c|b|lbw|ro|r|st|hw|ret|wd\+w|nb\+w|w|wkt|wicket|wickets|out|caught|bowled|run\s*out|stumped|hit\s*wicket|retired\s*out|ক্যাচ|বোল্ড|এলবিডব্লিউ|উইকেট)(?:\+\d+)?$/i.test(s.trim()) ||
        (!/^\d/.test(s.trim()) && !/^(?:by|bye|byes)\b/i.test(s.trim()) && Boolean(classifyCricketDismissalLabel(s)))
      ));
    if (isWktVal(cleanLiveBallEvent)) return true;
    if (isWktVal(lastRecentBallSym)) return true;
    if (cleanLiveBallEvent && cleanLiveBallEvent.includes('WICKET')) return true;
    if (
      cleanLiveStatusText &&
      !/wicket\s+maiden/i.test(cleanLiveStatusText) &&
      /\b(?:wicket|bowled|caught|lbw|run\s*out|stumped|hit\s*wicket)\b/i.test(cleanLiveStatusText)
    ) return true;
    return false;
  })();

  const rawCenterCallout = isUpcomingMatch
    ? (lang === 'bn' ? 'আপকামিং ম্যাচ' : 'UPCOMING')
    : isFinished
      ? (cleanLiveStatusText || (lang === 'bn' ? 'ম্যাচ সম্পন্ন' : 'Match Completed'))
      : isInningsBreak
        ? 'Innings Break'
        : isWicketCallout
          ? '!!!!!! WICKET !!!!!!'
          : (formatBallSymbolToCallout(cleanLiveBallEvent) ||
             formatBallSymbolToCallout(lastRecentBallSym) ||
             (cleanLiveStatusText && !/\bneed[s]?\s+\d+\s+runs?\b/i.test(cleanLiveStatusText) ? cleanLiveStatusText : 'Ball'));

  const centerCalloutText = (() => {
    const s = safeStr(rawCenterCallout);
    if (!s || s === '[object Object]') {
      return isUpcomingMatch ? (lang === 'bn' ? 'আপকামিং ম্যাচ' : 'UPCOMING') : 'Ball';
    }
    return s;
  })();

  const isFireCallout = !isWicketCallout && (centerCalloutText.includes('🔥') || /^(?:NB(?:\+\d+)?|Free\s*Hit)/i.test(centerCalloutText));

  const statusSubText = isUpcomingMatch
    ? ''
    : isInningsBreak
      ? (currentTargetVal > 0 ? (lang === 'bn' ? `টার্গেট: ${currentTargetVal}` : `Target: ${currentTargetVal}`) : '')
      : isWicketCallout
        ? (wicketDismissalSubText || (lang === 'bn' ? 'উইকেট' : 'Wicket'))
        : needRunsFormattedText
          ? needRunsFormattedText
          : (cleanLiveStatusText && cleanLiveStatusText !== centerCalloutText ? cleanLiveStatusText : '');

  return (
    <div className="w-full flex flex-col gap-2">
      {/* Main Broadcast Scoreboard Card (Preserving Existing Dark Emerald/Cyan/Slate Colors) */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#06131E] via-[#0A192F] to-[#071C18] border border-emerald-500/35 shadow-2xl p-3.5 sm:p-5 text-white">
        {/* Ambient Stadium Glows */}
        <div className="pointer-events-none absolute -top-24 -left-24 w-64 h-64 rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 w-64 h-64 rounded-full bg-cyan-500/10 blur-3xl" />

        {/* Top Bar: Cricket Match Badge, Date/Time, Section Toggle & Quick Actions */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-1.5 pb-2.5 border-b border-white/10">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 shrink-0">
              <span>🏏</span>
              <span>{formatLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
              <Calendar size={11} className="text-amber-400 shrink-0" />
              <span>{dateTimeInfo.fullDateTimeStr}</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {onToggleSection && (
              <button
                type="button"
                onClick={onToggleSection}
                className={`px-2 py-0.5 rounded-xl text-[10px] font-black flex items-center gap-1 border cursor-pointer transition-all ${
                  isInUpcomingSection
                    ? 'bg-rose-500/25 hover:bg-rose-500/40 text-rose-200 border-rose-400/50'
                    : 'bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 border-amber-400/40'
                }`}
                title={
                  isInUpcomingSection
                    ? (lang === 'bn' ? 'আপকামিং থেকে লাইভ সেকশনে আনুন' : 'Move from Upcoming to Live section')
                    : (lang === 'bn' ? 'লাইভ সেকশন থেকে আপকামিং সেকশনে পাঠান' : 'Move from Live to Upcoming section')
                }
              >
                <Clock size={10} />
                <span>
                  {isInUpcomingSection
                    ? (lang === 'bn' ? '🔴 লাইভে নিন' : '🔴 Move to Live')
                    : (lang === 'bn' ? '⏰ আপকামিং-এ নিন' : '⏰ To Upcoming')}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (match.liveMatchUrl && onFetchLive) {
                  onFetchLive(match.liveMatchUrl, true);
                } else {
                  onOpenLiveModal();
                }
              }}
              className="px-2 py-0.5 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-bold text-cyan-300 flex items-center gap-1 border border-white/10 cursor-pointer transition-all"
              title={lang === 'bn' ? 'লাইভ লিংক সিঙ্ক' : 'Live Link Sync'}
            >
              <Globe size={11} />
              <span>{lang === 'bn' ? 'সিঙ্ক' : 'Sync'}</span>
            </button>
            <button
              type="button"
              onClick={() => onShareResult(match)}
              className="px-2 py-0.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-[11px] font-bold text-emerald-300 flex items-center gap-1 border border-emerald-500/30 cursor-pointer transition-all"
              title={lang === 'bn' ? 'ফলাফল শেয়ার' : 'Share Result'}
            >
              <Share2 size={11} />
              <span>{lang === 'bn' ? 'শেয়ার' : 'Share'}</span>
            </button>
            {onDeleteMatch && (
              <button
                type="button"
                onClick={onDeleteMatch}
                className="w-6 h-6 sm:w-7 sm:h-7 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 active:scale-90 text-rose-400 hover:text-rose-200 flex items-center justify-center transition-all cursor-pointer border border-rose-500/40 shrink-0"
                title={lang === 'bn' ? 'এই ম্যাচটি ডিলিট করুন' : 'Delete this match'}
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>

        {/* ====================================================================
            ROW 1: HORIZONTAL BROADCAST TEAMS & SCORES STRIP (Team 1 | VS | Team 2)
            ==================================================================== */}
        <div className="relative z-10 flex items-center justify-between gap-2 pt-3.5 pb-3">
          {/* Team 1 (Left Side: Circular Crest on Far Left + Name & Score/Overs Inline) */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div
              onClick={onOpenEditTeams}
              className={`w-11 h-11 sm:w-14 sm:h-14 rounded-full flex flex-col items-center justify-center shadow-lg transition-all cursor-pointer shrink-0 relative ${
                !isT2Batting && !isUpcomingMatch
                  ? 'bg-gradient-to-br from-emerald-500/35 to-teal-700/30 border-2 border-emerald-400/80 shadow-emerald-500/20'
                  : 'bg-gradient-to-br from-blue-500/25 to-indigo-700/25 border-2 border-blue-400/45'
              }`}
              title={lang === 'bn' ? 'দলের নাম পরিবর্তন করতে ক্লিক করুন' : 'Click to edit team name'}
            >
              <span className="text-sm sm:text-base leading-none select-none">{!isT2Batting && !isUpcomingMatch ? '🏏' : '🛡️'}</span>
              <span className="text-[9px] sm:text-[10px] font-mono font-black tracking-tighter text-white/95 mt-0.5">
                {getShortTeamName(cleanT1, 'T1')}
              </span>
            </div>

            <div className="flex flex-col items-start min-w-0 flex-1">
              <div className="flex items-center gap-1.5 max-w-full">
                <span
                  onClick={onOpenEditTeams}
                  className="font-bold text-xs sm:text-base text-slate-100 truncate cursor-pointer hover:text-emerald-300 transition-colors"
                  title={lang === 'bn' ? 'দলের নাম পরিবর্তন' : 'Edit team name'}
                >
                  {cleanT1}
                </span>
                <button
                  type="button"
                  onClick={() => handleSwitchBattingTeam(1)}
                  className={`px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider border cursor-pointer transition-all shrink-0 ${
                    !isT2Batting && !isUpcomingMatch
                      ? 'bg-emerald-500/25 text-emerald-300 border-emerald-400/50'
                      : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
                  }`}
                  title={lang === 'bn' ? `${cleanT1} ব্যাটিংয়ে আনতে ক্লিক করুন` : `Click to set ${cleanT1} as batting`}
                >
                  {!isT2Batting && !isUpcomingMatch ? '🏏 BAT' : 'BOWL'}
                </button>
              </div>

              {/* Team 1 Score & Overs Inline */}
              {editingTeamScoreSide === 'team1' ? (
                <input
                  type="text"
                  value={teamScoreInput}
                  onChange={(e) => setTeamScoreInput(e.target.value)}
                  onBlur={() => {
                    onSaveTeamScoreGeneric(1, teamScoreInput);
                    setEditingTeamScoreSide(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onSaveTeamScoreGeneric(1, teamScoreInput);
                      setEditingTeamScoreSide(null);
                    }
                    if (e.key === 'Escape') setEditingTeamScoreSide(null);
                  }}
                  autoFocus
                  placeholder="172/2 (15.4)"
                  className="w-28 mt-0.5 bg-slate-950 text-emerald-300 font-mono font-black text-xs px-2 py-0.5 rounded-lg border border-emerald-400 outline-none"
                />
              ) : (
                <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap">
                  <div
                    onClick={() => {
                      if (!isT2Batting && !isUpcomingMatch) {
                        onEditTeamScore();
                      } else {
                        setTeamScoreInput(isTeam1YetToBat ? '' : team1DisplayScore);
                        setEditingTeamScoreSide('team1');
                      }
                    }}
                    className={`font-mono font-black tracking-tight cursor-pointer transition-colors inline-flex items-baseline tabular-nums ${
                      isTeam1YetToBat
                        ? 'text-xs sm:text-sm text-slate-400 hover:text-emerald-300'
                        : 'text-base sm:text-2xl text-white hover:text-emerald-300'
                    }`}
                    title={lang === 'bn' ? `${cleanT1} এর স্কোর এডিট করতে ক্লিক করুন` : `Click to edit ${cleanT1} score`}
                  >
                    {isTeam1YetToBat ? (
                      <span>{lang === 'bn' ? 'Yet to bat' : 'Yet to bat'}</span>
                    ) : (
                      <>
                        <motion.span
                          key={`t1-runs-${t1ScoreParts.runsPart}`}
                          initial={{ scale: 1.2, opacity: 0.65, filter: 'brightness(1.45)' }}
                          animate={{
                            scale: [1.2, 0.97, 1],
                            opacity: [0.65, 1, 0.82, 1],
                            filter: ['brightness(1.45)', 'brightness(1)']
                          }}
                          transition={{ duration: 0.42, ease: 'easeOut' }}
                          className="inline-block origin-bottom"
                        >
                          {t1ScoreParts.runsPart}
                        </motion.span>
                        {t1ScoreParts.wicketsPart !== null && (
                          <>
                            <span className="text-slate-400 mx-[1px]">/</span>
                            <motion.span
                              key={`t1-wkts-${t1ScoreParts.wicketsPart}`}
                              initial={{ scale: 1.28, opacity: 0.6, color: '#fb7185', filter: 'brightness(1.45)' }}
                              animate={{
                                scale: [1.28, 0.95, 1],
                                opacity: [0.6, 1, 0.8, 1],
                                color: ['#fb7185', '#ffffff'],
                                filter: ['brightness(1.45)', 'brightness(1)']
                              }}
                              transition={{ duration: 0.45, ease: 'easeOut' }}
                              className="inline-block origin-bottom"
                            >
                              {t1ScoreParts.wicketsPart}
                            </motion.span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                  {!isTeam1YetToBat && t1ScoreParts.oversPart && (
                    <span
                      onClick={() => {
                        if (!isT2Batting && !isUpcomingMatch) {
                          setOverInput(curOversNum.toString());
                          setBallInput(curBallsInOver.toString());
                          setIsEditingOversInline(true);
                        } else {
                          setTeamScoreInput(team1DisplayScore);
                          setEditingTeamScoreSide('team1');
                        }
                      }}
                      className="font-mono text-xs sm:text-sm font-bold text-emerald-300/90 hover:text-emerald-200 cursor-pointer"
                      title={lang === 'bn' ? 'ওভার পরিবর্তন করতে ক্লিক করুন' : 'Click to edit overs'}
                    >
                      {t1ScoreParts.oversPart}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Center VS Badge (With Inline Overs Editor Popover When Active) */}
          <div className="flex flex-col items-center justify-center shrink-0 px-1">
            {isEditingOversInline ? (
              <div className="flex items-center gap-1 bg-slate-950 border border-emerald-500/80 px-2 py-1 rounded-xl shadow-lg">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={overInput}
                  onChange={(e) => setOverInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onApplyOvers(parseInt(overInput) || 0, parseInt(ballInput) || 0);
                      setIsEditingOversInline(false);
                    }
                    if (e.key === 'Escape') setIsEditingOversInline(false);
                  }}
                  autoFocus
                  className="w-8 bg-slate-900 text-emerald-300 font-mono font-black text-xs text-center border border-emerald-500/50 rounded px-1 outline-none"
                />
                <span className="text-emerald-400 font-bold">.</span>
                <input
                  type="number"
                  min="0"
                  max={ballsPerOver - 1}
                  value={ballInput}
                  onChange={(e) => setBallInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onApplyOvers(parseInt(overInput) || 0, parseInt(ballInput) || 0);
                      setIsEditingOversInline(false);
                    }
                    if (e.key === 'Escape') setIsEditingOversInline(false);
                  }}
                  className="w-7 bg-slate-900 text-emerald-300 font-mono font-black text-xs text-center border border-emerald-500/50 rounded px-1 outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    onApplyOvers(parseInt(overInput) || 0, parseInt(ballInput) || 0);
                    setIsEditingOversInline(false);
                  }}
                  className="p-1 rounded bg-emerald-600 text-white cursor-pointer"
                >
                  <Check size={10} />
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingOversInline(false)}
                  className="p-1 rounded bg-slate-800 text-slate-300 cursor-pointer"
                >
                  <X size={10} />
                </button>
              </div>
            ) : (
              <div
                onClick={() => {
                  setOverInput(curOversNum.toString());
                  setBallInput(curBallsInOver.toString());
                  setIsEditingOversInline(true);
                }}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-slate-900/95 border border-emerald-500/35 hover:border-emerald-400/70 flex items-center justify-center shadow-inner cursor-pointer transition-all"
                title={lang === 'bn' ? 'ওভার পরিবর্তন করতে ক্লিক করুন' : 'Click to edit overs'}
              >
                <span className="text-[10px] sm:text-xs font-black tracking-wider text-slate-300">VS</span>
              </div>
            )}
          </div>

          {/* Team 2 (Right Side: Name & Score/Overs Inline + Circular Crest on Far Right) */}
          <div className="flex items-center justify-end gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="flex flex-col items-end min-w-0 flex-1 text-right">
              <div className="flex items-center justify-end gap-1.5 max-w-full">
                <button
                  type="button"
                  onClick={() => handleSwitchBattingTeam(2)}
                  className={`px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider border cursor-pointer transition-all shrink-0 ${
                    isT2Batting && !isUpcomingMatch
                      ? 'bg-emerald-500/25 text-emerald-300 border-emerald-400/50'
                      : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
                  }`}
                  title={lang === 'bn' ? `${cleanT2} ব্যাটিংয়ে আনতে ক্লিক করুন` : `Click to set ${cleanT2} as batting`}
                >
                  {isT2Batting && !isUpcomingMatch ? '🏏 BAT' : 'BOWL'}
                </button>
                <span
                  onClick={onOpenEditTeams}
                  className="font-bold text-xs sm:text-base text-slate-100 truncate cursor-pointer hover:text-cyan-300 transition-colors"
                  title={lang === 'bn' ? 'দলের নাম পরিবর্তন' : 'Edit team name'}
                >
                  {cleanT2}
                </span>
              </div>

              {/* Team 2 Score & Overs Inline */}
              {editingTeamScoreSide === 'team2' ? (
                <input
                  type="text"
                  value={teamScoreInput}
                  onChange={(e) => setTeamScoreInput(e.target.value)}
                  onBlur={() => {
                    onSaveTeamScoreGeneric(2, teamScoreInput);
                    setEditingTeamScoreSide(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onSaveTeamScoreGeneric(2, teamScoreInput);
                      setEditingTeamScoreSide(null);
                    }
                    if (e.key === 'Escape') setEditingTeamScoreSide(null);
                  }}
                  autoFocus
                  placeholder="162/3 (18.2)"
                  className="w-28 mt-0.5 bg-slate-950 text-cyan-300 font-mono font-black text-xs px-2 py-0.5 rounded-lg border border-cyan-400 outline-none text-right"
                />
              ) : (
                <div className="flex items-baseline justify-end gap-1.5 mt-0.5 flex-wrap">
                  <div
                    onClick={() => {
                      if (isT2Batting && !isUpcomingMatch) {
                        onEditTeamScore();
                      } else {
                        setTeamScoreInput(isTeam2YetToBat ? '' : team2DisplayScore);
                        setEditingTeamScoreSide('team2');
                      }
                    }}
                    className={`font-mono font-black tracking-tight cursor-pointer transition-colors inline-flex items-baseline tabular-nums ${
                      isTeam2YetToBat
                        ? 'text-xs sm:text-sm text-slate-400 hover:text-cyan-300'
                        : 'text-base sm:text-2xl text-white hover:text-cyan-300'
                    }`}
                    title={lang === 'bn' ? `${cleanT2} এর স্কোর এডিট করতে ক্লিক করুন` : `Click to edit ${cleanT2} score`}
                  >
                    {isTeam2YetToBat ? (
                      <span>{lang === 'bn' ? 'Yet to bat' : 'Yet to bat'}</span>
                    ) : (
                      <>
                        <motion.span
                          key={`t2-runs-${t2ScoreParts.runsPart}`}
                          initial={{ scale: 1.2, opacity: 0.65, filter: 'brightness(1.45)' }}
                          animate={{
                            scale: [1.2, 0.97, 1],
                            opacity: [0.65, 1, 0.82, 1],
                            filter: ['brightness(1.45)', 'brightness(1)']
                          }}
                          transition={{ duration: 0.42, ease: 'easeOut' }}
                          className="inline-block origin-bottom"
                        >
                          {t2ScoreParts.runsPart}
                        </motion.span>
                        {t2ScoreParts.wicketsPart !== null && (
                          <>
                            <span className="text-slate-400 mx-[1px]">/</span>
                            <motion.span
                              key={`t2-wkts-${t2ScoreParts.wicketsPart}`}
                              initial={{ scale: 1.28, opacity: 0.6, color: '#fb7185', filter: 'brightness(1.45)' }}
                              animate={{
                                scale: [1.28, 0.95, 1],
                                opacity: [0.6, 1, 0.8, 1],
                                color: ['#fb7185', '#ffffff'],
                                filter: ['brightness(1.45)', 'brightness(1)']
                              }}
                              transition={{ duration: 0.45, ease: 'easeOut' }}
                              className="inline-block origin-bottom"
                            >
                              {t2ScoreParts.wicketsPart}
                            </motion.span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                  {!isTeam2YetToBat && t2ScoreParts.oversPart && (
                    <span
                      onClick={() => {
                        if (isT2Batting && !isUpcomingMatch) {
                          setOverInput(curOversNum.toString());
                          setBallInput(curBallsInOver.toString());
                          setIsEditingOversInline(true);
                        } else {
                          setTeamScoreInput(team2DisplayScore);
                          setEditingTeamScoreSide('team2');
                        }
                      }}
                      className="font-mono text-xs sm:text-sm font-bold text-cyan-300/90 hover:text-cyan-200 cursor-pointer"
                      title={lang === 'bn' ? 'ওভার পরিবর্তন করতে ক্লিক করুন' : 'Click to edit overs'}
                    >
                      {t2ScoreParts.oversPart}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div
              onClick={onOpenEditTeams}
              className={`w-11 h-11 sm:w-14 sm:h-14 rounded-full flex flex-col items-center justify-center shadow-lg transition-all cursor-pointer shrink-0 relative ${
                isT2Batting && !isUpcomingMatch
                  ? 'bg-gradient-to-br from-emerald-500/35 to-teal-700/30 border-2 border-emerald-400/80 shadow-emerald-500/20'
                  : 'bg-gradient-to-br from-cyan-500/25 to-teal-700/25 border-2 border-cyan-400/45'
              }`}
              title={lang === 'bn' ? 'দলের নাম পরিবর্তন করতে ক্লিক করুন' : 'Click to edit team name'}
            >
              <span className="text-sm sm:text-base leading-none select-none">{isT2Batting && !isUpcomingMatch ? '🏏' : '⚔️'}</span>
              <span className="text-[9px] sm:text-[10px] font-mono font-black tracking-tighter text-white/95 mt-0.5">
                {getShortTeamName(cleanT2, 'T2')}
              </span>
            </div>
          </div>
        </div>

        {/* ====================================================================
            ROW 2: FIXED-SIZE PERMANENT CENTER ANIMATION BANNER
            ==================================================================== */}
        <div className="mb-2.5">
          <LiveMatchVideoAnimation
            match={match}
            lang={lang}
            centerTitle={centerCalloutText}
            subText={statusSubText}
            isWicketCallout={isWicketCallout}
            isFireCallout={isFireCallout}
            isUpcoming={isUpcomingMatch}
            scoreFlicker={scoreFlicker}
            onClick={isUpcomingMatch ? undefined : onEditTeamScore}
            titleAttr={lang === 'bn' ? 'স্কোর ও উইকেট পরিবর্তন করতে ক্লিক করুন' : 'Click to edit score & wickets'}
          >
            {isUpcomingMatch ? (
              <MatchCountdownBadge startTime={match.matchStartTime} isoTime={match.matchStartTimeIso} lang={lang} />
            ) : undefined}
          </LiveMatchVideoAnimation>
        </div>

        {/* ====================================================================
            ROW 3: 3-COLUMN ACTIVE PLAYERS BROADCAST BAR (Batter* | Batter | Bowler)
            ==================================================================== */}
        <div className="relative z-10 rounded-2xl bg-slate-950/80 border border-white/10 overflow-hidden mb-3">
          {/* 3-Column Header Row */}
          <div className="grid grid-cols-3 divide-x divide-white/10 bg-white/[0.04] border-b border-white/10 text-[11px] sm:text-xs font-bold">
            <div className="px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between">
              <span className="text-emerald-400">Batter*</span>
              <button
                type="button"
                onClick={onSwapStrike}
                className="text-slate-400 hover:text-emerald-300 flex items-center cursor-pointer transition-colors"
                title={lang === 'bn' ? 'স্ট্রাইক পরিবর্তন করুন' : 'Swap Strike'}
              >
                <ArrowLeftRight size={11} />
              </button>
            </div>
            <div className="px-2.5 sm:px-3.5 py-1.5 text-slate-200">Batter</div>
            <div className="px-2.5 sm:px-3.5 py-1.5 text-cyan-400">Bowler</div>
          </div>

          {/* 3-Column Stats Body (Stacked player details matching reference design) */}
          <div className="grid grid-cols-3 divide-x divide-white/10">
            {/* Column 1: Striker (Batter*) */}
            <motion.div
              key={`striker-col-${strikerIdx}-${strikerBatter.name}`}
              initial={{ opacity: 0.65, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              onClick={() => strikerIdx >= 0 && onEditPlayer(strikerIdx)}
              className={`px-2.5 sm:px-3.5 py-2.5 hover:bg-white/[0.04] transition-colors min-w-0 ${strikerIdx >= 0 ? 'cursor-pointer' : 'opacity-70'}`}
              title={lang === 'bn' ? 'ব্যাটসম্যান এডিট করতে ক্লিক করুন' : 'Click to edit batter'}
            >
              <div className="font-bold text-xs sm:text-sm text-white break-words leading-tight">
                {strikerBatter.name}{strikerIdx >= 0 ? '*' : ''}
              </div>
              <div className="flex items-baseline gap-1 mt-1 font-mono tabular-nums">
                <motion.span
                  key={`striker-runs-${strikerBatter.runs}`}
                  initial={{ scale: 1.18, opacity: 0.65 }}
                  animate={{ scale: [1.18, 0.98, 1], opacity: [0.65, 1] }}
                  transition={{ duration: 0.32, ease: 'easeOut' }}
                  className="text-sm sm:text-base font-black text-emerald-400 inline-block origin-bottom"
                >
                  {strikerBatter.runs}
                </motion.span>
                <span className="text-[11px] sm:text-xs text-slate-400">({strikerBatter.balls})</span>
              </div>
              <div className="flex items-center gap-2 mt-1 text-[10px] sm:text-xs font-mono text-slate-400">
                <span>4s: <strong className="text-white font-bold">{strikerBatter.fours || 0}</strong></span>
                <span>6s: <strong className="text-white font-bold">{strikerBatter.sixes || 0}</strong></span>
              </div>
              <div className="text-[10px] sm:text-xs font-mono text-slate-400 mt-0.5">
                <span>SR: <strong className="text-emerald-400 font-bold">{strikerSR}</strong></span>
              </div>
            </motion.div>

            {/* Column 2: Non-Striker (Batter) */}
            <motion.div
              key={`nonstriker-col-${nonStrikerIdx}-${nonStrikerBatter.name}`}
              initial={{ opacity: 0.65, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              onClick={() => nonStrikerIdx >= 0 && onEditPlayer(nonStrikerIdx)}
              className={`px-2.5 sm:px-3.5 py-2.5 hover:bg-white/[0.04] transition-colors min-w-0 ${nonStrikerIdx >= 0 ? 'cursor-pointer' : 'opacity-70'}`}
              title={lang === 'bn' ? 'ব্যাটসম্যান এডিট করতে ক্লিক করুন' : 'Click to edit batter'}
            >
              <div className="font-bold text-xs sm:text-sm text-white break-words leading-tight">
                {nonStrikerBatter.name}
              </div>
              <div className="flex items-baseline gap-1 mt-1 font-mono tabular-nums">
                <motion.span
                  key={`nonstriker-runs-${nonStrikerBatter.runs}`}
                  initial={{ scale: 1.18, opacity: 0.65 }}
                  animate={{ scale: [1.18, 0.98, 1], opacity: [0.65, 1] }}
                  transition={{ duration: 0.32, ease: 'easeOut' }}
                  className="text-sm sm:text-base font-black text-white inline-block origin-bottom"
                >
                  {nonStrikerBatter.runs}
                </motion.span>
                <span className="text-[11px] sm:text-xs text-slate-400">({nonStrikerBatter.balls})</span>
              </div>
              <div className="flex items-center gap-2 mt-1 text-[10px] sm:text-xs font-mono text-slate-400">
                <span>4s: <strong className="text-white font-bold">{nonStrikerBatter.fours || 0}</strong></span>
                <span>6s: <strong className="text-white font-bold">{nonStrikerBatter.sixes || 0}</strong></span>
              </div>
              <div className="text-[10px] sm:text-xs font-mono text-slate-400 mt-0.5">
                <span>SR: <strong className="text-cyan-400 font-bold">{nonStrikerSR}</strong></span>
              </div>
            </motion.div>

            {/* Column 3: Active Bowler */}
            <div
              onClick={() => toggleTeamDropdown(isT2Batting ? 'team2' : 'team1')}
              className="px-2.5 sm:px-3.5 py-2.5 hover:bg-white/[0.04] transition-colors cursor-pointer min-w-0"
              title={lang === 'bn' ? 'বোলিং স্কোরকার্ড দেখতে ক্লিক করুন' : 'Click to view bowling scorecard'}
            >
              <div className="font-bold text-xs sm:text-sm text-white break-words leading-tight">
                {activeBowlerStats.name}
              </div>
              <div className="flex items-baseline gap-1 mt-1 font-mono tabular-nums">
                <span className="text-sm sm:text-base font-black text-cyan-400 inline-flex items-baseline">
                  <motion.span
                    key={`bw-wkts-${activeBowlerStats.wickets}`}
                    initial={{ scale: 1.25, opacity: 0.65, color: '#fb7185' }}
                    animate={{ scale: [1.25, 0.96, 1], opacity: [0.65, 1], color: ['#fb7185', '#22d3ee'] }}
                    transition={{ duration: 0.36, ease: 'easeOut' }}
                    className="inline-block"
                  >
                    {activeBowlerStats.wickets}
                  </motion.span>
                  <span>-</span>
                  <motion.span
                    key={`bw-runs-${activeBowlerStats.runs}`}
                    initial={{ scale: 1.15, opacity: 0.7 }}
                    animate={{ scale: [1.15, 0.98, 1], opacity: [0.7, 1] }}
                    transition={{ duration: 0.32, ease: 'easeOut' }}
                    className="inline-block"
                  >
                    {activeBowlerStats.runs}
                  </motion.span>
                </span>
                <span className="text-[11px] sm:text-xs text-slate-400">({activeBowlerStats.overs})</span>
              </div>
              <div className="text-[10px] sm:text-xs font-mono text-slate-400 mt-1">
                <span>M: <strong className="text-white font-bold">{activeBowlerStats.maidens ?? 0}</strong></span>
              </div>
              <div className="text-[10px] sm:text-xs font-mono text-slate-400 mt-0.5">
                <span>ECON: <strong className="text-amber-400 font-bold">{activeBowlerStats.economy || '0.00'}</strong></span>
              </div>
            </div>
          </div>
        </div>

        {/* ====================================================================
            PLAYER SCORECARD DROPDOWNS BENEATH THE TEAMS
            (প্লেয়ারদের স্কোরকার্ড দলের নিচে ড্রপডাউন আকারে থাকবে। তা থেকে ড্রপ ডাউন করে বিস্তারিত দেখা যাবে আবার কলাপ্স করা যাবে)
            ==================================================================== */}
        <div className="relative z-10 pt-2 border-t border-white/10 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            {/* Dropdown Button Beneath Team 1 */}
            <button
              type="button"
              onClick={() => toggleTeamDropdown('team1')}
              className={`w-full px-2.5 sm:px-3 py-2 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                expandedTeamDropdown === 'team1' || expandedTeamDropdown === 'both'
                  ? 'bg-emerald-500/20 border-emerald-400/70 text-white shadow-lg shadow-emerald-950/50'
                  : 'bg-slate-900/85 hover:bg-slate-900 border-white/10 text-slate-200 hover:border-emerald-500/40'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                  <Users size={13} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-black truncate text-white">
                    {cleanT1} {lang === 'bn' ? 'স্কোরকার্ড' : 'Scorecard'}
                  </div>
                  <div className="text-[10px] text-emerald-300/90 font-mono truncate">
                    {isTeam1YetToBat ? (lang === 'bn' ? 'প্লেয়ার তালিকা' : 'Players & Stats') : team1DisplayScore}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {expandedTeamDropdown === 'team1' || expandedTeamDropdown === 'both' ? (
                  <ChevronUp size={15} className="text-emerald-300" />
                ) : (
                  <ChevronDown size={15} className="text-slate-400" />
                )}
              </div>
            </button>

            {/* Dropdown Button Beneath Team 2 */}
            <button
              type="button"
              onClick={() => toggleTeamDropdown('team2')}
              className={`w-full px-2.5 sm:px-3 py-2 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                expandedTeamDropdown === 'team2' || expandedTeamDropdown === 'both'
                  ? 'bg-cyan-500/20 border-cyan-400/70 text-white shadow-lg shadow-cyan-950/50'
                  : 'bg-slate-900/85 hover:bg-slate-900 border-white/10 text-slate-200 hover:border-cyan-500/40'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
                  <Users size={13} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-black truncate text-white">
                    {cleanT2} {lang === 'bn' ? 'স্কোরকার্ড' : 'Scorecard'}
                  </div>
                  <div className="text-[10px] text-cyan-300/90 font-mono truncate">
                    {isTeam2YetToBat ? (lang === 'bn' ? 'প্লেয়ার তালিকা' : 'Players & Stats') : team2DisplayScore}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {expandedTeamDropdown === 'team2' || expandedTeamDropdown === 'both' ? (
                  <ChevronUp size={15} className="text-cyan-300" />
                ) : (
                  <ChevronDown size={15} className="text-slate-400" />
                )}
              </div>
            </button>
          </div>

          {/* Win Probability Bar & Match Ebb & Flow directly above ball-by-ball history */}
          {!isUpcomingMatch && (
            <WinProbabilityBar match={match} lang={lang} />
          )}

          {/* ====================================================================
              RECENT OVERS BAR (এক্স্যাক্ট ডিজাইন: 13th [ 1 ] [ 1 ] [ 0 ] [ 0 ] [ 0 ] | 12th [ 6 ] [ 0 ] [ 0 ])
              ==================================================================== */}
          {!isUpcomingMatch && recentTwoOvers.length > 0 && (
            <div className="p-2 sm:p-2.5 rounded-2xl bg-[#f2f3f5] dark:bg-[#111625] border border-slate-300/80 dark:border-slate-800/80 flex items-center gap-2 sm:gap-3 overflow-x-auto no-scrollbar shadow-xs">
              {recentTwoOvers.map((ov, ovIdx) => (
                <React.Fragment key={`recent-over-${ov.overNumber}-${ovIdx}`}>
                  <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                    <span className="text-sm sm:text-base font-semibold text-slate-800 dark:text-slate-200 select-none shrink-0 tracking-tight">
                      {getOrdinalOver(ov.overNumber)}
                    </span>
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      {ov.balls.map((b, bIdx) => renderRecentBallBadge(b.symbol, `${ov.overNumber}-${bIdx}`))}
                    </div>
                  </div>
                  {ovIdx < recentTwoOvers.length - 1 && (
                    <div className="h-6 w-[1.5px] bg-slate-900 dark:bg-white/40 mx-2.5 sm:mx-3 shrink-0 self-center" />
                  )}
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Toggle Both Scorecards & Performance Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setExpandedTeamDropdown(expandedTeamDropdown === 'both' ? null : 'both')}
                className="text-[11px] font-bold text-slate-300 hover:text-emerald-300 flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Award size={12} className="text-emerald-400" />
                <span>
                  {expandedTeamDropdown === 'both'
                    ? (lang === 'bn' ? 'উভয় দলের স্কোরকার্ড কলাপ্স করুন ▲' : 'Collapse Both Team Scorecards ▲')
                    : (lang === 'bn' ? 'উভয় দলের পূর্ণাঙ্গ স্কোরকার্ড একসাথে দেখুন ▾' : 'Expand Both Team Scorecards Together ▾')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowPerformanceSummary(prev => !prev)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-black flex items-center gap-1.5 border cursor-pointer transition-all ${
                  showPerformanceSummary
                    ? 'bg-indigo-600 text-white border-indigo-400 shadow-md shadow-indigo-500/25'
                    : 'bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border-indigo-400/40'
                }`}
              >
                <BarChart3 size={12} />
                <span>{lang === 'bn' ? 'পারফরম্যান্স সামারি' : 'Performance Summary'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowWicketAnalysis(true)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-black flex items-center gap-1.5 border cursor-pointer transition-all ${
                  showWicketAnalysis
                    ? 'bg-rose-600 text-white border-rose-400 shadow-md shadow-rose-500/25'
                    : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border-rose-400/40'
                }`}
              >
                <ShieldAlert size={12} />
                <span>{lang === 'bn' ? 'উইকেট বিশ্লেষণ' : 'Wicket Analysis'}</span>
              </button>
            </div>

            {/* Fallback compact display if recentTwoOvers is empty but liveRecentBalls exists */}
            {recentTwoOvers.length === 0 && match.liveRecentBalls && match.liveRecentBalls.length > 0 && (
              <div className="flex items-center gap-2 font-sans overflow-x-auto no-scrollbar py-1">
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {getOrdinalOver(Math.floor(match.balls / (ballsPerOver || 6)) + ((match.balls % (ballsPerOver || 6)) > 0 ? 1 : 0) || 1)}
                </span>
                <div className="flex items-center gap-1.5">
                  {[...((enrichRecentOversWithDismissals({
                    recentBalls: match.liveRecentBalls,
                    battingStats: activeBattingPlayers,
                    history: match.history,
                    activeBowlerName: cleanBowlerName,
                    lastWicketMethod: cleanLiveBallEvent,
                    useShortCodes: true,
                  }).recentBalls || match.liveRecentBalls).slice(-6))].reverse().map((b, i) => renderRecentBallBadge(b, i))}
                </div>
              </div>
            )}
          </div>

          {showPerformanceSummary && (
            <PerformanceSummaryChart
              match={match}
              lang={lang}
              onSelectPlayer={(name, team) => onOpenPlayerProfile?.(name, team)}
              onClose={() => setShowPerformanceSummary(false)}
            />
          )}

          <WicketAnalysisModal
            isOpen={showWicketAnalysis}
            onClose={() => setShowWicketAnalysis(false)}
            match={match}
            lang={lang}
          />

          {/* Expanded Dropdown Content Area */}
          <AnimatePresence>
            {expandedTeamDropdown && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25, ease: 'easeInOut' }}
                className="overflow-hidden space-y-3 pt-1"
              >
                {(expandedTeamDropdown === 'team1' || expandedTeamDropdown === 'both') && renderTeamScorecardPanel(1)}
                {(expandedTeamDropdown === 'team2' || expandedTeamDropdown === 'both') && renderTeamScorecardPanel(2)}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
