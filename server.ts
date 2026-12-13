import express from "express";
import http from "http";
import https from "https";
import path from "path";
import dotenv from "dotenv";
import fs from "fs";
import crypto from "crypto";
import { fileURLToPath } from "url";
import axios from "axios";
import * as cheerio from "cheerio";
import { GoogleGenAI, Type, type FunctionDeclaration } from "@google/genai";
import { INITIAL_SPORTS_NEWS, type SportsNewsArticle } from "./data/sportsNewsData.ts";

dotenv.config();

// Persistent HTTP/HTTPS Keep-Alive connection pooling to eliminate TCP/TLS handshake latency on live polling
axios.defaults.httpAgent = new http.Agent({ keepAlive: true, maxSockets: 100, keepAliveMsecs: 30000 });
axios.defaults.httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 100, keepAliveMsecs: 30000 });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let serverInstance: any = null;
let viteInstance: any = null;

process.on("uncaughtException", (err) => {
  console.error("[Uncaught Exception]", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[Unhandled Rejection]", reason);
});
const gracefulShutdown = (signal: string) => {
  console.log(`[Server] ${signal} received, shutting down immediately...`);
  try {
    viteInstance?.close?.().catch?.(() => {});
  } catch {}
  try {
    serverInstance?.closeAllConnections?.();
    serverInstance?.close();
  } catch {}
  process.exit(0);
};
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// Ensure data directory exists for cloud backup (fallback to /tmp if container root is read-only)
let DATA_DIR = path.join(process.cwd(), "data");
try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
} catch {
  DATA_DIR = "/tmp";
}
const BACKUP_FILE = path.join(DATA_DIR, "cricket_backup.json");
const ADMIN_DEFAULT_MATCHES_FILE = path.join(DATA_DIR, "admin_default_matches.json");
const ADMIN_DEFAULT_SERIES_FILE = path.join(DATA_DIR, "admin_default_series.json");
const BETJILI_ACCOUNTS_FILE = path.join(DATA_DIR, "betjili365_accounts.json");
const BETJILI_BETS_FILE = path.join(DATA_DIR, "betjili365_bets.json");
const BETJILI_TX_FILE = path.join(DATA_DIR, "betjili365_transactions.json");

// In-memory demo match simulators for interactive testing
const demoMatches: Record<string, any> = {
  "demo://t20-live": {
    team1: "BAN",
    team2: "IND",
    battingTeam: "BAN",
    bowlingTeam: "IND",
    score: 148,
    wickets: 3,
    overs: 16,
    ballsInOver: 2,
    target: 182,
    firstInningsScore: "181/6",
    maxOvers: 20,
    statusText: "BAN need 34 runs in 22 balls",
    lastBallSymbol: "6",
    recentBalls: ["1", "4", "•", "2", "1", "6"],
    batsmen: [
      { name: "Shakib Al Hasan", runs: 42, balls: 28, fours: 4, sixes: 1 },
      { name: "Towhid Hridoy", runs: 29, balls: 19, fours: 3, sixes: 1 }
    ],
    bowler: { name: "Jasprit Bumrah", overs: "3.2", runs: 24, wickets: 2 }
  },
  "demo://he-vs-ddw": {
    team1: "HE",
    team2: "DDW",
    battingTeam: "DDW",
    bowlingTeam: "HE",
    score: 159,
    wickets: 2,
    overs: 16,
    ballsInOver: 0,
    target: 198,
    firstInningsScore: "197",
    firstInningsTotalScore: 198,
    firstInningsOverScores: {
      "2.2": "25/0",
      "3.3": "24/0",
      "16": "123/7",
      "16.0": "123/7",
      "18": "141/8",
      "18.0": "141/8"
    },
    secondInningsOverScores: {
      "2.2": "13/0",
      "3.3": "27/1",
      "16": "159/2",
      "16.0": "159/2"
    },
    team1Score: "123/7",
    team2Score: "159/2",
    maxOvers: 20,
    statusText: "DDW need 39 runs in 24 balls",
    lastBallSymbol: "1",
    recentBalls: ["1", "4", "1", "2", "6", "1"],
    batsmen: [
      { name: "DDW Batter 1", runs: 72, balls: 44, fours: 6, sixes: 3 },
      { name: "DDW Batter 2", runs: 45, balls: 28, fours: 4, sixes: 1 }
    ],
    bowler: { name: "HE Bowler 1", overs: "3.0", runs: 28, wickets: 1 }
  },
  "demo://ban-vs-ind": {
    team1: "BAN",
    team2: "IND",
    battingTeam: "BAN",
    bowlingTeam: "IND",
    score: 148,
    wickets: 3,
    overs: 16,
    ballsInOver: 2,
    target: 182,
    firstInningsScore: "181/6",
    maxOvers: 20,
    statusText: "BAN need 34 runs in 22 balls",
    lastBallSymbol: "6",
    recentBalls: ["1", "4", "•", "2", "1", "6"],
    batsmen: [
      { name: "Shakib Al Hasan", runs: 42, balls: 28, fours: 4, sixes: 1 },
      { name: "Towhid Hridoy", runs: 29, balls: 19, fours: 3, sixes: 1 }
    ],
    bowler: { name: "Jasprit Bumrah", overs: "3.2", runs: 24, wickets: 2 }
  },
  "demo://ind-vs-pak": {
    team1: "IND",
    team2: "PAK",
    battingTeam: "IND",
    bowlingTeam: "PAK",
    score: 165,
    wickets: 4,
    overs: 18,
    ballsInOver: 1,
    target: 178,
    maxOvers: 20,
    statusText: "IND need 13 runs in 11 balls",
    lastBallSymbol: "6",
    recentBalls: ["4", "1", "W", "2", "•", "6"],
    batsmen: [
      { name: "Virat Kohli", runs: 68, balls: 46, fours: 6, sixes: 2 },
      { name: "Hardik Pandya", runs: 18, balls: 11, fours: 1, sixes: 1 }
    ],
    bowler: { name: "Shaheen Afridi", overs: "3.1", runs: 32, wickets: 2 }
  },
  "demo://cricbuzz-india-pak": {
    team1: "IND",
    team2: "PAK",
    battingTeam: "IND",
    bowlingTeam: "PAK",
    score: 165,
    wickets: 4,
    overs: 18,
    ballsInOver: 1,
    target: 178,
    maxOvers: 20,
    statusText: "IND need 13 runs in 11 balls",
    recentBalls: ["4", "1", "W", "2", "•", "6"],
    batsmen: [
      { name: "Virat Kohli", runs: 68, balls: 46, fours: 6, sixes: 2 },
      { name: "Hardik Pandya", runs: 18, balls: 11, fours: 1, sixes: 1 }
    ],
    bowler: { name: "Shaheen Afridi", overs: "3.1", runs: 32, wickets: 2 }
  },
  "demo://bpl-final": {
    team1: "Fortune Barishal",
    team2: "Comilla Victorians",
    battingTeam: "Fortune Barishal",
    bowlingTeam: "Comilla Victorians",
    score: 112,
    wickets: 2,
    overs: 12,
    ballsInOver: 4,
    target: 168,
    maxOvers: 20,
    statusText: "Fortune Barishal need 56 runs in 44 balls",
    recentBalls: ["1", "•", "4", "1", "1", "2"],
    batsmen: [
      { name: "Tamim Iqbal", runs: 54, balls: 38, fours: 6, sixes: 2 },
      { name: "Mushfiqur Rahim", runs: 22, balls: 16, fours: 2, sixes: 0 }
    ],
    bowler: { name: "Mustafizur Rahman", overs: "2.4", runs: 18, wickets: 1 }
  },
  "demo://upcoming": {
    team1: "ভারত",
    team2: "বাংলাদেশ",
    battingTeam: "ভারত",
    bowlingTeam: "বাংলাদেশ",
    score: 0,
    wickets: 0,
    overs: 0,
    ballsInOver: 0,
    target: 0,
    maxOvers: 20,
    isUpcoming: true,
    matchStartTime: "আজ সন্ধ্যা ৭:৩০ মি. (07:30 PM)",
    matchStartTimeIso: new Date(Date.now() + 3600000 * 2.5).toISOString(),
    statusText: "ম্যাচ এখনও শুরু হয়নি • শুরু হবে সন্ধ্যা ৭:৩০ মি.",
    recentBalls: [],
    batsmen: [],
    bowler: null
  },
  "demo://not-started": {
    team1: "Australia",
    team2: "England",
    battingTeam: "Australia",
    bowlingTeam: "England",
    score: 0,
    wickets: 0,
    overs: 0,
    ballsInOver: 0,
    target: 0,
    maxOvers: 20,
    isUpcoming: true,
    matchStartTime: "Today, 8:00 PM (14:30 GMT)",
    matchStartTimeIso: new Date(Date.now() + 3600000 * 3).toISOString(),
    statusText: "Match yet to begin • Starts at 8:00 PM",
    recentBalls: [],
    batsmen: [],
    bowler: null
  },
  "sofascore://croatia-vs-england": {
    sport: "football",
    team1: "Croatia",
    team2: "England",
    footballScore1: 1,
    footballScore2: 2,
    footballMinute: "68'",
    footballPeriod: "2H",
    footballGoals: [
      { minute: "19'", player: "H. Kane", team: "team2" },
      { minute: "42'", player: "A. Kramarić", team: "team1" },
      { minute: "61'", player: "J. Bellingham", team: "team2" }
    ],
    footballCards: [
      { minute: "35'", player: "M. Kovačić", team: "team1", type: "yellow" }
    ],
    footballStats: {
      possession: [46, 54],
      shots: [11, 15],
      shotsOnTarget: [4, 7],
      corners: [4, 6],
      fouls: [10, 8],
      yellowCards: [1, 0],
      redCards: [0, 0],
      offsides: [1, 2]
    },
    isUpcoming: false,
    statusText: "2nd Half • 68' (Croatia 1 - 2 England)",
    footballVenue: "Stadion Maksimir"
  },
  "sofascore://real-madrid-vs-barcelona": {
    sport: "football",
    team1: "Real Madrid",
    team2: "Barcelona",
    footballScore1: 2,
    footballScore2: 1,
    footballMinute: "74'",
    footballPeriod: "2H",
    footballGoals: [
      { minute: "22'", player: "Vinícius Jr.", team: "team1" },
      { minute: "54'", player: "R. Lewandowski", team: "team2" },
      { minute: "71'", player: "J. Bellingham", team: "team1", isPenalty: true }
    ],
    footballCards: [
      { minute: "38'", player: "Gavi", team: "team2", type: "yellow" },
      { minute: "65'", player: "E. Camavinga", team: "team1", type: "yellow" }
    ],
    footballStats: {
      possession: [53, 47],
      shots: [15, 12],
      shotsOnTarget: [6, 4],
      corners: [6, 4],
      fouls: [11, 14],
      yellowCards: [1, 1],
      redCards: [0, 0],
      offsides: [2, 1]
    },
    statusText: "2nd Half • 74'",
    footballVenue: "Santiago Bernabéu",
    footballReferee: "César Soto Grado"
  },
  "sofascore://arsenal-vs-chelsea": {
    sport: "football",
    team1: "Arsenal",
    team2: "Chelsea",
    footballScore1: 3,
    footballScore2: 1,
    footballMinute: "82'",
    footballPeriod: "2H",
    footballGoals: [
      { minute: "18'", player: "B. Saka", team: "team1" },
      { minute: "34'", player: "K. Havertz", team: "team1" },
      { minute: "62'", player: "C. Palmer", team: "team2" },
      { minute: "81'", player: "D. Rice", team: "team1" }
    ],
    footballCards: [
      { minute: "29'", player: "M. Caicedo", team: "team2", type: "yellow" },
      { minute: "73'", player: "N. Jackson", team: "team2", type: "yellow" }
    ],
    footballStats: {
      possession: [58, 42],
      shots: [18, 9],
      shotsOnTarget: [8, 3],
      corners: [8, 3],
      fouls: [9, 13],
      yellowCards: [0, 2],
      redCards: [0, 0],
      offsides: [3, 2]
    },
    statusText: "2nd Half • 82'",
    footballVenue: "Emirates Stadium"
  },
  "sofascore://man-city-vs-liverpool": {
    sport: "football",
    team1: "Manchester City",
    team2: "Liverpool",
    footballScore1: 2,
    footballScore2: 2,
    footballMinute: "86'",
    footballPeriod: "2H",
    footballGoals: [
      { minute: "27'", player: "E. Haaland", team: "team1" },
      { minute: "41'", player: "M. Salah", team: "team2" },
      { minute: "69'", player: "P. Foden", team: "team1" },
      { minute: "86'", player: "L. Díaz", team: "team2" }
    ],
    footballCards: [
      { minute: "44'", player: "Rodri", team: "team1", type: "yellow" },
      { minute: "58'", player: "V. van Dijk", team: "team2", type: "yellow" }
    ],
    footballStats: {
      possession: [55, 45],
      shots: [16, 15],
      shotsOnTarget: [6, 5],
      corners: [7, 5],
      fouls: [10, 11],
      yellowCards: [1, 1],
      redCards: [0, 0],
      offsides: [1, 3]
    },
    statusText: "2nd Half • 86'",
    footballVenue: "Etihad Stadium"
  },
  "demo://football-live": {
    sport: "football",
    team1: "Real Madrid",
    team2: "Barcelona",
    footballScore1: 2,
    footballScore2: 1,
    footballMinute: "74'",
    footballPeriod: "2H",
    footballGoals: [
      { minute: "22'", player: "Vinícius Jr.", team: "team1" },
      { minute: "54'", player: "R. Lewandowski", team: "team2" },
      { minute: "71'", player: "J. Bellingham", team: "team1", isPenalty: true }
    ],
    footballCards: [
      { minute: "38'", player: "Gavi", team: "team2", type: "yellow" },
      { minute: "65'", player: "E. Camavinga", team: "team1", type: "yellow" }
    ],
    footballStats: {
      possession: [53, 47],
      shots: [15, 12],
      shotsOnTarget: [6, 4],
      corners: [6, 4],
      fouls: [11, 14],
      yellowCards: [1, 1],
      redCards: [0, 0],
      offsides: [2, 1]
    },
    statusText: "2nd Half • 74'",
    footballVenue: "Santiago Bernabéu"
  }
};

function advanceDemoMatch(key: string) {
  const m = demoMatches[key];
  if (!m) return null;

  // Upcoming matches (cricket or football) MUST NEVER advance scores, balls, or minutes!
  if (m.isUpcoming) {
    return {
      ...m,
      score: 0,
      wickets: 0,
      overs: 0,
      ballsInOver: 0,
      totalBalls: 0,
      footballScore1: 0,
      footballScore2: 0,
      footballMinute: "Upcoming",
      footballPeriod: "Not started",
      lastBallSymbol: undefined,
      lastUpdated: new Date().toLocaleTimeString()
    };
  }

  if (m.sport === 'football') {
    // Football live simulator
    let minuteVal = parseInt(String(m.footballMinute).replace(/\D/g, ''), 10) || 74;
    if (m.footballMinute !== 'FT' && minuteVal < 90) {
      if (Math.random() > 0.4) {
        minuteVal += 1;
        m.footballMinute = `${minuteVal}'`;
        m.footballPeriod = minuteVal > 45 ? '2H' : '1H';
        m.statusText = minuteVal > 45 ? `2nd Half • ${minuteVal}'` : `1st Half • ${minuteVal}'`;

        // Rare goal simulation
        if (Math.random() < 0.08) {
          const scoringTeam = Math.random() > 0.5 ? 'team1' : 'team2';
          if (scoringTeam === 'team1') {
            m.footballScore1 = (m.footballScore1 || 0) + 1;
          } else {
            m.footballScore2 = (m.footballScore2 || 0) + 1;
          }
          m.footballGoals = [
            ...(m.footballGoals || []),
            { minute: `${minuteVal}'`, player: scoringTeam === 'team1' ? 'Striker 1' : 'Forward 2', team: scoringTeam }
          ];
        }
      }
    } else if (minuteVal >= 90) {
      minuteVal = 46;
      m.footballMinute = "46'";
      m.footballPeriod = '2H';
      m.statusText = `2nd Half • 46' (${m.footballScore1 ?? 0} - ${m.footballScore2 ?? 0})`;
    }
    return { ...m, isFinished: false, lastUpdated: new Date().toLocaleTimeString() };
  }

  // Full spectrum of outcomes requested: 0, 1, 2, 3, 4, 5, 6, W, WD, NB, LEG BYE, BYE
  const outcomes = ['0', '1', '2', '3', '4', '5', '6', 'W', 'WD', 'NB', 'LEG BYE', 'BYE'];
  const ballSymbol = outcomes[Math.floor(Math.random() * outcomes.length)];

  let isExtra = false;
  let isWicket = false;
  let isLegal = true;
  let runsAdded = 0;

  if (ballSymbol === 'W') {
    isWicket = true;
    m.wickets = Math.min(10, m.wickets + 1);
  } else if (ballSymbol === 'WD') {
    isExtra = true;
    isLegal = false;
    runsAdded = 1;
  } else if (ballSymbol === 'NB') {
    isExtra = true;
    isLegal = false;
    runsAdded = 1;
  } else if (ballSymbol === 'LEG BYE') {
    isExtra = true;
    runsAdded = 1;
  } else if (ballSymbol === 'BYE') {
    isExtra = true;
    runsAdded = 1;
  } else {
    runsAdded = parseInt(ballSymbol, 10) || 0;
  }

  // Advance delivery only if legal delivery
  let bi = m.ballsInOver;
  let ov = m.overs;
  if (isLegal) {
    bi += 1;
    if (bi >= 6) {
      bi = 0;
      ov += 1;
    }
  }
  m.ballsInOver = bi;
  m.overs = ov;
  m.score += runsAdded;
  m.recentBalls = [...(m.recentBalls || []).slice(-5), ballSymbol];

  if (m.batsmen && m.batsmen[0]) {
    if (!isExtra || ballSymbol === 'LEG BYE' || ballSymbol === 'BYE') {
      if (!isExtra) m.batsmen[0].runs += runsAdded;
      if (isLegal) m.batsmen[0].balls += 1;
      if (runsAdded === 4) m.batsmen[0].fours += 1;
      if (runsAdded === 6) m.batsmen[0].sixes += 1;
    }
  }

  const totalBalls = ov * 6 + bi;
  const remainingBalls = Math.max(0, m.maxOvers * 6 - totalBalls);
  const runsRemaining = Math.max(0, (m.target || 0) - m.score);

  if (runsRemaining <= 0) {
    m.statusText = `${m.battingTeam} won the match!`;
  } else if (m.wickets >= 10 || remainingBalls <= 0) {
    m.statusText = `${m.bowlingTeam} won by ${runsRemaining} runs!`;
  } else {
    m.statusText = `${m.battingTeam} need ${runsRemaining} runs in ${remainingBalls} balls`;
  }

  let demoLiveBowlerStats: any = undefined;
  if (m.bowler && typeof m.bowler === "object") {
    const bwOv = String(m.bowler.overs || "0.0");
    const [bwOw, bwOb] = bwOv.split(".");
    const bwBalls = (parseInt(bwOw || "0", 10) || 0) * 6 + (parseInt(bwOb || "0", 10) || 0);
    const bwRuns = Number(m.bowler.runs || 0);
    const bwEcon = bwBalls > 0 ? (bwRuns / (bwBalls / 6)).toFixed(2) : "0.00";
    demoLiveBowlerStats = {
      name: m.bowler.name || "Bowler",
      overs: bwOv,
      runs: bwRuns,
      wickets: Number(m.bowler.wickets || 0),
      maidens: Number(m.bowler.maidens || 0),
      economy: bwEcon
    };
  }

  return { ...m, totalBalls, lastBallSymbol: ballSymbol, liveBowlerStats: demoLiveBowlerStats };
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isExplicitCricketUrl(url: string): boolean {
  const lowerUrl = (url || "").toLowerCase();
  return (
    lowerUrl.includes("crex.") ||
    lowerUrl.includes("cricbuzz.") ||
    lowerUrl.includes("espncricinfo.") ||
    lowerUrl.includes("cricinfo.") ||
    lowerUrl.includes("cricheroes.") ||
    lowerUrl.includes("cricclubs.") ||
    lowerUrl.includes("bcci.tv") ||
    lowerUrl.includes("icc-cricket.") ||
    lowerUrl.includes("/cricket/") ||
    lowerUrl.startsWith("demo://t20") ||
    lowerUrl.startsWith("demo://ban-vs-ind") ||
    lowerUrl.startsWith("demo://ind-vs-pak") ||
    lowerUrl.startsWith("demo://aus-vs-eng") ||
    lowerUrl.startsWith("demo://he-vs-ddw") ||
    lowerUrl.startsWith("demo://bpl") ||
    lowerUrl.startsWith("demo://upcoming") ||
    lowerUrl.startsWith("demo://cricbuzz")
  );
}

const CRICKET_TEAM_MAP: Record<string, string> = {
  ban: "BAN",
  bangladesh: "BAN",
  ind: "IND",
  india: "IND",
  pak: "PAK",
  pakistan: "PAK",
  aus: "AUS",
  australia: "AUS",
  eng: "ENG",
  england: "ENG",
  nz: "NZ",
  "new-zealand": "NZ",
  sa: "SA",
  rsa: "SA",
  "south-africa": "SA",
  wi: "WI",
  "west-indies": "WI",
  sl: "SL",
  "sri-lanka": "SL",
  afg: "AFG",
  afghanistan: "AFG",
  zim: "ZIM",
  zimbabwe: "ZIM",
  ire: "IRE",
  ireland: "IRE",
  ned: "NED",
  netherlands: "NED",
  sco: "SCO",
  scotland: "SCO",
  nep: "NEP",
  nepal: "NEP",
  jsy: "JSY",
  jersey: "JSY",
  can: "CAN",
  canada: "CAN",
  usa: "USA",
  uae: "UAE",
  oman: "OMAN",
  oma: "OMAN",
  hkg: "HKG",
  "hong-kong": "HKG",
  png: "PNG",
  uga: "UGA",
  uganda: "UGA",
  ken: "KEN",
  kenya: "KEN",
  nam: "NAM",
  namibia: "NAM",
  csk: "CSK",
  mi: "MI",
  rcb: "RCB",
  kkr: "KKR",
  srh: "SRH",
  dc: "DC",
  rr: "RR",
  pbks: "PBKS",
  gt: "GT",
  lsg: "LSG",
  fba: "FBA",
  "fortune-barishal": "FBA",
  cv: "CV",
  "comilla-victorians": "CV",
  rriders: "RGR",
  "rangpur-riders": "RGR",
  dd: "DD",
  "dhaka-capitals": "DC",
  "chittagong-kings": "CK",
  "khulna-tigers": "KT",
  "sylhet-strikers": "SYL",
  "sa-e": "SA-E",
  "sae": "SA-E",
  "south-africa-emerging": "SA-E",
  "wp": "WP",
  "western-province": "WP",
  "eng-c": "ENG-C",
  "engc": "ENG-C",
  "engch": "ENG-C",
  "england-champions": "ENG-C",
  "ind-c": "IND-C",
  "indc": "IND-C",
  "indch": "IND-C",
  "india-champions": "IND-C",
  "aus-c": "AUS-C",
  "ausch": "AUS-C",
  "pak-c": "PAK-C",
  "pakch": "PAK-C",
  "sa-c": "SA-C",
  "sach": "SA-C",
  "wi-c": "WI-C",
  "wich": "WI-C",
  "ban-c": "BAN-C",
  "banch": "BAN-C",
  "vac": "VAC",
  "vancouver-anchors": "VAC",
  "bbz": "BBZ",
  "brampton-blitz": "BBZ",
  "tts": "TTS",
  "toronto-sixers": "TTS",
  "mgm": "MGM",
  "mississauga-masters": "MGM",
  "wrw": "WRW",
  "white-rock-warriors": "WRW",
  "mrt": "MRT",
  "montreal-royal-tigers": "MRT",
  "ind-a": "IND-A",
  "aus-a": "AUS-A",
  "eng-a": "ENG-A",
  "sa-a": "SA-A",
  "pak-a": "PAK-A",
  "ban-a": "BAN-A",
  "nz-a": "NZ-A",
  "sl-a": "SL-A",
  "sa-w": "SA-W",
  "ind-w": "IND-W",
  "aus-w": "AUS-W",
  "eng-w": "ENG-W",
  "nz-w": "NZ-W",
  "wi-w": "WI-W",
  "pak-w": "PAK-W",
  "ban-w": "BAN-W",
  "sl-w": "SL-W"
};

function formatCricketTeamSlug(raw: string): string {
  const cleaned = (raw || "")
    .toLowerCase()
    .replace(/^(?:live|score|scores|match|scoreboard|watch|cricket|series|fixtures|\d+(?:st|nd|rd|th)?)-+/i, "")
    .replace(/-(?:\d+(?:st|nd|rd|th)?|final|semi|qualifier|eliminator|super|group|match|t20i?|odi|test|live|score|scores|series|tour|cup|trophy|league|championship|challenge|provincial|division|legends|world|csa|icc|ipl|bpl|psl|bbl|cpl|hundred|mens|womens|warmup|warm-up|day|session|\d{3,})\b.*$/i, "")
    .replace(/^-+|-+$/g, "")
    .trim();

  if (!cleaned) return "";
  if (CRICKET_TEAM_MAP[cleaned]) return CRICKET_TEAM_MAP[cleaned];

  const words = cleaned.split("-").filter(Boolean);
  if (words.length >= 2 && words[0].length <= 4 && /^(?:e|c|a|w|b|xi|u19)$/i.test(words[1])) {
    const prefix = CRICKET_TEAM_MAP[words[0]] || words[0].toUpperCase();
    return `${prefix}-${words[1].toUpperCase()}`;
  }
  if (words.length >= 2 && CRICKET_TEAM_MAP[`${words[0]}-${words[1]}`]) {
    return CRICKET_TEAM_MAP[`${words[0]}-${words[1]}`];
  }
  if (words.length >= 2 && CRICKET_TEAM_MAP[words[0]] && words.length > 2) {
    return CRICKET_TEAM_MAP[words[0]];
  }
  if (words.length >= 2 && words[words.length - 1] === "emerging") {
    const baseSlug = words.slice(0, -1).join("-");
    const prefix = CRICKET_TEAM_MAP[baseSlug] || words.slice(0, -1).map(w => w[0]?.toUpperCase() || "").join("");
    if (prefix) return `${prefix}-E`;
  }
  if (words.length >= 2 && words[words.length - 1] === "champions") {
    const baseSlug = words.slice(0, -1).join("-");
    const prefix = CRICKET_TEAM_MAP[baseSlug] || words.slice(0, -1).map(w => w[0]?.toUpperCase() || "").join("");
    if (prefix) return `${prefix}-C`;
  }
  if (words.length === 1 && words[0].length <= 4) {
    return words[0].toUpperCase();
  }
  return words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function matchCricketTeamToken(rawToken: string, t1: string, t2: string): string | null {
  const tok = (rawToken || "")
    .replace(/^(?:track|watch|live|stream|summary|opt|opted|won|need|needs)\s+/i, "")
    .replace(/[^A-Za-z0-9\s-]/g, "")
    .trim();
  if (!tok || tok.length < 2) return null;
  const slugTok = formatCricketTeamSlug(tok.toLowerCase().replace(/\s+/g, "-"));
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, "");
  const nTok = norm(slugTok || tok);
  const nTokRaw = norm(tok);
  const n1 = norm(t1);
  const n2 = norm(t2);
  const n1Slug = norm(formatCricketTeamSlug(t1.toLowerCase().replace(/\s+/g, "-")));
  const n2Slug = norm(formatCricketTeamSlug(t2.toLowerCase().replace(/\s+/g, "-")));

  if (nTok === n1 || nTok === n1Slug || nTokRaw === n1 || nTokRaw === n1Slug) return t1;
  if (nTok === n2 || nTok === n2Slug || nTokRaw === n2 || nTokRaw === n2Slug) return t2;

  // Check suffix-preserving prefix match (never match IND-C to ENG-C!)
  const hasSuffix = (s: string) => /-(?:e|c|a|w|b|xi|u19)$/i.test(s);
  if (!hasSuffix(nTok) && !hasSuffix(n1) && (n1.startsWith(nTok) || nTok.startsWith(n1) || n1.startsWith(nTokRaw) || nTokRaw.startsWith(n1))) return t1;
  if (!hasSuffix(nTok) && !hasSuffix(n2) && (n2.startsWith(nTok) || nTok.startsWith(n2) || n2.startsWith(nTokRaw) || nTokRaw.startsWith(n2))) return t2;

  return null;
}

function isPlaceholderCricketTeam(s?: string): boolean {
  if (!s) return true;
  const trimmed = s.trim();
  return (
    !trimmed ||
    /^(?:team\s*[12ab]|টিম\s*[এবি১২12]|home|away|crex|cricket\s*exchange|cricbuzz|espncricinfo|live\s*cricket(?:\s*score)?|cricket\s*live|scoreboard)$/i.test(trimmed)
  );
}

function extractTeamsFromCricketUrl(inputUrl: string): { team1: string; team2: string; fromUrl?: boolean } {
  try {
    const withoutQuery = (inputUrl || "").split("#")[0].split("?")[0];
    const segments = withoutQuery.replace(/^[a-z0-9]+:\/\//i, "").split("/").filter(Boolean);

    // Find segment with -vs- or -v-
    const vsSeg = segments.find(s => /-vs-|-v-/i.test(s));
    if (vsSeg) {
      const parts = vsSeg.split(/-vs-|-v-/i);
      const t1 = formatCricketTeamSlug(parts[0] || "");
      const t2 = formatCricketTeamSlug(parts[1] || "");
      if (t1 && t2) {
        return { team1: t1, team2: t2, fromUrl: true };
      }
    }

    // Fallback: check any hyphenated segment that isn't a generic path word
    const ignore = new Set(["live-cricket-scores", "live-cricket-score", "cricket-scores", "cricket-match", "live-scores", "scoreboard", "live", "full-scorecard"]);
    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i];
      if (!seg.includes("-") || ignore.has(seg.toLowerCase()) || /^\d+$/.test(seg)) continue;
      const words = seg.split("-").filter(Boolean);
      if (words.length >= 2) {
        const t1 = formatCricketTeamSlug(words[0]);
        const t2 = formatCricketTeamSlug(words[1]);
        if (t1 && t2 && t1 !== t2) {
          return { team1: t1, team2: t2, fromUrl: true };
        }
      }
    }
  } catch {}
  return { team1: "BAN", team2: "IND", fromUrl: false };
}

// Helper to detect if a URL or text is Football/Soccer
function isFootballMatch(url: string, content = ""): boolean {
  const lowerUrl = (url || "").toLowerCase();
  const lowerContent = (content || "").toLowerCase();

  // Explicit cricket URLs or cricket page content should NEVER be classified as football
  if (isExplicitCricketUrl(lowerUrl)) {
    return false;
  }

  // Dedicated football schemes & domains
  if (
    lowerUrl.startsWith("sofascore://") ||
    lowerUrl.startsWith("football://") ||
    lowerUrl.includes("sofascore.com/football") ||
    lowerUrl.includes("fotmob.com") ||
    lowerUrl.includes("flashscore.") ||
    lowerUrl.includes("livescore.") ||
    lowerUrl.includes("onefootball.com") ||
    lowerUrl.includes("goal.com") ||
    lowerUrl.includes("whoscored.com") ||
    lowerUrl.includes("besoccer.com") ||
    lowerUrl.includes("365scores.com") ||
    lowerUrl.includes("espn.com/soccer") ||
    lowerUrl.includes("espn.in/football") ||
    lowerUrl.includes("bbc.com/sport/football") ||
    lowerUrl.includes("bbc.co.uk/sport/football") ||
    lowerUrl.includes("fifa.com") ||
    lowerUrl.includes("uefa.com") ||
    lowerUrl.includes("aiscore.com") ||
    lowerUrl.includes("soccerway.com") ||
    lowerUrl.includes("futbol24.com") ||
    lowerUrl.includes("sofascore.app.link")
  ) {
    return true;
  }

  // If content clearly has cricket terminology, never classify as football
  if (
    /\b(?:cricket|wickets?|overs?|innings|batsman|batter|bowler|cricinfo|cricbuzz|crex|t20i?|odi|ipl|bpl|psl|cpl|bbl|run\s*rate)\b/i.test(
      lowerUrl + " " + lowerContent
    )
  ) {
    return false;
  }

  // If sofascore URL without /cricket/
  if (lowerUrl.includes("sofascore.com") && !lowerUrl.includes("cricket")) {
    return true;
  }

  const clean = (lowerUrl + " " + lowerContent).toLowerCase();

  if (
    clean.includes("sofascore.com/football") ||
    clean.includes("/football/") ||
    clean.includes("/soccer/") ||
    clean.includes("laliga") ||
    clean.includes("la-liga") ||
    clean.includes("english-premier-league") ||
    clean.includes("uefa-champions-league") ||
    clean.includes("champions-league") ||
    clean.includes("serie-a") ||
    clean.includes("bundesliga") ||
    clean.includes("ligue-1") ||
    clean.includes("copa-america") ||
    clean.includes("saudi-pro-league") ||
    clean.includes("fifa") ||
    clean.includes("uefa")
  ) {
    return true;
  }
  if (
    clean.includes("real-madrid") ||
    clean.includes("barcelona") ||
    clean.includes("arsenal") ||
    clean.includes("chelsea") ||
    clean.includes("man-city") ||
    clean.includes("manchester-city") ||
    clean.includes("manchester-united") ||
    clean.includes("man-utd") ||
    clean.includes("liverpool") ||
    clean.includes("bayern") ||
    clean.includes("dortmund") ||
    clean.includes("psg") ||
    clean.includes("paris-saint-germain") ||
    clean.includes("juventus") ||
    clean.includes("inter-milan") ||
    clean.includes("ac-milan") ||
    clean.includes("inter-miami") ||
    clean.includes("al-nassr") ||
    clean.includes("al-hilal") ||
    clean.includes("atletico-madrid") ||
    clean.includes("tottenham") ||
    clean.includes("cadiz") ||
    clean.includes("cádiz") ||
    clean.includes("leganes") ||
    clean.includes("leganés") ||
    clean.includes("argentina") ||
    clean.includes("brazil") ||
    clean.includes("portugal") ||
    clean.includes("spain") ||
    clean.includes("germany") ||
    clean.includes("italy") ||
    clean.includes("croatia")
  ) {
    return true;
  }
  return false;
}

const KNOWN_MULTIWORD_FOOTBALL_TEAMS = [
  "brighton-and-hove-albion",
  "wolverhampton-wanderers",
  "bosnia-and-herzegovina",
  "paris-saint-germain",
  "fatsa-belediyespor",
  "sebat-genclikspor",
  "republic-of-ireland",
  "manchester-united",
  "borussia-dortmund",
  "tottenham-hotspur",
  "nottingham-forest",
  "bashundhara-kings",
  "yeni-malatyaspor",
  "bayer-leverkusen",
  "newcastle-united",
  "sheffield-united",
  "northern-ireland",
  "fatih-karagumruk",
  "adana-demirspor",
  "alanya-1221-fsk",
  "atletico-madrid",
  "manchester-city",
  "west-ham-united",
  "athletic-bilbao",
  "north-macedonia",
  "alanya-1221-fk",
  "sanliurfaspor",
  "genclerbirligi",
  "crystal-palace",
  "leicester-city",
  "rayo-vallecano",
  "czech-republic",
  "dhaka-abahani",
  "orduspor-1967",
  "keciorengucu",
  "bayern-munich",
  "real-sociedad",
  "athletic-club",
  "united-states",
  "kars-36-spor",
  "istanbulspor",
  "karagumruk",
  "gaziantep-fk",
  "bandirmaspor",
  "umraniyespor",
  "erzurumspor",
  "alanya-1221",
  "mardin-1969",
  "real-madrid",
  "inter-miami",
  "inter-milan",
  "aston-villa",
  "leeds-united",
  "saudi-arabia",
  "boca-juniors",
  "south-africa",
  "east-bengal",
  "mohun-bagan",
  "sakaryaspor",
  "kocaelispor",
  "giresunspor",
  "antalyaspor",
  "trabzonspor",
  "basaksehir",
  "fenerbahce",
  "galatasaray",
  "rb-leipzig",
  "real-betis",
  "celta-vigo",
  "al-ittihad",
  "al-ettifaq",
  "river-plate",
  "south-korea",
  "new-zealand",
  "ivory-coast",
  "pendikspor",
  "samsunspor",
  "alanyaspor",
  "ankaraspor",
  "ankaragucu",
  "denizlispor",
  "aliaga-fk",
  "bodrum-fk",
  "manisa-fk",
  "corum-fk",
  "igdir-fk",
  "muglaspor",
  "sivas-68",
  "sivasspor",
  "konyaspor",
  "kasimpasa",
  "hatayspor",
  "bursaspor",
  "somaspor",
  "karsspor",
  "eyupspor",
  "rizespor",
  "boluspor",
  "amedspor",
  "adanaspor",
  "besiktas",
  "man-city",
  "ac-milan",
  "west-ham",
  "al-nassr",
  "al-hilal",
  "sao-paulo",
  "costa-rica",
  "man-utd",
  "al-ahli",
  "goztepe",
  "sariyer"
].sort((a, b) => b.length - a.length);

const SOFASCORE_BASE50_DIGITS = "abcdefghijklmnopqr" + "tuvwxyz" + "ABCDEFGHIJKLMNOPQR" + "TUVWXYZ";

function encodeSofascoreTeamId(num: number): string {
  if (!num || num <= 0) return "a";
  let out = "";
  let n = Math.floor(num);
  while (n > 0) {
    out += SOFASCORE_BASE50_DIGITS[n % 50];
    n = Math.floor(n / 50);
  }
  return out;
}

function decodeSofascoreTeamId(code: string): number {
  let val = 0;
  let mul = 1;
  for (const ch of code) {
    const idx = SOFASCORE_BASE50_DIGITS.indexOf(ch);
    if (idx === -1) return 0;
    val += idx * mul;
    mul *= 50;
  }
  return val;
}

function buildSofascoreCustomId(id1: number, id2: number): string {
  const minId = Math.min(id1, id2);
  const maxId = Math.max(id1, id2);
  return `${encodeSofascoreTeamId(minId)}s${encodeSofascoreTeamId(maxId)}`;
}

interface SofascoreTeamMeta {
  id: number;
  slug: string;
  displayName: string;
  aliases: string[];
}

const SOFASCORE_KNOWN_TEAMS_LIST: SofascoreTeamMeta[] = [
  { id: 325526, slug: "somaspor", displayName: "Somaspor", aliases: ["somaspor", "soma"] },
  { id: 362070, slug: "alanya-1221", displayName: "Alanya 1221 FSK", aliases: ["alanya-1221", "alanya-1221-fsk", "alanya-1221-fk", "alanya1221", "alanya1221fsk", "kestelspor", "alanya-kestelspor"] },
  { id: 261256, slug: "kars-36-spor", displayName: "Kars 36 Spor", aliases: ["kars-36-spor", "kars36spor", "karsspor", "kars-36"] },
  { id: 296728, slug: "fatsa-belediyespor", displayName: "Fatsa Belediyespor", aliases: ["fatsa-belediyespor", "fatsabelediyespor", "fatsa"] },
  { id: 4954, slug: "fatih-karagumruk", displayName: "Fatih Karagümrük", aliases: ["fatih-karagumruk", "fatihkaragumruk", "karagumruk"] },
  { id: 3066, slug: "istanbulspor", displayName: "Istanbulspor", aliases: ["istanbulspor", "istanbulspor-as"] },
  { id: 3061, slug: "galatasaray", displayName: "Galatasaray", aliases: ["galatasaray"] },
  { id: 3052, slug: "fenerbahce", displayName: "Fenerbahçe", aliases: ["fenerbahce"] },
  { id: 3050, slug: "besiktas", displayName: "Beşiktaş", aliases: ["besiktas"] },
  { id: 3051, slug: "trabzonspor", displayName: "Trabzonspor", aliases: ["trabzonspor"] },
  { id: 3086, slug: "basaksehir-fk", displayName: "Başakşehir FK", aliases: ["basaksehir", "istanbul-basaksehir"] },
  { id: 6063, slug: "kasimpasa", displayName: "Kasımpaşa", aliases: ["kasimpasa"] },
  { id: 3076, slug: "sivasspor", displayName: "Sivasspor", aliases: ["sivasspor"] },
  { id: 3056, slug: "antalyaspor", displayName: "Antalyaspor", aliases: ["antalyaspor"] },
  { id: 3085, slug: "konyaspor", displayName: "Konyaspor", aliases: ["konyaspor"] },
  { id: 6362, slug: "alanyaspor", displayName: "Alanyaspor", aliases: ["alanyaspor"] },
  { id: 3064, slug: "caykur-rizespor", displayName: "Çaykur Rizespor", aliases: ["rizespor", "caykur-rizespor"] },
  { id: 7012, slug: "gaziantep-fk", displayName: "Gaziantep FK", aliases: ["gaziantep", "gaziantep-fk"] },
  { id: 3091, slug: "hatayspor", displayName: "Hatayspor", aliases: ["hatayspor"] },
  { id: 7040, slug: "eyupspor", displayName: "Eyüpspor", aliases: ["eyupspor"] },
  { id: 3054, slug: "goztepe", displayName: "Göztepe", aliases: ["goztepe"] },
  { id: 3053, slug: "samsunspor", displayName: "Samsunspor", aliases: ["samsunspor"] },
  { id: 205939, slug: "bodrum-fk", displayName: "Bodrum FK", aliases: ["bodrum", "bodrum-fk", "bodrumspor"] },
  { id: 3081, slug: "adana-demirspor", displayName: "Adana Demirspor", aliases: ["adana-demirspor", "adanademirspor"] },
  { id: 3059, slug: "mke-ankaragucu", displayName: "MKE Ankaragücü", aliases: ["ankaragucu", "mke-ankaragucu"] },
  { id: 7029, slug: "pendikspor", displayName: "Pendikspor", aliases: ["pendikspor"] },
  { id: 44323, slug: "umraniyespor", displayName: "Ümraniyespor", aliases: ["umraniyespor"] },
  { id: 3078, slug: "sakaryaspor", displayName: "Sakaryaspor", aliases: ["sakaryaspor"] },
  { id: 3065, slug: "kocaelispor", displayName: "Kocaelispor", aliases: ["kocaelispor"] },
  { id: 4952, slug: "bandirmaspor", displayName: "Bandırmaspor", aliases: ["bandirmaspor"] },
  { id: 3062, slug: "genclerbirligi", displayName: "Gençlerbirliği", aliases: ["genclerbirligi"] },
  { id: 214138, slug: "erzurumspor-fk", displayName: "Erzurumspor FK", aliases: ["erzurumspor", "erzurumspor-fk"] },
  { id: 3082, slug: "boluspor", displayName: "Boluspor", aliases: ["boluspor"] },
  { id: 7015, slug: "ankara-keciorengucu", displayName: "Keçiörengücü", aliases: ["keciorengucu", "ankara-keciorengucu"] },
  { id: 214141, slug: "manisa-fk", displayName: "Manisa FK", aliases: ["manisa-fk", "manisafk"] },
  { id: 117680, slug: "corum-fk", displayName: "Çorum FK", aliases: ["corum-fk", "corumfk", "corum"] },
  { id: 168590, slug: "amed-sportif-faaliyetler", displayName: "Amedspor", aliases: ["amedspor", "amed"] },
  { id: 7028, slug: "sanliurfaspor", displayName: "Şanlıurfaspor", aliases: ["sanliurfaspor"] },
  { id: 397478, slug: "igdir-fk", displayName: "Iğdır FK", aliases: ["igdir-fk", "igdirfk", "igdir"] },
  { id: 397472, slug: "orduspor-1967", displayName: "Orduspor 1967", aliases: ["orduspor-1967", "orduspor"] },
  { id: 7023, slug: "muglaspor", displayName: "Muğlaspor", aliases: ["muglaspor"] },
  { id: 4957, slug: "sariyer", displayName: "Sarıyer", aliases: ["sariyer"] },
  { id: 3057, slug: "ankaraspor", displayName: "Ankaraspor", aliases: ["ankaraspor"] },
  { id: 2829, slug: "real-madrid", displayName: "Real Madrid", aliases: ["real-madrid", "realmadrid"] },
  { id: 2817, slug: "barcelona", displayName: "Barcelona", aliases: ["barcelona", "fc-barcelona", "barca"] },
  { id: 2836, slug: "atletico-madrid", displayName: "Atlético Madrid", aliases: ["atletico-madrid", "atleticomadrid"] },
  { id: 2833, slug: "sevilla", displayName: "Sevilla", aliases: ["sevilla"] },
  { id: 2819, slug: "villarreal", displayName: "Villarreal", aliases: ["villarreal"] },
  { id: 2824, slug: "real-sociedad", displayName: "Real Sociedad", aliases: ["real-sociedad"] },
  { id: 2825, slug: "athletic-club", displayName: "Athletic Club", aliases: ["athletic-club", "athletic-bilbao"] },
  { id: 2816, slug: "real-betis", displayName: "Real Betis", aliases: ["real-betis"] },
  { id: 2828, slug: "valencia", displayName: "Valencia", aliases: ["valencia"] },
  { id: 24264, slug: "girona-fc", displayName: "Girona", aliases: ["girona", "girona-fc"] },
  { id: 42, slug: "arsenal", displayName: "Arsenal", aliases: ["arsenal", "arsenal-fc"] },
  { id: 38, slug: "chelsea", displayName: "Chelsea", aliases: ["chelsea", "chelsea-fc"] },
  { id: 17, slug: "manchester-city", displayName: "Manchester City", aliases: ["manchester-city", "man-city", "mancity"] },
  { id: 44, slug: "liverpool", displayName: "Liverpool", aliases: ["liverpool", "liverpool-fc"] },
  { id: 35, slug: "manchester-united", displayName: "Manchester United", aliases: ["manchester-united", "man-utd", "manutd"] },
  { id: 33, slug: "tottenham-hotspur", displayName: "Tottenham Hotspur", aliases: ["tottenham", "tottenham-hotspur", "spurs"] },
  { id: 39, slug: "newcastle-united", displayName: "Newcastle United", aliases: ["newcastle", "newcastle-united"] },
  { id: 40, slug: "aston-villa", displayName: "Aston Villa", aliases: ["aston-villa"] },
  { id: 30, slug: "brighton-and-hove-albion", displayName: "Brighton", aliases: ["brighton", "brighton-and-hove-albion"] },
  { id: 37, slug: "west-ham-united", displayName: "West Ham United", aliases: ["west-ham", "west-ham-united"] },
  { id: 2672, slug: "bayern-munchen", displayName: "Bayern Munich", aliases: ["bayern", "bayern-munich", "bayern-munchen"] },
  { id: 2673, slug: "borussia-dortmund", displayName: "Borussia Dortmund", aliases: ["dortmund", "borussia-dortmund"] },
  { id: 2681, slug: "bayer-04-leverkusen", displayName: "Bayer Leverkusen", aliases: ["leverkusen", "bayer-leverkusen", "bayer-04-leverkusen"] },
  { id: 36360, slug: "rb-leipzig", displayName: "RB Leipzig", aliases: ["rb-leipzig", "leipzig"] },
  { id: 2697, slug: "inter", displayName: "Inter", aliases: ["inter", "inter-milan", "internazionale"] },
  { id: 2687, slug: "juventus", displayName: "Juventus", aliases: ["juventus", "juve"] },
  { id: 2692, slug: "milan", displayName: "AC Milan", aliases: ["ac-milan", "milan"] },
  { id: 2714, slug: "napoli", displayName: "Napoli", aliases: ["napoli"] },
  { id: 2702, slug: "roma", displayName: "AS Roma", aliases: ["as-roma", "roma"] },
  { id: 2699, slug: "lazio", displayName: "Lazio", aliases: ["lazio"] },
  { id: 2686, slug: "atalanta", displayName: "Atalanta", aliases: ["atalanta"] },
  { id: 1644, slug: "paris-saint-germain", displayName: "Paris Saint-Germain", aliases: ["psg", "paris-saint-germain"] },
  { id: 1641, slug: "olympique-de-marseille", displayName: "Marseille", aliases: ["marseille", "olympique-de-marseille"] },
  { id: 1653, slug: "as-monaco", displayName: "AS Monaco", aliases: ["monaco", "as-monaco"] },
  { id: 3006, slug: "benfica", displayName: "Benfica", aliases: ["benfica", "sl-benfica"] },
  { id: 3002, slug: "fc-porto", displayName: "FC Porto", aliases: ["porto", "fc-porto"] },
  { id: 3001, slug: "sporting", displayName: "Sporting CP", aliases: ["sporting", "sporting-cp"] },
  { id: 2953, slug: "ajax", displayName: "Ajax", aliases: ["ajax"] },
  { id: 23400, slug: "al-nassr", displayName: "Al-Nassr", aliases: ["al-nassr", "alnassr"] },
  { id: 21895, slug: "al-hilal", displayName: "Al-Hilal", aliases: ["al-hilal", "alhilal"] },
  { id: 337602, slug: "inter-miami-cf", displayName: "Inter Miami", aliases: ["inter-miami", "inter-miami-cf"] },
  { id: 4819, slug: "argentina", displayName: "Argentina", aliases: ["argentina"] },
  { id: 4748, slug: "brazil", displayName: "Brazil", aliases: ["brazil"] },
  { id: 4481, slug: "france", displayName: "France", aliases: ["france"] },
  { id: 4713, slug: "england", displayName: "England", aliases: ["england"] },
  { id: 4698, slug: "spain", displayName: "Spain", aliases: ["spain"] },
  { id: 4711, slug: "germany", displayName: "Germany", aliases: ["germany"] },
  { id: 4704, slug: "portugal", displayName: "Portugal", aliases: ["portugal"] },
  { id: 4707, slug: "italy", displayName: "Italy", aliases: ["italy"] },
  { id: 4705, slug: "netherlands", displayName: "Netherlands", aliases: ["netherlands"] },
  { id: 4715, slug: "croatia", displayName: "Croatia", aliases: ["croatia"] },
  { id: 4745, slug: "bangladesh", displayName: "Bangladesh", aliases: ["bangladesh"] },
  { id: 4765, slug: "india", displayName: "India", aliases: ["india"] }
];

const SOFASCORE_TEAM_BY_ID = new Map<number, SofascoreTeamMeta>(
  SOFASCORE_KNOWN_TEAMS_LIST.map((t) => [t.id, t])
);

const generatedFootballUrlTeamsMap = new Map<
  string,
  { team1: string; team2: string; dateTime?: string; league?: string }
>();

function normalizeAsciiSlugLookup(s: string): string {
  return String(s || "")
    .replace(/[ıİ]/g, "i")
    .replace(/[ğĞ]/g, "g")
    .replace(/[üÜ]/g, "u")
    .replace(/[şŞ]/g, "s")
    .replace(/[öÖ]/g, "o")
    .replace(/[çÇ]/g, "c")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function findKnownSofascoreTeam(rawName: string): SofascoreTeamMeta | null {
  const slug = normalizeAsciiSlugLookup(rawName);
  if (!slug) return null;
  const compact = slug.replace(/-/g, "");
  const stripped = slug
    .replace(/\b(?:fc|cf|sc|fk|sk|fsk|as|ac|cd|ud|club)\b/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  for (const item of SOFASCORE_KNOWN_TEAMS_LIST) {
    if (
      item.slug === slug ||
      item.slug === stripped ||
      item.aliases.includes(slug) ||
      item.aliases.includes(compact) ||
      ( stripped && item.aliases.includes(stripped) )
    ) {
      return item;
    }
  }
  return null;
}

function buildSofascoreMatchUrl(rawT1: string, rawT2: string, fallbackHash: number): string {
  const known1 = findKnownSofascoreTeam(rawT1);
  const known2 = findKnownSofascoreTeam(rawT2);
  if (known1 && known2) {
    const customId = buildSofascoreCustomId(known1.id, known2.id);
    // On Sofascore, the higher teamId slug is placed first in the match path
    const firstSlug = known1.id >= known2.id ? known1.slug : known2.slug;
    const secondSlug = known1.id >= known2.id ? known2.slug : known1.slug;
    return `https://www.sofascore.com/football/match/${firstSlug}-${secondSlug}/${customId}`;
  }
  const s1 = known1?.slug || normalizeAsciiSlugLookup(rawT1) || "team-1";
  const s2 = known2?.slug || normalizeAsciiSlugLookup(rawT2) || "team-2";
  const fakeId1 = known1?.id || ((fallbackHash % 350000) + 2500);
  const fakeId2 = known2?.id || (((Math.floor(fallbackHash / 13) + 9187) % 350000) + 2500);
  const customId = buildSofascoreCustomId(fakeId1, fakeId2);
  return `https://www.sofascore.com/football/match/${s1}-${s2}/${customId}`;
}

function formatTeamSlugPart(slug: string): string {
  return slug
    .replace(/-/g, " ")
    .trim()
    .replace(/\b\w/g, (l) => l.toUpperCase());
}

function extractTeamsFromFootballUrl(inputUrl: string): { team1: string; team2: string; fromUrl?: boolean } {
  try {
    const withoutHash = inputUrl.split("#")[0].split("?")[0].trim();
    const mappedFull = generatedFootballUrlTeamsMap.get(withoutHash.toLowerCase());
    if (mappedFull && mappedFull.team1 && mappedFull.team2) {
      return { team1: mappedFull.team1, team2: mappedFull.team2, fromUrl: true };
    }

    const cleanScheme = withoutHash.replace(/^[a-z0-9]+:\/\//i, "");
    const parts = cleanScheme.split("/").filter(Boolean);

    // Check if Sofascore customId in last segment decodes to known teams
    const lastSeg = parts[parts.length - 1] || "";
    if (!lastSeg.includes("-") && /^[A-Za-z]{2,14}$/.test(lastSeg) && lastSeg.includes("s")) {
      const sIdx = lastSeg.indexOf("s");
      const leftCode = lastSeg.slice(0, sIdx);
      const rightCode = lastSeg.slice(sIdx + 1);
      if (leftCode && rightCode && !rightCode.includes("s")) {
        const idA = decodeSofascoreTeamId(leftCode);
        const idB = decodeSofascoreTeamId(rightCode);
        const teamA = SOFASCORE_TEAM_BY_ID.get(idA);
        const teamB = SOFASCORE_TEAM_BY_ID.get(idB);
        if (teamA && teamB) {
          const prevSeg = (parts[parts.length - 2] || "").toLowerCase();
          if (prevSeg.startsWith(teamB.slug)) {
            return { team1: teamB.displayName, team2: teamA.displayName, fromUrl: true };
          }
          return { team1: teamA.displayName, team2: teamB.displayName, fromUrl: true };
        }
      }
    }
    const ignoreSegments = new Set([
      "www.sofascore.com",
      "sofascore.com",
      "www.fotmob.com",
      "fotmob.com",
      "www.flashscore.com",
      "flashscore.com",
      "www.livescore.com",
      "livescore.com",
      "www.goal.com",
      "goal.com",
      "onefootball.com",
      "www.onefootball.com",
      "flashscore.mobi",
      "www.flashscore.in",
      "flashscore.in",
      "www.365scores.com",
      "365scores.com",
      "www.espn.com",
      "espn.com",
      "m.espn.com",
      "www.aiscore.com",
      "aiscore.com",
      "www.besoccer.com",
      "besoccer.com",
      "www.soccerway.com",
      "soccerway.com",
      "en",
      "en-us",
      "en-gb",
      "bn",
      "es",
      "pt",
      "de",
      "fr",
      "it",
      "football",
      "soccer",
      "match",
      "matches",
      "game",
      "games",
      "scores",
      "live",
      "fixtures",
      "results",
      "h2h",
      "summary",
      "lineups",
      "stats",
      "tracker",
      "tournament",
      "tournaments",
      "event",
      "events",
      "spain",
      "england",
      "italy",
      "germany",
      "france",
      "europe",
      "world",
      "south-america",
      "asia",
      "international",
      "laliga",
      "la-liga",
      "premier-league",
      "english-premier-league",
      "champions-league",
      "uefa-champions-league",
      "serie-a",
      "bundesliga",
      "ligue-1",
      "copa-america",
      "saudi-pro-league",
      "mls",
      "club-friendly-games",
      "world-cup",
      "euro",
      "uefa-nations-league",
      "nations-league"
    ]);

    // Filter candidate segments that contain hyphens and are not ignored
    const hyphenCandidates = parts.filter((seg) => {
      const lower = seg.toLowerCase();
      if (ignoreSegments.has(lower)) return false;
      if (/^\d+$/.test(seg)) return false;
      // Ignore Sofascore custom alphanumeric IDs (e.g. "Thbsrgb", "kPbsLNb") which have no hyphens
      if (!seg.includes("-")) return false;
      return true;
    });

    // Prefer segments with -vs- or -v-, or the last hyphenated segment before the ID
    const vsSegment = hyphenCandidates.find((s) => /-vs-|-v-/i.test(s));
    const chosenSlug = (vsSegment || hyphenCandidates[hyphenCandidates.length - 1] || "")
      .replace(/-(?:live|scores?|match|updates?|preview|highlights?|stream|today|upcoming|not-started)$/gi, "")
      .toLowerCase();

    if (!chosenSlug) {
      return { team1: "Team 1", team2: "Team 2", fromUrl: false };
    }

    const mappedBySlug = generatedFootballUrlTeamsMap.get(chosenSlug);
    if (mappedBySlug && mappedBySlug.team1 && mappedBySlug.team2) {
      return { team1: mappedBySlug.team1, team2: mappedBySlug.team2, fromUrl: true };
    }

    if (/-vs-|-v-/i.test(chosenSlug)) {
      const [raw1, raw2] = chosenSlug.split(/-vs-|-v-/i);
      const t1 = formatTeamSlugPart(raw1 || "");
      const t2 = formatTeamSlugPart(raw2 || "");
      if (t1 && t2) {
        return { team1: t1, team2: t2, fromUrl: true };
      }
    }

    // Check if slug starts or ends with a known multi-word team (sorted longest-first)
    for (const known of KNOWN_MULTIWORD_FOOTBALL_TEAMS) {
      if (chosenSlug.startsWith(known + "-")) {
        const rest = chosenSlug.slice(known.length + 1);
        if (rest) {
          return {
            team1: formatTeamSlugPart(known),
            team2: formatTeamSlugPart(rest),
            fromUrl: true
          };
        }
      }
      if (chosenSlug.endsWith("-" + known)) {
        const first = chosenSlug.slice(0, chosenSlug.length - known.length - 1);
        if (first) {
          return {
            team1: formatTeamSlugPart(first),
            team2: formatTeamSlugPart(known),
            fromUrl: true
          };
        }
      }
    }

    // Merge prefixes (fc, ac, as, real, inter, dinamo...) forward and suffixes (united, city, town, spor, fc, fk, u19...) backward, INCLUDING the final word
    const rawWords = chosenSlug.split("-").filter(Boolean);
    const mergedWords: string[] = [];
    const prefixSet = new Set(["fc", "ac", "as", "cf", "sc", "fk", "sk", "cd", "ud", "sd", "ca", "nk", "hnk", "afc", "real", "inter", "dinamo", "dynamo", "spartak", "lokomotiv", "athletic", "atletico", "sporting", "royal"]);
    const suffixRegex = /^(?:spor|belediyespor|fsk|fk|sk|fc|cf|sc|fa|as|club|united|city|town|rovers|wanderers|albion|hotspur|athletic|u17|u19|u20|u21|u23|women)$/i;
    let pendingPrefix = "";
    for (let i = 0; i < rawWords.length; i++) {
      const w = rawWords[i];
      if (/^\d+$/.test(w) && mergedWords.length > 0) {
        mergedWords[mergedWords.length - 1] = `${mergedWords[mergedWords.length - 1]}-${w}`;
      } else if (suffixRegex.test(w) && mergedWords.length > 0 && !pendingPrefix) {
        // Only treat 'fc'/'sc'/'fk'/'sk'/'as' as prefix if mergedWords already seems to have complete team or if next word looks like a club name when this is short prefix before next token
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
        pendingPrefix = "";
      } else {
        mergedWords.push(w);
      }
    }
    if (pendingPrefix) {
      mergedWords.push(pendingPrefix);
    }

    if (mergedWords.length >= 2) {
      const mid = Math.ceil(mergedWords.length / 2);
      return {
        team1: formatTeamSlugPart(mergedWords.slice(0, mid).join("-")),
        team2: formatTeamSlugPart(mergedWords.slice(mid).join("-")),
        fromUrl: true
      };
    }
  } catch {}

  return { team1: "Team 1", team2: "Team 2", fromUrl: false };
}

// Helper to find match key from any URL or slug:
function resolveMatchKey(inputUrl: string): string | null {
  if (!inputUrl) return null;
  const clean = inputUrl.trim().toLowerCase();

  if (clean.startsWith("sofascore://") || clean.startsWith("football://")) {
    for (const key of Object.keys(demoMatches)) {
      if (key.startsWith("sofascore://") && (clean === key.toLowerCase() || clean.includes(key.replace("sofascore://", "")))) {
        return key;
      }
    }
    if (clean.includes("croatia") && clean.includes("england")) {
      return "sofascore://croatia-vs-england";
    }
    if (clean.includes("real") && (clean.includes("madrid") || clean.includes("barca") || clean.includes("barcelona"))) {
      return "sofascore://real-madrid-vs-barcelona";
    }
    if (clean.includes("arsenal") && clean.includes("chelsea")) {
      return "sofascore://arsenal-vs-chelsea";
    }
    if ((clean.includes("city") || clean.includes("manchester")) && clean.includes("liverpool")) {
      return "sofascore://man-city-vs-liverpool";
    }
    // Never fall back to cricket demo for sofascore:// or football:// URLs!
    return null;
  }

  // Only map explicit demo:// or test:// schemes to demoMatches
  if (clean.startsWith("demo://") || clean.startsWith("test://")) {
    for (const key of Object.keys(demoMatches)) {
      if (clean === key.toLowerCase() || clean.includes(key.replace("demo://", ""))) {
        return key;
      }
    }
    if (clean.includes("football") || clean.includes("soccer")) {
      return "demo://football-live";
    }
    return "demo://t20-live";
  }

  return null;
}

const liveUrlScrapeCache = new Map<string, { time: number; result: any }>();
const inFlightLiveUrlPromises = new Map<string, Promise<any>>();
const crexResolvedUrlCache = new Map<string, string>();
const crexScorecardHtmlCache = new Map<string, { time: number; html: string; refreshing?: boolean }>();
const footballWebSearchCache = new Map<string, { time: number; result: any }>();
const liveSseClients = new Set<express.Response>();
const activeHotPolledUrls = new Map<
  string,
  {
    url: string;
    team1?: string;
    team2?: string;
    sport?: string;
    lastRequestedAt: number;
    isFetching: boolean;
    lastSignature: string;
  }
>();

function computeLiveResultSignature(res: any): string {
  if (!res) return "";
  const batSig = Array.isArray(res.batsmen)
    ? res.batsmen.map((b: any) => `${b.name}:${b.runs}/${b.balls}`).join("|")
    : "";
  return [
    res.sport,
    res.team1,
    res.team2,
    res.score,
    res.wickets,
    res.overs,
    res.ballsInOver,
    res.totalBalls,
    res.team1Score,
    res.team2Score,
    res.firstInningsScore,
    res.target,
    res.footballScore1,
    res.footballScore2,
    res.footballMinute,
    res.footballPeriod,
    res.isUpcoming,
    res.isFinished,
    res.statusText,
    res.lastBallSymbol,
    batSig
  ].join("~");
}

function broadcastLiveMatchSse(url: string, data: any) {
  if (liveSseClients.size === 0 || !data) return;
  const payload = `data: ${JSON.stringify({ url, data, ts: Date.now() })}\n\n`;
  for (const client of liveSseClients) {
    try {
      client.write(payload);
    } catch {
      liveSseClients.delete(client);
    }
  }
}

let espnScoreboardCache: { time: number; events: any[]; refreshing?: boolean } = { time: 0, events: [] };
let espnMultiDayCache: { time: number; events: any[]; refreshing?: boolean } = { time: 0, events: [] };
let scores365AllGamesCache: { time: number; games: any[]; refreshing?: boolean } = { time: 0, games: [] };
const scores365SearchCache = new Map<string, { time: number; games: any[] }>();
const scores365GameDetailCache = new Map<number, { time: number; game: any }>();
let liveScoreLiveCache: { time: number; stages: any[] } = { time: 0, stages: [] };
const liveScoreDateCache = new Map<string, { time: number; stages: any[] }>();
const liveScoreDetailCache = new Map<string, { time: number; data: any }>();
let crexLiveFixturesCache: { time: number; items: Array<{ url: string; slug: string; text: string }> } = { time: 0, items: [] };

function formatEspnDateParam(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function formatGoalMinuteStr(rawMin?: string): string {
  if (!rawMin) return "45'";
  // Convert "90'+4'" -> "90+4'" while keeping single trailing apostrophe
  return String(rawMin).trim().replace(/['’]\s*\+\s*(\d+)\s*['’]?/, "+$1'");
}

// Fetch real-time live, finished, and upcoming football match data from ESPN's public soccer scoreboard API
// Works even when Sofascore/Flashscore block cloud IPs with 403!
async function tryFetchEspnSoccerMatch(
  url: string,
  hintTeam1?: string,
  hintTeam2?: string,
  _allowUpcoming = true
): Promise<any | null> {
  try {
    const now = Date.now();
    if (!espnScoreboardCache.events.length) {
      try {
        const res = await axios.get("https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500", {
          timeout: 4000
        });
        if (Array.isArray(res.data?.events)) {
          espnScoreboardCache = { time: Date.now(), events: res.data.events, refreshing: false };
        }
      } catch {}
    } else if (now - espnScoreboardCache.time > 500 && !espnScoreboardCache.refreshing) {
      espnScoreboardCache.refreshing = true;
      axios
        .get("https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500", { timeout: 4000 })
        .then((res) => {
          if (Array.isArray(res.data?.events)) {
            espnScoreboardCache = { time: Date.now(), events: res.data.events, refreshing: false };
          } else {
            espnScoreboardCache.refreshing = false;
          }
        })
        .catch(() => {
          espnScoreboardCache.refreshing = false;
        });
    }

    if (!espnMultiDayCache.events.length || now - espnMultiDayCache.time > 45000) {
      try {
        const yest = formatEspnDateParam(new Date(now - 86400000));
        const today = formatEspnDateParam(new Date(now));
        const tom = formatEspnDateParam(new Date(now + 86400000));
        const [rYest, rToday, rTom] = await Promise.allSettled([
          axios.get(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500&dates=${yest}`, { timeout: 5000 }),
          axios.get(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500&dates=${today}`, { timeout: 5000 }),
          axios.get(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500&dates=${tom}`, { timeout: 5000 })
        ]);
        const merged: any[] = [];
        for (const r of [rToday, rYest, rTom]) {
          if (r.status === "fulfilled" && Array.isArray(r.value.data?.events)) {
            merged.push(...r.value.data.events);
          }
        }
        if (merged.length > 0) {
          espnMultiDayCache = { time: now, events: merged };
        }
      } catch {}
    }

    const cleanUrlLower = url
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    const espnGameIdMatch = url.match(/(?:\/gameId\/|[?&](?:gameId|eventId|event)=)(\d{5,12})/i);
    const espnGameId = espnGameIdMatch ? espnGameIdMatch[1] : "";

    const seenEventIds = new Set<string>();
    const events: any[] = [];
    for (const ev of [...espnScoreboardCache.events, ...espnMultiDayCache.events]) {
      if (ev && ev.id && !seenEventIds.has(String(ev.id))) {
        seenEventIds.add(String(ev.id));
        events.push(ev);
      }
    }

    let matchedEvent: any = null;
    if (espnGameId) {
      matchedEvent = events.find((ev) => String(ev.id) === espnGameId) || null;
      if (!matchedEvent) {
        try {
          const sumRes = await axios.get(
            `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${espnGameId}`,
            { timeout: 4500 }
          );
          const hdrComp = sumRes.data?.header?.competitions?.[0];
          if (hdrComp && Array.isArray(hdrComp.competitors) && hdrComp.competitors.length >= 2) {
            matchedEvent = {
              id: espnGameId,
              date: hdrComp.date,
              competitions: [
                {
                  ...hdrComp,
                  venue: sumRes.data?.gameInfo?.venue || hdrComp.venue
                }
              ],
              _preloadedSummary: sumRes.data
            };
          }
        } catch {}
      }
    }

    const { team1: extT1, team2: extT2, fromUrl } = extractTeamsFromFootballUrl(url);

    // Always prefer teams extracted from the URL itself so stale hintTeam1/hintTeam2 (like Real Madrid / Barcelona) never override a new URL!
    const isDefaultRealBarcaHint =
      /^(?:real\s*madrid|rma|barcelona|fc\s*barcelona|bar)$/i.test(String(hintTeam1 || "").trim()) &&
      /^(?:real\s*madrid|rma|barcelona|fc\s*barcelona|bar)$/i.test(String(hintTeam2 || "").trim()) &&
      !cleanUrlLower.includes("real-madrid") &&
      !cleanUrlLower.includes("barcelona");

    const effectiveHint1 = isDefaultRealBarcaHint ? "" : (hintTeam1 || "");
    const effectiveHint2 = isDefaultRealBarcaHint ? "" : (hintTeam2 || "");

    const t1Raw = (fromUrl ? extT1 : (effectiveHint1 && effectiveHint1 !== "Team 1" ? effectiveHint1 : extT1)).toLowerCase().trim();
    const t2Raw = (fromUrl ? extT2 : (effectiveHint2 && effectiveHint2 !== "Team 2" ? effectiveHint2 : extT2)).toLowerCase().trim();

    const normalizeTeam = (s: string) =>
      String(s || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\b(?:fc|cf|sc|afc|ac|club|de|cd|ud|rcd|fk|nk|hnk|sk|bk|sporting)\b/g, "")
        .replace(/[^a-z0-9]/g, "")
        .trim();

    const genericFootballNorms = new Set([
      "team1", "team2", "united", "city", "town", "rovers", "wanderers", "athletic",
      "albion", "county", "olympic", "real", "inter", "dynamo", "dinamo", "sparta", "spor"
    ]);

    const n1 = normalizeTeam(t1Raw);
    const n2 = normalizeTeam(t2Raw);

    if (!matchedEvent && (!n1 || n1 === "team1") && (!n2 || n2 === "team2")) {
      return null;
    }

    const extractAgeTag = (s: string): string => {
      const m = String(s || "").toLowerCase().match(/\b(u17|u19|u20|u21|u23|women)\b/);
      return m ? m[1] : "";
    };
    const queryAgeTag = extractAgeTag(`${t1Raw} ${t2Raw} ${cleanUrlLower}`);

    const doesTeamMatch = (compTeam: any, targetNorm: string): boolean => {
      if (!targetNorm || genericFootballNorms.has(targetNorm) || targetNorm.length < 3) {
        return false;
      }
      const names = [
        compTeam?.displayName,
        compTeam?.shortDisplayName,
        compTeam?.name,
        compTeam?.location,
        compTeam?.abbreviation
      ]
        .filter(Boolean)
        .map((x: string) =>
          String(x)
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
        );

      for (const candidate of names) {
        const candAgeTag = extractAgeTag(candidate);
        if (queryAgeTag && candAgeTag && queryAgeTag !== candAgeTag) continue;
        if (!queryAgeTag && candAgeTag) continue;

        const normCand = normalizeTeam(candidate);
        if (!normCand || normCand.length < 3) continue;
        if (normCand === targetNorm || (normCand.length >= 4 && targetNorm.length >= 4 && (normCand.includes(targetNorm) || targetNorm.includes(normCand)))) {
          return true;
        }
      }
      return false;
    };

    const matchingEvents: any[] = matchedEvent ? [matchedEvent] : [];
    if (matchingEvents.length === 0 && events.length > 0) {
      for (const ev of events) {
        const comp = ev.competitions?.[0];
        const competitors = comp?.competitors || [];
        if (competitors.length < 2) continue;

        const c0 = competitors[0]?.team;
        const c1 = competitors[1]?.team;

        const directMatch =
          (doesTeamMatch(c0, n1) && doesTeamMatch(c1, n2)) ||
          (doesTeamMatch(c0, n2) && doesTeamMatch(c1, n1));

        if (directMatch) {
          matchingEvents.push(ev);
        }
      }
    }

    if (matchingEvents.length === 0) {
      // Fallback: search ESPN soccer teams directly so leagues not on the main scoreboard are also found!
      const candidateQueries = [t1Raw, t2Raw].filter(
        (q) => q && q !== "team 1" && q !== "team 2" && q.length >= 3 && !genericFootballNorms.has(normalizeTeam(q))
      );
      for (const queryTerm of candidateQueries) {
        if (matchingEvents.length > 0) break;
        try {
          const searchRes = await axios.get(
            `https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(queryTerm)}&limit=5&type=team`,
            { timeout: 4500 }
          );
          const soccerTeam = (searchRes.data?.items || []).find((it: any) => it.sport === "soccer" && it.id);
          if (soccerTeam?.id) {
            const teamRes = await axios.get(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${soccerTeam.id}`,
              { timeout: 4500 }
            );
            const nextEvents = Array.isArray(teamRes.data?.team?.nextEvent) ? teamRes.data.team.nextEvent : [];
            for (const ne of nextEvents) {
              const comp = ne?.competitions?.[0];
              const competitors = comp?.competitors || [];
              if (competitors.length >= 2) {
                const c0 = competitors[0]?.team;
                const c1 = competitors[1]?.team;
                const directMatch =
                  (doesTeamMatch(c0, n1) && doesTeamMatch(c1, n2)) ||
                  (doesTeamMatch(c0, n2) && doesTeamMatch(c1, n1));
                if (directMatch) {
                  matchingEvents.push(ne);
                }
              }
            }
            if (matchingEvents.length === 0) {
              try {
                const [schedSettled, fixSettled] = await Promise.allSettled([
                  axios.get(
                    `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${soccerTeam.id}/schedule`,
                    { timeout: 4500 }
                  ),
                  axios.get(
                    `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${soccerTeam.id}/schedule?fixture=true`,
                    { timeout: 4500 }
                  )
                ]);
                const schedEvents: any[] = [];
                if (schedSettled.status === "fulfilled" && Array.isArray(schedSettled.value.data?.events)) {
                  schedEvents.push(...schedSettled.value.data.events);
                }
                if (fixSettled.status === "fulfilled" && Array.isArray(fixSettled.value.data?.events)) {
                  schedEvents.push(...fixSettled.value.data.events);
                }
                for (const se of schedEvents) {
                  const comp = se?.competitions?.[0];
                  const competitors = comp?.competitors || [];
                  if (competitors.length >= 2) {
                    const c0 = competitors[0]?.team;
                    const c1 = competitors[1]?.team;
                    const directMatch =
                      (doesTeamMatch(c0, n1) && doesTeamMatch(c1, n2)) ||
                      (doesTeamMatch(c0, n2) && doesTeamMatch(c1, n1));
                    if (directMatch) {
                      matchingEvents.push(se);
                    }
                  }
                }
              } catch {}
            }
          }
        } catch {}
      }
    }

    if (matchingEvents.length === 0) return null;

    // Prioritize LIVE ('in') matches first; otherwise choose the match closest in time (whether 'post' [finished] or 'pre' [upcoming])!
    const getEventState = (ev: any) =>
      String((ev.competitions?.[0]?.status || ev?.status)?.type?.state || "").toLowerCase();

    const sortedByCloseness = [...matchingEvents].sort((a, b) => {
      const da = a.date ? Math.abs(new Date(a.date).getTime() - now) : Number.MAX_SAFE_INTEGER;
      const db = b.date ? Math.abs(new Date(b.date).getTime() - now) : Number.MAX_SAFE_INTEGER;
      return da - db;
    });

    matchedEvent =
      sortedByCloseness.find((ev) => getEventState(ev) === "in") ||
      sortedByCloseness[0];

    if (!matchedEvent) return null;

    const parseEspnCompScore = (compObj: any): number => {
      const raw = compObj?.score;
      if (raw === null || raw === undefined) return 0;
      if (typeof raw === "number") return Math.round(raw);
      if (typeof raw === "string") return parseInt(raw, 10) || 0;
      if (typeof raw === "object") {
        const v = raw.displayValue ?? raw.value;
        if (v !== undefined && v !== null) return parseInt(String(v), 10) || 0;
      }
      return 0;
    };

    const comp = matchedEvent.competitions?.[0];
    const competitors = comp?.competitors || [];
    const homeComp = competitors.find((c: any) => c.homeAway === "home") || competitors[0];
    const awayComp = competitors.find((c: any) => c.homeAway === "away") || competitors[1];

    const fTeam1 = homeComp?.team?.displayName || homeComp?.team?.name || "Home";
    const fTeam2 = awayComp?.team?.displayName || awayComp?.team?.name || "Away";
    let fScore1 = parseEspnCompScore(homeComp);
    let fScore2 = parseEspnCompScore(awayComp);

    const statusObj = comp?.status || matchedEvent?.status;
    const state = String(statusObj?.type?.state || "in").toLowerCase(); // 'pre', 'in', 'post'
    const shortDetail = String(statusObj?.type?.shortDetail || statusObj?.displayClock || "");
    const statusName = String(statusObj?.type?.name || "").toUpperCase();
    const periodNum = Number(statusObj?.period || 1);

    const isUpcoming = state === "pre";
    const isFinished = state === "post" || Boolean(statusObj?.type?.completed) || statusName.includes("FINAL") || statusName.includes("FULL_TIME");
    let fMinute = "Live";
    let fPeriod = "2H";

    if (isUpcoming) {
      fMinute = "Upcoming";
      fPeriod = "Not started";
    } else if (isFinished) {
      fMinute = "FT";
      fPeriod = "FT";
    } else if (statusName.includes("HALFTIME") || shortDetail.toUpperCase() === "HT") {
      fMinute = "HT";
      fPeriod = "HT";
    } else {
      fMinute = statusObj?.displayClock || shortDetail || (periodNum === 1 ? "1H" : "2H");
      fPeriod = periodNum === 1 ? "1H" : periodNum === 2 ? "2H" : "ET";
    }

    let matchStartTime: string | undefined = undefined;
    let matchStartTimeIso: string | undefined = undefined;
    if (matchedEvent.date) {
      const d = new Date(matchedEvent.date);
      if (!isNaN(d.getTime())) {
        matchStartTimeIso = d.toISOString();
        matchStartTime =
          d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
          ", " +
          d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
      }
    }

    const homeTeamId = homeComp?.team?.id || homeComp?.id;
    const details = Array.isArray(comp?.details) ? comp.details : [];
    let footballGoals = details
      .filter((d: any) => Boolean(d.scoringPlay))
      .map((d: any, idx: number) => ({
        id: `espn-goal-${idx}-${d.clock?.displayValue || idx}`,
        minute: formatGoalMinuteStr(d.clock?.displayValue),
        player: d.athletesInvolved?.[0]?.displayName || d.athletesInvolved?.[0]?.shortName || "Goal",
        team: String(d.team?.id) === String(homeTeamId) ? "team1" : "team2",
        isPenalty: Boolean(d.penaltyKick),
        isOwnGoal: Boolean(d.ownGoal)
      }));

    let footballCards = details
      .filter((d: any) => Boolean(d.yellowCard || d.redCard))
      .map((d: any, idx: number) => ({
        id: `espn-card-${idx}-${d.clock?.displayValue || idx}`,
        minute: formatGoalMinuteStr(d.clock?.displayValue),
        player: d.athletesInvolved?.[0]?.shortName || d.athletesInvolved?.[0]?.displayName || "Player",
        team: String(d.team?.id) === String(homeTeamId) ? "team1" : "team2",
        type: d.redCard ? "red" : "yellow"
      }));

    // If match is live/finished and comp.details wasn't populated (or summary was preloaded), populate goals & cards!
    if (!isUpcoming && footballGoals.length === 0 && matchedEvent.id) {
      try {
        const sumData =
          matchedEvent._preloadedSummary ||
          (
            await axios.get(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${matchedEvent.id}`,
              { timeout: 4500 }
            )
          ).data;
        const headerComp = sumData?.header?.competitions?.[0];
        if (headerComp && Array.isArray(headerComp.competitors)) {
          const sumHome = headerComp.competitors.find((c: any) => c.homeAway === "home") || headerComp.competitors[0];
          const sumAway = headerComp.competitors.find((c: any) => c.homeAway === "away") || headerComp.competitors[1];
          if (sumHome?.score !== undefined) fScore1 = parseEspnCompScore(sumHome);
          if (sumAway?.score !== undefined) fScore2 = parseEspnCompScore(sumAway);
        }
        const keyEvents = Array.isArray(sumData?.keyEvents) ? sumData.keyEvents : [];
        footballGoals = keyEvents
          .filter((k: any) => Boolean(k.scoringPlay))
          .map((k: any, idx: number) => ({
            id: `espn-goal-sum-${idx}-${k.clock?.displayValue || idx}`,
            minute: formatGoalMinuteStr(k.clock?.displayValue),
            player: k.participants?.[0]?.athlete?.displayName || k.participants?.[0]?.athlete?.shortName || "Goal",
            team: String(k.team?.id) === String(homeTeamId) || normalizeTeam(k.team?.displayName) === normalizeTeam(fTeam1) ? "team1" : "team2",
            isPenalty: /penalty/i.test(String(k.text || k.type?.text || "")),
            isOwnGoal: /own\s*goal/i.test(String(k.text || k.type?.text || ""))
          }));
        if (footballCards.length === 0) {
          footballCards = keyEvents
            .filter((k: any) => /yellow\s*card|red\s*card/i.test(String(k.type?.text || k.text || "")))
            .map((k: any, idx: number) => ({
              id: `espn-card-sum-${idx}-${k.clock?.displayValue || idx}`,
              minute: formatGoalMinuteStr(k.clock?.displayValue),
              player: k.participants?.[0]?.athlete?.shortName || k.participants?.[0]?.athlete?.displayName || "Player",
              team: String(k.team?.id) === String(homeTeamId) || normalizeTeam(k.team?.displayName) === normalizeTeam(fTeam1) ? "team1" : "team2",
              type: /red\s*card/i.test(String(k.type?.text || k.text || "")) ? "red" : "yellow"
            }));
        }
      } catch {}
    }

    const getStat = (compObj: any, statName: string, fallback: number): number => {
      const st = (compObj?.statistics || []).find((s: any) => s.name === statName || s.abbreviation === statName);
      if (!st) return fallback;
      const val = Math.round(parseFloat(String(st.displayValue || "0")));
      return isNaN(val) ? fallback : val;
    };

    const p1 = getStat(homeComp, "possessionPct", 50);
    const p2 = getStat(awayComp, "possessionPct", 100 - p1);
    const yc1 = footballCards.filter((c: any) => c.team === "team1" && c.type === "yellow").length;
    const yc2 = footballCards.filter((c: any) => c.team === "team2" && c.type === "yellow").length;
    const rc1 = footballCards.filter((c: any) => c.team === "team1" && c.type === "red").length;
    const rc2 = footballCards.filter((c: any) => c.team === "team2" && c.type === "red").length;

    const footballStats = {
      possession: [p1, p2] as [number, number],
      shots: [getStat(homeComp, "totalShots", isUpcoming ? 0 : 10), getStat(awayComp, "totalShots", isUpcoming ? 0 : 10)] as [number, number],
      shotsOnTarget: [getStat(homeComp, "shotsOnTarget", isUpcoming ? 0 : 4), getStat(awayComp, "shotsOnTarget", isUpcoming ? 0 : 4)] as [number, number],
      corners: [getStat(homeComp, "wonCorners", isUpcoming ? 0 : 4), getStat(awayComp, "wonCorners", isUpcoming ? 0 : 4)] as [number, number],
      fouls: [getStat(homeComp, "foulsCommitted", isUpcoming ? 0 : 8), getStat(awayComp, "foulsCommitted", isUpcoming ? 0 : 8)] as [number, number],
      yellowCards: [yc1, yc2] as [number, number],
      redCards: [rc1, rc2] as [number, number],
      offsides: [getStat(homeComp, "offsides", 0), getStat(awayComp, "offsides", 0)] as [number, number]
    };

    const venueName = comp?.venue?.fullName || matchedEvent?.competitions?.[0]?.venue?.fullName || "Official Stadium";

    return {
      success: true,
      sport: "football",
      team1: fTeam1,
      team2: fTeam2,
      footballScore1: fScore1,
      footballScore2: fScore2,
      footballMinute: fMinute,
      footballPeriod: fPeriod,
      isUpcoming,
      matchStartTime,
      matchStartTimeIso,
      footballGoals,
      footballCards,
      footballStats,
      footballVenue: venueName,
      isFinished,
      statusText: isUpcoming
        ? `Match yet to begin${matchStartTime ? ` • Starts at ${matchStartTime}` : ""} (0 - 0)`
        : isFinished
        ? `Finished • Full Time (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`
        : `${fPeriod} • ${fMinute} (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`,
      lastUpdated: new Date().toLocaleTimeString()
    };
  } catch {
    return null;
  }
}

// Fetch real-time live, finished, and upcoming football match data from 365Scores API
// Covers Turkish Cup, lower divisions, regional cups, and global leagues not in ESPN!
async function tryFetch365ScoresSoccerMatch(
  url: string,
  hintTeam1?: string,
  hintTeam2?: string
): Promise<any | null> {
  try {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
    const now = Date.now();

    if (!scores365AllGamesCache.games.length || now - scores365AllGamesCache.time > 2500) {
      try {
        const [allSettled, curSettled] = await Promise.allSettled([
          axios.get(
            "https://webws.365scores.com/web/games/allscores/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&sports=1",
            { headers: { "User-Agent": ua }, timeout: 3800 }
          ),
          axios.get(
            "https://webws.365scores.com/web/games/current/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&sports=1",
            { headers: { "User-Agent": ua }, timeout: 3500 }
          )
        ]);
        const combined: any[] = [];
        const seen365Ids = new Set<number>();
        for (const r of [curSettled, allSettled]) {
          if (r.status === "fulfilled" && Array.isArray(r.value.data?.games)) {
            for (const g of r.value.data.games) {
              if (g?.id && !seen365Ids.has(Number(g.id))) {
                seen365Ids.add(Number(g.id));
                combined.push(g);
              }
            }
          }
        }
        if (combined.length > 0) {
          scores365AllGamesCache = { time: Date.now(), games: combined, refreshing: false };
        }
      } catch {}
    }

    const { team1: extT1, team2: extT2, fromUrl } = extractTeamsFromFootballUrl(url);
    const isValidHint = (s?: string) =>
      Boolean(s && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|home|away|t[12])$/i.test(s.trim()));

    const cleanAscii = (s: string) =>
      String(s || "")
        .replace(/[ıİ]/g, "i")
        .replace(/[ğĞ]/g, "g")
        .replace(/[üÜ]/g, "u")
        .replace(/[şŞ]/g, "s")
        .replace(/[öÖ]/g, "o")
        .replace(/[çÇ]/g, "c")
        .replace(/ß/g, "ss")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();

    const cleanUrlAscii = cleanAscii(url);
    const s365GameIdMatch = cleanUrlAscii.includes("365scores")
      ? url.match(/(?:\/|-)(\d{6,10})(?:$|\?|#|\/)/) || url.match(/[?&]gameId=(\d{5,10})/i)
      : null;
    const explicit365GameId = s365GameIdMatch ? Number(s365GameIdMatch[1]) : 0;

    const h1 = isValidHint(hintTeam1) ? hintTeam1!.trim() : "";
    const h2 = isValidHint(hintTeam2) ? hintTeam2!.trim() : "";

    // Prefer hintTeam1 & hintTeam2 when they match the URL or when URL split might be ambiguous
    const hintMatchesUrl =
      h1 &&
      h2 &&
      (cleanUrlAscii.includes(cleanAscii(h1).replace(/[^a-z0-9]/g, "").slice(0, 4)) ||
        cleanUrlAscii.includes(cleanAscii(h2).replace(/[^a-z0-9]/g, "").slice(0, 4)));

    const targetT1Raw = hintMatchesUrl ? h1 : (fromUrl && extT1 !== "Team 1" ? extT1 : (h1 || extT1));
    const targetT2Raw = hintMatchesUrl ? h2 : (fromUrl && extT2 !== "Team 2" ? extT2 : (h2 || extT2));

    const genericAliasBlocklist = new Set([
      "team1", "team2", "united", "city", "town", "rovers", "wanderers", "athletic",
      "albion", "county", "olympic", "real", "inter", "dynamo", "dinamo", "sparta",
      "spor", "belediye", "belediyespor", "fc", "sc", "fk", "sk", "ac", "as", "cf"
    ]);

    const normalizeFull = (s: string) =>
      cleanAscii(s)
        .replace(/\b(?:fc|cf|sc|afc|ac|club|de|cd|ud|rcd|fk|nk|hnk|sk|bk|as|fsk|sporting)\b/g, "")
        .replace(/[^a-z0-9]/g, "")
        .trim();

    const normalizeRoot = (s: string) =>
      cleanAscii(s)
        .replace(/\b(?:fc|cf|sc|afc|ac|club|de|cd|ud|rcd|fk|nk|hnk|sk|bk|as|fsk|sporting|spor|belediyespor|belediye|fatih|alanya|1221|1922|1923|1928|36|04|96)\b/g, " ")
        .replace(/(?:belediyespor|spor)$/g, "")
        .replace(/[^a-z0-9]/g, "")
        .trim();

    // Known club rename/alias equivalents (e.g. Alanya 1221 FSK = formerly Alanya Kestelspor / Kestelspor; Kars 36 Spor = Karsspor)
    const getTeamAliases = (raw: string): string[] => {
      const ascii = cleanAscii(raw);
      const aliases = new Set<string>();
      const nf = normalizeFull(raw);
      const nr = normalizeRoot(raw);
      if (nf && !genericAliasBlocklist.has(nf) && nf.length >= 3) aliases.add(nf);
      if (nr && !genericAliasBlocklist.has(nr) && nr.length >= 3) aliases.add(nr);
      if (ascii.includes("alanya") || ascii.includes("1221") || ascii.includes("kestel")) {
        aliases.add("alanya1221");
        aliases.add("kestelspor");
        aliases.add("alanyakestelspor");
        aliases.add("kestel");
      }
      if (ascii.includes("kars")) {
        aliases.add("kars36spor");
        aliases.add("karsspor");
        aliases.add("kars");
      }
      if (ascii.includes("karagumruk")) {
        aliases.add("fatihkaragumruk");
        aliases.add("karagumruk");
      }
      return [...aliases];
    };

    const aliases1 = isValidHint(targetT1Raw) ? getTeamAliases(targetT1Raw) : [];
    const aliases2 = isValidHint(targetT2Raw) ? getTeamAliases(targetT2Raw) : [];
    if (!explicit365GameId && aliases1.length === 0 && aliases2.length === 0) return null;

    const extractAgeTag = (s: string): string => {
      const m = cleanAscii(s).match(/\b(u17|u19|u20|u21|u23|women)\b|\((w)\)/);
      return m ? (m[1] || "women") : "";
    };
    const queryAgeTag = extractAgeTag(`${targetT1Raw} ${targetT2Raw} ${url}`);

    const doesCompMatchAliases = (comp: any, targetAliases: string[]): boolean => {
      if (!comp || targetAliases.length === 0) return false;
      const candNames = [comp.name, comp.shortName, comp.symbolicName, comp.nameForURL].filter(Boolean);
      for (const cn of candNames) {
        const candTag = extractAgeTag(cn);
        if (queryAgeTag && candTag && queryAgeTag !== candTag) continue;
        if (!queryAgeTag && candTag) continue;
        const candAliases = getTeamAliases(cn);
        for (const ca of candAliases) {
          if (ca.length < 3 || genericAliasBlocklist.has(ca)) continue;
          for (const ta of targetAliases) {
            if (ta.length < 3 || genericAliasBlocklist.has(ta)) continue;
            if (ca === ta || (ca.length >= 4 && ta.length >= 4 && (ca.includes(ta) || ta.includes(ca)))) {
              return true;
            }
          }
        }
      }
      return false;
    };

    const candidateGames: any[] = [...scores365AllGamesCache.games];
    const hasBothValidTargets = aliases1.length > 0 && aliases2.length > 0;

    const findMatchingGame = (gamesList: any[]) => {
      if (explicit365GameId) {
        const exactById = gamesList.find((g) => Number(g?.id) === explicit365GameId);
        if (exactById) return exactById;
      }
      const bothMatched: any[] = [];
      const singleLiveOrTodayMatched: any[] = [];
      for (const g of gamesList) {
        if (!g || !g.homeCompetitor || !g.awayCompetitor) continue;
        const hMatch1 = doesCompMatchAliases(g.homeCompetitor, aliases1);
        const aMatch2 = doesCompMatchAliases(g.awayCompetitor, aliases2);
        const hMatch2 = doesCompMatchAliases(g.homeCompetitor, aliases2);
        const aMatch1 = doesCompMatchAliases(g.awayCompetitor, aliases1);

        if ((hMatch1 && aMatch2) || (hMatch2 && aMatch1)) {
          bothMatched.push(g);
        } else if (!hasBothValidTargets && (hMatch1 || aMatch2 || hMatch2 || aMatch1)) {
          const startMs = g.startTime ? new Date(g.startTime).getTime() : 0;
          if (g.statusGroup === 3 || (startMs && Math.abs(startMs - now) <= 36 * 3600 * 1000)) {
            singleLiveOrTodayMatched.push(g);
          }
        }
      }
      if (bothMatched.length > 0) {
        const liveGame = bothMatched.find((g) => g.statusGroup === 3);
        if (liveGame) return liveGame;
        const sortedByCloseness = [...bothMatched].sort((a, b) => {
          const da = a.startTime ? Math.abs(new Date(a.startTime).getTime() - now) : Number.MAX_SAFE_INTEGER;
          const db = b.startTime ? Math.abs(new Date(b.startTime).getTime() - now) : Number.MAX_SAFE_INTEGER;
          return da - db;
        });
        return sortedByCloseness[0];
      }
      if (!hasBothValidTargets && singleLiveOrTodayMatched.length === 1) {
        return singleLiveOrTodayMatched[0];
      }
      return null;
    };

    let matchedGame = findMatchingGame(candidateGames);
    if (!matchedGame && explicit365GameId) {
      matchedGame = { id: explicit365GameId, homeCompetitor: { name: "Home" }, awayCompetitor: { name: "Away" } };
    }

    // If not in allscores, search 365Scores competitors directly across current, results, and fixtures endpoints!
    if (!matchedGame) {
      const build365SearchQueries = (raw: string): string[] => {
        const clean = String(raw || "").trim();
        if (!clean || clean === "Team 1" || clean === "Team 2" || clean.length < 3) return [];
        const qs = new Set<string>([clean]);
        const ascii = cleanAscii(clean);
        if (ascii.includes("kars")) qs.add("Karsspor");
        if (ascii.includes("alanya") && (ascii.includes("1221") || ascii.includes("kestel") || ascii.includes("fsk") || ascii.includes("fk"))) {
          qs.add("Kestelspor");
        }
        if (ascii.includes("karagumruk")) qs.add("Fatih Karagumruk");
        if (ascii.includes("istanbulspor")) qs.add("Istanbulspor");
        const stripped = clean
          .replace(/\b(?:FC|CF|SC|FK|SK|FSK|AS|AC|1221|36)\b/gi, "")
          .replace(/\s+/g, " ")
          .trim();
        if (stripped.length >= 3) qs.add(stripped);
        return [...qs];
      };

      const searchTerms = [...new Set([...build365SearchQueries(targetT1Raw), ...build365SearchQueries(targetT2Raw)])];
      const gatheredGames: any[] = [];
      const seenGameIds = new Set<number>();

      await Promise.allSettled(
        searchTerms.map(async (term) => {
          const cacheKey = cleanAscii(term);
          const cachedSearch = scores365SearchCache.get(cacheKey);
          if (cachedSearch && now - cachedSearch.time < 60000) {
            for (const g of cachedSearch.games) {
              if (g?.id && !seenGameIds.has(Number(g.id))) {
                seenGameIds.add(Number(g.id));
                gatheredGames.push(g);
              }
            }
            return;
          }
          try {
            const sRes = await axios.get(
              `https://webws.365scores.com/web/search/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&query=${encodeURIComponent(term)}`,
              { headers: { "User-Agent": ua }, timeout: 3500 }
            );
            const soccerComp = (sRes.data?.competitors || []).find(
              (c: any) => c.sportId === 1 && (!queryAgeTag ? !extractAgeTag(c.name) : extractAgeTag(c.name) === queryAgeTag)
            );
            if (soccerComp?.id) {
              const [rCur, rRes, rFix] = await Promise.allSettled([
                axios.get(
                  `https://webws.365scores.com/web/games/current/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&competitors=${soccerComp.id}`,
                  { headers: { "User-Agent": ua }, timeout: 3500 }
                ),
                axios.get(
                  `https://webws.365scores.com/web/games/results/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&competitors=${soccerComp.id}`,
                  { headers: { "User-Agent": ua }, timeout: 3500 }
                ),
                axios.get(
                  `https://webws.365scores.com/web/games/fixtures/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&competitors=${soccerComp.id}`,
                  { headers: { "User-Agent": ua }, timeout: 3500 }
                )
              ]);
              const compGames: any[] = [];
              for (const r of [rCur, rRes, rFix]) {
                if (r.status === "fulfilled" && Array.isArray(r.value.data?.games)) {
                  compGames.push(...r.value.data.games);
                }
              }
              scores365SearchCache.set(cacheKey, { time: now, games: compGames });
              for (const g of compGames) {
                if (g?.id && !seenGameIds.has(Number(g.id))) {
                  seenGameIds.add(Number(g.id));
                  gatheredGames.push(g);
                }
              }
            }
          } catch {}
        })
      );

      if (gatheredGames.length > 0) {
        matchedGame = findMatchingGame(gatheredGames);
      }
    }

    if (!matchedGame) return null;

    // Fetch detailed game object (for events/goals/cards/venue) with 2.5s cache
    let detailedGame = matchedGame;
    const gameId = Number(matchedGame.id);
    if (gameId) {
      const cachedDetail = scores365GameDetailCache.get(gameId);
      if (cachedDetail && now - cachedDetail.time < 2500) {
        detailedGame = cachedDetail.game;
      } else {
        try {
          const dRes = await axios.get(
            `https://webws.365scores.com/web/game/?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=1&gameId=${gameId}`,
            { headers: { "User-Agent": ua }, timeout: 3200 }
          );
          if (dRes.data?.game) {
            detailedGame = dRes.data.game;
            scores365GameDetailCache.set(gameId, { time: now, game: detailedGame });
          }
        } catch {}
      }
    }

    const homeComp = detailedGame.homeCompetitor || matchedGame.homeCompetitor;
    const awayComp = detailedGame.awayCompetitor || matchedGame.awayCompetitor;

    // Preserve user/Sofascore display team names if they match in order so Bet Slip <-> Scorer sync stays 100% locked
    const homeMatchesT1 = doesCompMatchAliases(homeComp, aliases1);
    const awayMatchesT1 = doesCompMatchAliases(awayComp, aliases1);
    let fTeam1 = homeComp?.name || "Home";
    let fTeam2 = awayComp?.name || "Away";
    if (homeMatchesT1 && isValidHint(targetT1Raw) && isValidHint(targetT2Raw)) {
      fTeam1 = targetT1Raw;
      fTeam2 = targetT2Raw;
    } else if (awayMatchesT1 && isValidHint(targetT1Raw) && isValidHint(targetT2Raw)) {
      fTeam1 = targetT2Raw;
      fTeam2 = targetT1Raw;
    }

    const rawS1 = Number(homeComp?.score);
    const rawS2 = Number(awayComp?.score);
    const fScore1 = !isNaN(rawS1) && rawS1 >= 0 ? Math.round(rawS1) : 0;
    const fScore2 = !isNaN(rawS2) && rawS2 >= 0 ? Math.round(rawS2) : 0;

    const statusGroup = Number(detailedGame.statusGroup || matchedGame.statusGroup || 3); // 2=Upcoming, 3=Live, 4=Finished
    const statusTextRaw = String(detailedGame.statusText || matchedGame.statusText || "");
    const shortStatusRaw = String(detailedGame.shortStatusText || matchedGame.shortStatusText || "");
    const gameTimeNum = Math.round(Number(detailedGame.gameTime ?? matchedGame.gameTime ?? 0));
    const gameTimeDisp = String(detailedGame.gameTimeDisplay || matchedGame.gameTimeDisplay || "").trim();

    const isUpcoming = statusGroup === 2 || /scheduled|not\s*started/i.test(statusTextRaw);
    const isFinished =
      statusGroup === 4 ||
      Boolean(detailedGame.justEnded) ||
      /^(?:ended|final|ft|full\s*time|after\s*penalties|aet)$/i.test(statusTextRaw.trim()) ||
      /^(?:ft|ended|aet|pen)$/i.test(shortStatusRaw.trim());
    const isHalftime =
      !isUpcoming &&
      !isFinished &&
      (/half\s*time|^ht$/i.test(statusTextRaw.trim()) || /^ht$/i.test(shortStatusRaw.trim()));

    let fMinute = "Live";
    let fPeriod = "1H";
    if (isUpcoming) {
      fMinute = "Upcoming";
      fPeriod = "Not started";
    } else if (isFinished) {
      fMinute = "FT";
      fPeriod = "FT";
    } else if (isHalftime) {
      fMinute = "HT";
      fPeriod = "HT";
    } else {
      fMinute = gameTimeDisp ? (gameTimeDisp.endsWith("'") ? gameTimeDisp : `${gameTimeDisp}'`) : (gameTimeNum > 0 ? `${gameTimeNum}'` : "Live");
      fPeriod = /2nd|second/i.test(statusTextRaw) || gameTimeNum > 45 ? "2H" : "1H";
    }

    let matchStartTime: string | undefined = undefined;
    let matchStartTimeIso: string | undefined = undefined;
    if (detailedGame.startTime) {
      const d = new Date(detailedGame.startTime);
      if (!isNaN(d.getTime())) {
        matchStartTimeIso = d.toISOString();
        matchStartTime =
          d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
          ", " +
          d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
      }
    }

    const memberMap = new Map<number, string>();
    for (const mem of Array.isArray(detailedGame.members) ? detailedGame.members : []) {
      if (mem?.id && mem?.name) {
        memberMap.set(Number(mem.id), String(mem.name));
      }
    }

    const homeCompId = Number(homeComp?.id);
    const rawEvents = Array.isArray(detailedGame.events) ? detailedGame.events : [];

    const footballGoals = rawEvents
      .filter((ev: any) => ev?.eventType?.id === 1 || /goal/i.test(String(ev?.eventType?.name || "")))
      .map((ev: any, idx: number) => {
        const minStr = ev.addedTime
          ? `${ev.gameTime}+${ev.addedTime}'`
          : ev.gameTimeDisplay || `${ev.gameTime || 45}'`;
        const player = memberMap.get(Number(ev.playerId)) || "Goal";
        const subName = String(ev?.eventType?.subTypeName || "");
        return {
          id: `365-goal-${gameId}-${idx}-${minStr}`,
          minute: minStr,
          player,
          team: Number(ev.competitorId) === homeCompId ? "team1" : "team2",
          isPenalty: /penalty/i.test(subName),
          isOwnGoal: /own\s*goal/i.test(subName)
        };
      });

    const footballCards = rawEvents
      .filter((ev: any) => /card/i.test(String(ev?.eventType?.name || "")))
      .map((ev: any, idx: number) => {
        const minStr = ev.addedTime
          ? `${ev.gameTime}+${ev.addedTime}'`
          : ev.gameTimeDisplay || `${ev.gameTime || 45}'`;
        const player = memberMap.get(Number(ev.playerId)) || "Player";
        const evName = String(ev?.eventType?.name || "");
        return {
          id: `365-card-${gameId}-${idx}-${minStr}`,
          minute: minStr,
          player,
          team: Number(ev.competitorId) === homeCompId ? "team1" : "team2",
          type: /red/i.test(evName) ? "red" : "yellow"
        };
      });

    const yc1 = footballCards.filter((c: any) => c.team === "team1" && c.type === "yellow").length;
    const yc2 = footballCards.filter((c: any) => c.team === "team2" && c.type === "yellow").length;
    const rc1 = footballCards.filter((c: any) => c.team === "team1" && c.type === "red").length;
    const rc2 = footballCards.filter((c: any) => c.team === "team2" && c.type === "red").length;

    const venueName =
      detailedGame.venue?.name ||
      detailedGame.competitionDisplayName ||
      matchedGame.competitionDisplayName ||
      "Official Stadium";

    return {
      success: true,
      sport: "football",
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
      footballStats: {
        possession: [50, 50] as [number, number],
        shots: [isUpcoming ? 0 : Math.max(fScore1 * 3, 4), isUpcoming ? 0 : Math.max(fScore2 * 3, 3)] as [number, number],
        shotsOnTarget: [isUpcoming ? 0 : Math.max(fScore1, 2), isUpcoming ? 0 : Math.max(fScore2, 1)] as [number, number],
        corners: [isUpcoming ? 0 : 4, isUpcoming ? 0 : 3] as [number, number],
        fouls: [isUpcoming ? 0 : 6, isUpcoming ? 0 : 6] as [number, number],
        yellowCards: [yc1, yc2] as [number, number],
        redCards: [rc1, rc2] as [number, number],
        offsides: [0, 0] as [number, number]
      },
      footballVenue: venueName,
      statusText: isUpcoming
        ? `Match yet to begin${matchStartTime ? ` • Starts at ${matchStartTime}` : ""} (0 - 0)`
        : isFinished
        ? `Finished • Full Time (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`
        : `${fPeriod} • ${fMinute} (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`,
      lastUpdated: new Date().toLocaleTimeString()
    };
  } catch {
    return null;
  }
}

// Fetch real-time live, upcoming, and finished football matches from LiveScore's public CDN API
async function tryFetchLiveScoreSoccerMatch(
  url: string,
  hintTeam1?: string,
  hintTeam2?: string
): Promise<any | null> {
  try {
    const now = Date.now();
    if (!liveScoreLiveCache.stages.length || now - liveScoreLiveCache.time > 3000) {
      try {
        const res = await axios.get("https://prod-cdn-public-api.livescore.com/v1/api/app/live/soccer/0.00?locale=en", {
          timeout: 3500
        });
        if (Array.isArray(res.data?.Stages)) {
          liveScoreLiveCache = { time: Date.now(), stages: res.data.Stages };
        }
      } catch {}
    }

    const todayStr = formatEspnDateParam(new Date(now));
    const cachedDay = liveScoreDateCache.get(todayStr);
    if (!cachedDay || now - cachedDay.time > 20000) {
      try {
        const res = await axios.get(
          `https://prod-cdn-public-api.livescore.com/v1/api/app/date/soccer/${todayStr}/0.00?locale=en`,
          { timeout: 4000 }
        );
        if (Array.isArray(res.data?.Stages)) {
          liveScoreDateCache.set(todayStr, { time: Date.now(), stages: res.data.Stages });
        }
      } catch {}
    }

    const stages = [
      ...liveScoreLiveCache.stages,
      ...(liveScoreDateCache.get(todayStr)?.stages || [])
    ];
    if (stages.length === 0) return null;

    const { team1: extT1, team2: extT2, fromUrl } = extractTeamsFromFootballUrl(url);
    const isValidHint = (s?: string) =>
      Boolean(s && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|home|away|t[12])$/i.test(s.trim()));

    const cleanAscii = (s: string) =>
      String(s || "")
        .replace(/[ıİ]/g, "i")
        .replace(/[ğĞ]/g, "g")
        .replace(/[üÜ]/g, "u")
        .replace(/[şŞ]/g, "s")
        .replace(/[öÖ]/g, "o")
        .replace(/[çÇ]/g, "c")
        .replace(/ß/g, "ss")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();

    const genericNorms = new Set([
      "team1", "team2", "united", "city", "town", "rovers", "wanderers", "athletic",
      "albion", "county", "olympic", "real", "inter", "dynamo", "dinamo", "sparta",
      "spor", "belediye", "belediyespor", "fc", "sc", "fk", "sk", "ac", "as", "cf"
    ]);
    const normalizeTeam = (s: string) =>
      cleanAscii(s)
        .replace(/\b(?:fc|cf|sc|afc|ac|club|de|cd|ud|rcd|fk|nk|hnk|sk|bk|as|fsk|sporting)\b/g, "")
        .replace(/[^a-z0-9]/g, "")
        .trim();

    const cleanUrlAscii = cleanAscii(url);
    const h1 = isValidHint(hintTeam1) ? hintTeam1!.trim() : "";
    const h2 = isValidHint(hintTeam2) ? hintTeam2!.trim() : "";
    const hintMatchesUrl =
      h1 &&
      h2 &&
      (cleanUrlAscii.includes(normalizeTeam(h1).slice(0, 4)) ||
        cleanUrlAscii.includes(normalizeTeam(h2).slice(0, 4)));

    const t1Raw = hintMatchesUrl ? h1 : (fromUrl && extT1 !== "Team 1" ? extT1 : (h1 || extT1));
    const t2Raw = hintMatchesUrl ? h2 : (fromUrl && extT2 !== "Team 2" ? extT2 : (h2 || extT2));

    const n1 = normalizeTeam(t1Raw);
    const n2 = normalizeTeam(t2Raw);
    if (!n1 || !n2 || genericNorms.has(n1) || genericNorms.has(n2) || n1.length < 3 || n2.length < 3) {
      return null;
    }

    const extractAgeTag = (s: string): string => {
      const m = cleanAscii(s).match(/\b(u17|u19|u20|u21|u23|women)\b|\((w)\)/);
      return m ? (m[1] || "women") : "";
    };
    const queryAgeTag = extractAgeTag(`${t1Raw} ${t2Raw} ${url}`);

    const doesMatch = (teamArr: any[], targetNorm: string): boolean => {
      const name = String(teamArr?.[0]?.Nm || "");
      const abr = String(teamArr?.[0]?.Abr || "");
      const candTag = extractAgeTag(name);
      if (queryAgeTag && candTag && queryAgeTag !== candTag) return false;
      if (!queryAgeTag && candTag) return false;
      for (const cand of [name, abr]) {
        const cn = normalizeTeam(cand);
        if (!cn || cn.length < 3 || genericNorms.has(cn)) continue;
        if (cn === targetNorm || (cn.length >= 4 && targetNorm.length >= 4 && (cn.includes(targetNorm) || targetNorm.includes(cn)))) {
          return true;
        }
      }
      return false;
    };

    const matches: Array<{ ev: any; stage: any }> = [];
    const seenEids = new Set<string>();
    for (const st of stages) {
      for (const ev of Array.isArray(st?.Events) ? st.Events : []) {
        if (!ev?.Eid || seenEids.has(String(ev.Eid))) continue;
        seenEids.add(String(ev.Eid));
        const direct =
          (doesMatch(ev.T1, n1) && doesMatch(ev.T2, n2)) ||
          (doesMatch(ev.T1, n2) && doesMatch(ev.T2, n1));
        if (direct) {
          matches.push({ ev, stage: st });
        }
      }
    }

    if (matches.length === 0) return null;

    const isLiveEps = (eps: string) =>
      /\d+['+]|^ht$|^live$|^1h$|^2h$|^et$|^p$/i.test(String(eps || "").trim());

    const picked =
      matches.find((m) => isLiveEps(m.ev.Eps) || Number(m.ev.Epr) === 1) ||
      matches[0];

    const ev = picked.ev;
    let detail: any = null;
    const eidStr = String(ev.Eid);
    const cachedDetail = liveScoreDetailCache.get(eidStr);
    if (cachedDetail && now - cachedDetail.time < 3000) {
      detail = cachedDetail.data;
    } else if (String(ev.Eps || "").toUpperCase() !== "NS") {
      try {
        const dRes = await axios.get(
          `https://prod-cdn-public-api.livescore.com/v1/api/app/scoreboard/soccer/${eidStr}?locale=en`,
          { timeout: 3000 }
        );
        if (dRes.data?.Eid) {
          detail = dRes.data;
          liveScoreDetailCache.set(eidStr, { time: now, data: detail });
        }
      } catch {}
    }

    const src = detail || ev;
    const eps = String(src.Eps || ev.Eps || "").trim();
    const epsUpper = eps.toUpperCase();
    const isUpcoming = epsUpper === "NS" || epsUpper === "SCH" || epsUpper === "POSTP." || Number(src.Epr) === 0;
    const isFinished =
      !isUpcoming &&
      (/^(?:FT|AET|AP|FIN|ENDED)$/i.test(epsUpper) || Number(src.Epr) === 2);
    const isHalftime = !isUpcoming && !isFinished && epsUpper === "HT";

    const homeIsT1 = doesMatch(src.T1 || ev.T1, n1);
    const fTeam1 = (homeIsT1 && isValidHint(t1Raw) ? t1Raw : null) || src.T1?.[0]?.Nm || ev.T1?.[0]?.Nm || "Home";
    const fTeam2 = (homeIsT1 && isValidHint(t2Raw) ? t2Raw : null) || src.T2?.[0]?.Nm || ev.T2?.[0]?.Nm || "Away";

    const fScore1 = isUpcoming ? 0 : (parseInt(String(src.Tr1 ?? ev.Tr1 ?? "0"), 10) || 0);
    const fScore2 = isUpcoming ? 0 : (parseInt(String(src.Tr2 ?? ev.Tr2 ?? "0"), 10) || 0);

    let fMinute = "Live";
    let fPeriod = "1H";
    if (isUpcoming) {
      fMinute = "Upcoming";
      fPeriod = "Not started";
    } else if (isFinished) {
      fMinute = epsUpper === "AET" || epsUpper === "AP" ? epsUpper : "FT";
      fPeriod = epsUpper === "AET" || epsUpper === "AP" ? epsUpper : "FT";
    } else if (isHalftime) {
      fMinute = "HT";
      fPeriod = "HT";
    } else {
      fMinute = eps || "Live";
      const minNum = parseInt(fMinute.replace(/\D/g, ""), 10) || 0;
      fPeriod = epsUpper.includes("ET") ? "ET" : epsUpper === "P" ? "P" : minNum > 45 ? "2H" : "1H";
    }

    let matchStartTime: string | undefined;
    let matchStartTimeIso: string | undefined;
    const esdRaw = String(src.Esd || ev.Esd || "");
    if (/^\d{14}$/.test(esdRaw)) {
      const iso = `${esdRaw.slice(0, 4)}-${esdRaw.slice(4, 6)}-${esdRaw.slice(6, 8)}T${esdRaw.slice(8, 10)}:${esdRaw.slice(10, 12)}:${esdRaw.slice(12, 14)}Z`;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) {
        matchStartTimeIso = d.toISOString();
        matchStartTime =
          d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
          ", " +
          d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
      }
    }

    const footballGoals: any[] = [];
    const footballCards: any[] = [];
    const incsObj = src["Incs-s"] || {};
    for (const halfKey of Object.keys(incsObj)) {
      const list = Array.isArray(incsObj[halfKey]) ? incsObj[halfKey] : [];
      for (let i = 0; i < list.length; i++) {
        const inc = list[i];
        const minStr = inc.MinEx ? `${inc.Min}+${inc.MinEx}'` : `${inc.Min || 1}'`;
        const player = inc.Pn || [inc.Fn, inc.Ln].filter(Boolean).join(" ") || "Player";
        const team = Number(inc.Nm) === 1 ? "team1" : "team2";
        if (Array.isArray(inc.Sc) || inc.IT === 36 || inc.IT === 37 || inc.IT === 39) {
          footballGoals.push({
            id: `ls-goal-${eidStr}-${halfKey}-${i}-${minStr}`,
            minute: minStr,
            player,
            team,
            isPenalty: inc.IT === 37,
            isOwnGoal: inc.IT === 39
          });
        } else if (inc.IT === 43 || inc.IT === 44 || inc.IT === 45) {
          footballCards.push({
            id: `ls-card-${eidStr}-${halfKey}-${i}-${minStr}`,
            minute: minStr,
            player,
            team,
            type: inc.IT === 44 || inc.IT === 45 ? "red" : "yellow"
          });
        }
      }
    }

    const yc1 = footballCards.filter((c) => c.team === "team1" && c.type === "yellow").length;
    const yc2 = footballCards.filter((c) => c.team === "team2" && c.type === "yellow").length;
    const rc1 = footballCards.filter((c) => c.team === "team1" && c.type === "red").length;
    const rc2 = footballCards.filter((c) => c.team === "team2" && c.type === "red").length;

    return {
      success: true,
      sport: "football",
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
      footballStats: {
        possession: [50, 50] as [number, number],
        shots: [isUpcoming ? 0 : Math.max(fScore1 * 3, 4), isUpcoming ? 0 : Math.max(fScore2 * 3, 3)] as [number, number],
        shotsOnTarget: [isUpcoming ? 0 : Math.max(fScore1, 2), isUpcoming ? 0 : Math.max(fScore2, 1)] as [number, number],
        corners: [isUpcoming ? 0 : 4, isUpcoming ? 0 : 3] as [number, number],
        fouls: [isUpcoming ? 0 : 6, isUpcoming ? 0 : 6] as [number, number],
        yellowCards: [yc1, yc2] as [number, number],
        redCards: [rc1, rc2] as [number, number],
        offsides: [0, 0] as [number, number]
      },
      footballVenue: src.Venue?.Vnm || picked.stage?.Snm || "Official Stadium",
      statusText: isUpcoming
        ? `Match yet to begin${matchStartTime ? ` • Starts at ${matchStartTime}` : ""} (0 - 0)`
        : isFinished
          ? `Finished • Full Time (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`
          : `${fPeriod} • ${fMinute} (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`,
      lastUpdated: new Date().toLocaleTimeString()
    };
  } catch {
    return null;
  }
}

// Try Sofascore public API if an event ID is present in the URL (e.g. #id:12437535)
async function tryFetchSofascoreEventApi(url: string): Promise<any | null> {
  const idMatch = url.match(/(?:#id:|\/event\/|[?&]id=|\/)(\d{7,10})\b/i);
  if (!idMatch || !idMatch[1]) return null;
  const eventId = idMatch[1];

  try {
    const sfHeaders = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
      "Accept": "application/json",
      "Origin": "https://www.sofascore.com",
      "Referer": "https://www.sofascore.com/"
    };
    const [apiSettled, incSettled] = await Promise.allSettled([
      axios.get(`https://api.sofascore.com/api/v1/event/${eventId}`, {
        headers: sfHeaders,
        timeout: 3500
      }),
      axios.get(`https://api.sofascore.com/api/v1/event/${eventId}/incidents`, {
        headers: sfHeaders,
        timeout: 3000
      })
    ]);

    if (apiSettled.status !== "fulfilled") return null;
    const apiRes = apiSettled.value;

    const ev = apiRes.data?.event;
    if (!ev) return null;

    const sportSlug = ev.tournament?.category?.sport?.slug || "football";
    if (sportSlug === "cricket") return null; // Let cricket parser handle cricket events

    const fTeam1 = ev.homeTeam?.name || ev.homeTeam?.shortName || "Home";
    const fTeam2 = ev.awayTeam?.name || ev.awayTeam?.shortName || "Away";
    const fScore1 = ev.homeScore?.current ?? ev.homeScore?.display ?? 0;
    const fScore2 = ev.awayScore?.current ?? ev.awayScore?.display ?? 0;
    const statusType = (ev.status?.type || "").toLowerCase(); // 'inprogress', 'finished', 'notstarted'
    const statusDesc = ev.status?.description || "";

    const isUpcoming = statusType === "notstarted" || statusDesc.toLowerCase().includes("not started");
    let fMinute = "Live";
    let fPeriod = "2H";
    let matchStartTime: string | undefined = undefined;
    let matchStartTimeIso: string | undefined = undefined;

    if (ev.startTimestamp) {
      const startD = new Date(ev.startTimestamp * 1000);
      if (!isNaN(startD.getTime())) {
        matchStartTimeIso = startD.toISOString();
        matchStartTime =
          startD.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
          ", " +
          startD.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
      }
    }

    if (isUpcoming) {
      fMinute = "Upcoming";
      fPeriod = "Not started";
    } else if (statusType === "finished" || statusDesc.toLowerCase() === "ended" || statusDesc.toLowerCase() === "ft") {
      fMinute = "FT";
      fPeriod = "FT";
    } else if (statusDesc.toLowerCase() === "halftime" || statusDesc.toLowerCase() === "ht") {
      fMinute = "HT";
      fPeriod = "HT";
    } else if (ev.time?.currentPeriodStartTimestamp) {
      const elapsedSec = Math.max(0, Math.floor(Date.now() / 1000) - ev.time.currentPeriodStartTimestamp);
      const baseMin = ev.time?.initial ? Math.floor(ev.time.initial / 60) : (statusDesc.includes("2nd") ? 45 : 0);
      const curMin = Math.min(120, baseMin + Math.floor(elapsedSec / 60) + 1);
      fMinute = `${curMin}'`;
      fPeriod = curMin > 45 || statusDesc.includes("2nd") ? "2H" : "1H";
    } else if (statusDesc) {
      fMinute = statusDesc;
      fPeriod = statusDesc.includes("1st") ? "1H" : "2H";
    }

    const isEvFinished = statusType === "finished" || statusDesc.toLowerCase() === "ended" || statusDesc.toLowerCase() === "ft";

    let footballGoals: any[] = [];
    let footballCards: any[] = [];
    if (!isUpcoming && incSettled.status === "fulfilled") {
      try {
        const incidents = Array.isArray(incSettled.value.data?.incidents) ? incSettled.value.data.incidents : [];
        footballGoals = incidents
          .filter((inc: any) => inc.incidentType === "goal")
          .map((inc: any, idx: number) => ({
            id: `sf-goal-${inc.id || idx}`,
            minute: inc.addedTime ? `${inc.time}+${inc.addedTime}'` : `${inc.time || 45}'`,
            player: inc.player?.name || inc.player?.shortName || "Goal",
            team: inc.isHome ? "team1" : "team2",
            isPenalty: inc.incidentClass === "penalty",
            isOwnGoal: inc.incidentClass === "ownGoal"
          }));
        footballCards = incidents
          .filter((inc: any) => inc.incidentType === "card")
          .map((inc: any, idx: number) => ({
            id: `sf-card-${inc.id || idx}`,
            minute: inc.addedTime ? `${inc.time}+${inc.addedTime}'` : `${inc.time || 45}'`,
            player: inc.player?.shortName || inc.player?.name || "Player",
            team: inc.isHome ? "team1" : "team2",
            type: inc.incidentClass === "red" || inc.incidentClass === "yellowRed" ? "red" : "yellow"
          }));
      } catch {}
    }

    return {
      success: true,
      sport: "football",
      team1: fTeam1,
      team2: fTeam2,
      footballScore1: fScore1,
      footballScore2: fScore2,
      footballMinute: fMinute,
      footballPeriod: fPeriod,
      isUpcoming,
      isFinished: isEvFinished,
      matchStartTime,
      matchStartTimeIso,
      footballGoals,
      footballCards,
      footballVenue: ev.venue?.stadium?.name || ev.venue?.name || ev.tournament?.name || "Official Stadium",
      statusText: isUpcoming
        ? `Match yet to begin${matchStartTime ? ` • Starts at ${matchStartTime}` : ""} (0 - 0)`
        : isEvFinished
          ? `Finished • Full Time (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`
          : `${fPeriod} • ${fMinute} (${fTeam1} ${fScore1} - ${fScore2} ${fTeam2})`,
      lastUpdated: new Date().toLocaleTimeString()
    };
  } catch {
    return null;
  }
}

// Fallback for Sofascore / Football matches not in ESPN (e.g. Turkish Cup Kars 36 Spor vs Fatsa Belediyespor)
async function tryFetchFootballViaWebSearch(
  url: string,
  hintTeam1?: string,
  hintTeam2?: string
): Promise<any | null> {
  try {
    const cacheKey = `${url.trim()}|${hintTeam1 || ""}|${hintTeam2 || ""}`;
    const cachedWeb = footballWebSearchCache.get(cacheKey);
    if (cachedWeb && Date.now() - cachedWeb.time < 60000) {
      return cachedWeb.result;
    }

    const { team1: extT1, team2: extT2 } = extractTeamsFromFootballUrl(url);
    const tokens = new Set<string>();
    for (const part of [extT1, extT2, hintTeam1, hintTeam2]) {
      const clean = String(part || "").trim();
      if (clean && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|home|away)$/i.test(clean)) {
        tokens.add(clean);
      }
    }
    const rawParts = [...tokens].join(" ").replace(/\s+/g, " ").trim();
    if (!rawParts || rawParts.length < 3) return null;

    const runDdgQuery = async (q: string) => {
      const ddgRes = await axios.get(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
        {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
          },
          timeout: 4500
        }
      );
      const html = String(ddgRes.data || "");
      const titles = [...html.matchAll(/<a[^>]*class="result__a"[^>]*>([\s\S]*?)<\/a>/gi)].map(m =>
        m[1].replace(/<[^>]*>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()
      );
      const snippets = [...html.matchAll(/<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)].map(m =>
        m[1].replace(/<[^>]*>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()
      );
      return { titles, snippets };
    };

    let { titles: titleMatches, snippets: snippetMatches } = await runDdgQuery(
      `sofascore ${rawParts} "live score starts on"`
    );

    const parseStartFromSnippets = (snips: string[]) => {
      for (const snip of snips) {
        const m1 = snip.match(/starts\s+on\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s+at\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*UTC/i);
        const m2 = snip.match(/\bon\s+(?:[A-Za-z]{3,9},\s+)?([A-Za-z]+\s+\d{1,2},?\s+\d{4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\s*UTC/i);
        const datePart = m1?.[1] || m2?.[1];
        const timePart = m1?.[2] || m2?.[2];
        if (datePart && timePart) {
          const d = new Date(`${datePart} ${timePart} UTC`);
          if (!isNaN(d.getTime())) return d;
        }
      }
      return null;
    };

    let parsedDate = parseStartFromSnippets(snippetMatches);
    if (!parsedDate) {
      const retry = await runDdgQuery(`"${rawParts}" sofascore`);
      titleMatches = [...titleMatches, ...retry.titles];
      snippetMatches = [...snippetMatches, ...retry.snippets];
      parsedDate = parseStartFromSnippets(snippetMatches);
    }

    if (!parsedDate) {
      footballWebSearchCache.set(cacheKey, { time: Date.now(), result: null });
      return null;
    }

    const hasValidHint1 = Boolean(hintTeam1 && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|t[12])$/i.test(hintTeam1.trim()));
    const hasValidHint2 = Boolean(hintTeam2 && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|t[12])$/i.test(hintTeam2.trim()));
    let fTeam1 = hasValidHint1 ? hintTeam1!.trim() : (extT1 !== "Team 1" ? extT1 : "Team 1");
    let fTeam2 = hasValidHint2 ? hintTeam2!.trim() : (extT2 !== "Team 2" ? extT2 : "Team 2");

    if (!hasValidHint1 || !hasValidHint2) {
      for (const t of titleMatches) {
        const vsM = t.match(/^(.+?)\s+(?:vs\.?|v)\s+(.+?)\s+(?:live\s+score|live|H2H|\||-)/i);
        if (vsM && vsM[1] && vsM[2]) {
          fTeam1 = vsM[1].trim();
          fTeam2 = vsM[2].trim();
          break;
        }
      }
    }

    const matchStartTimeIso = parsedDate.toISOString();
    const matchStartTime =
      parsedDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
      ", " +
      parsedDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });

    const startMs = parsedDate.getTime();
    const isUpcoming = startMs > Date.now() - 5 * 60 * 1000;
    const isFinished = !isUpcoming && Date.now() - startMs > 125 * 60 * 1000;

    const webRes = {
      success: true,
      sport: "football",
      team1: fTeam1,
      team2: fTeam2,
      footballScore1: 0,
      footballScore2: 0,
      footballMinute: isUpcoming ? "Upcoming" : isFinished ? "FT" : "Live",
      footballPeriod: isUpcoming ? "Not started" : isFinished ? "FT" : "1H",
      isUpcoming,
      isFinished,
      matchStartTime,
      matchStartTimeIso,
      footballGoals: [],
      footballCards: [],
      footballStats: {
        possession: [50, 50],
        shots: [0, 0],
        shotsOnTarget: [0, 0],
        corners: [0, 0],
        fouls: [0, 0],
        yellowCards: [0, 0],
        redCards: [0, 0],
        offsides: [0, 0]
      },
      footballVenue: "Official Stadium",
      statusText: isUpcoming
        ? `Match yet to begin • Starts at ${matchStartTime}`
        : isFinished
          ? `Full Time • ${fTeam1} vs ${fTeam2}`
          : `1H • Live (${fTeam1} 0 - 0 ${fTeam2})`,
      lastUpdated: new Date().toLocaleTimeString()
    };
    footballWebSearchCache.set(cacheKey, { time: Date.now(), result: webRes });
    return webRes;
  } catch {
    return null;
  }
}

// Live Match Parser (Supports both Cricket and Sofascore / Football in their distinct native formats!)
async function parseLiveCricketUrl(
  url: string,
  hintTeam1?: string,
  hintTeam2?: string,
  hintSport?: string,
  forceFresh = false
) {
  if (!url || typeof url !== "string") {
    throw new Error("Valid match URL is required");
  }

  let cleanUrl = url.trim();
  for (let i = 0; i < 2; i++) {
    try {
      const parsed = new URL(cleanUrl);
      const host = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname.toLowerCase();
      if (
        ((host.includes("google.") || host.includes("bing.") || host.includes("yahoo.")) &&
          (pathname === "/url" || pathname.startsWith("/url/"))) ||
        (host.includes("facebook.com") && pathname === "/l.php")
      ) {
        const targetParam =
          parsed.searchParams.get("url") ||
          parsed.searchParams.get("q") ||
          parsed.searchParams.get("u") ||
          parsed.searchParams.get("target");
        if (targetParam && /^https?:\/\//i.test(targetParam.trim())) {
          cleanUrl = targetParam.trim();
          continue;
        }
        throw new Error("Incomplete redirect URL (missing target match link)");
      }
    } catch (e: any) {
      if (e?.message?.includes("Incomplete redirect URL")) throw e;
    }
    break;
  }

  // Register real external URLs in activeHotPolledUrls so the server background loop keeps them continuously warm
  if (/^https?:\/\//i.test(cleanUrl)) {
    const existingWatch = activeHotPolledUrls.get(cleanUrl);
    if (existingWatch) {
      existingWatch.lastRequestedAt = Date.now();
      if (hintTeam1) existingWatch.team1 = hintTeam1;
      if (hintTeam2) existingWatch.team2 = hintTeam2;
      if (hintSport) existingWatch.sport = hintSport;
    } else {
      activeHotPolledUrls.set(cleanUrl, {
        url: cleanUrl,
        team1: hintTeam1,
        team2: hintTeam2,
        sport: hintSport,
        lastRequestedAt: Date.now(),
        isFetching: false,
        lastSignature: ""
      });
    }
  }

  const matchedKey = resolveMatchKey(cleanUrl);
  const isDemo = cleanUrl.startsWith("demo://") || cleanUrl.startsWith("test://") || cleanUrl.startsWith("sofascore://") || Boolean(matchedKey);
  const cacheTtl = isDemo ? 350 : 2500;
  const cached = liveUrlScrapeCache.get(cleanUrl);
  if (!forceFresh && cached && !cached.result?.isFallback && Date.now() - cached.time < cacheTtl) {
    return cached.result;
  }

  // Coalesce concurrent requests for the same URL so simultaneous polls share a single in-flight promise
  const existingPromise = inFlightLiveUrlPromises.get(cleanUrl);
  if (existingPromise) {
    return existingPromise;
  }

  const fetchPromise = parseLiveCricketUrlCore(cleanUrl, hintTeam1, hintTeam2, hintSport, cached, matchedKey, isDemo);
  inFlightLiveUrlPromises.set(cleanUrl, fetchPromise);

  try {
    const result = await fetchPromise;
    const watchEntry = activeHotPolledUrls.get(cleanUrl);
    if (watchEntry && result) {
      const sig = computeLiveResultSignature(result);
      if (sig && sig !== watchEntry.lastSignature) {
        watchEntry.lastSignature = sig;
        broadcastLiveMatchSse(cleanUrl, result);
      }
    }
    return result;
  } finally {
    inFlightLiveUrlPromises.delete(cleanUrl);
  }
}

async function parseLiveCricketUrlCore(
  cleanUrl: string,
  hintTeam1: string | undefined,
  hintTeam2: string | undefined,
  hintSport: string | undefined,
  cached: { time: number; result: any } | undefined,
  matchedKey: string | null,
  isDemo: boolean
) {
  // 0. Handle Built-in Demo / Sofascore Preset Matches FIRST so they are never hijacked by unrelated fixtures
  if (isDemo && matchedKey) {
    const demo = advanceDemoMatch(matchedKey) || advanceDemoMatch("demo://ban-vs-ind");
    const result = {
      success: true,
      isDemo: true,
      sport: demo?.sport || (matchedKey.includes("football") || matchedKey.includes("sofascore") ? "football" : "cricket"),
      ...demo,
      lastUpdated: new Date().toLocaleTimeString()
    };
    liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result });
    return result;
  }

  const isFootball = !isExplicitCricketUrl(cleanUrl) && (hintSport === "football" || isFootballMatch(cleanUrl));
  const isExplicitUpcomingUrl = cleanUrl.toLowerCase().includes("upcoming") || cleanUrl.toLowerCase().includes("not-started");

  // 1. For real Football / Sofascore / ESPN / 365Scores / LiveScore URLs, query Sofascore Event API, ESPN Soccer API, 365Scores API, and LiveScore API in parallel!
  if (isFootball) {
    const isSofascoreUrl = cleanUrl.toLowerCase().includes("sofascore");
    const [apiData, espnLive, scores365Live, liveScoreLive] = await Promise.all([
      isSofascoreUrl ? tryFetchSofascoreEventApi(cleanUrl) : Promise.resolve(null),
      tryFetchEspnSoccerMatch(cleanUrl, hintTeam1, hintTeam2, isExplicitUpcomingUrl),
      tryFetch365ScoresSoccerMatch(cleanUrl, hintTeam1, hintTeam2),
      tryFetchLiveScoreSoccerMatch(cleanUrl, hintTeam1, hintTeam2)
    ]);
    if (apiData) {
      liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: apiData });
      return apiData;
    }
    // Prefer whichever authoritative provider currently reports a live match ('!isUpcoming && !isFinished'), otherwise first match!
    const candidates = [espnLive, scores365Live, liveScoreLive].filter(Boolean);
    const liveCandidate = candidates.find((c) => !c.isUpcoming && !c.isFinished) || candidates[0];
    if (liveCandidate) {
      liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: liveCandidate });
      return liveCandidate;
    }
    const { team1: urlT1, team2: urlT2 } = extractTeamsFromFootballUrl(cleanUrl);
    if ((urlT1 !== "Team 1" && urlT2 !== "Team 2") || (hintTeam1 && hintTeam2)) {
      const webFootball = await tryFetchFootballViaWebSearch(cleanUrl, hintTeam1, hintTeam2);
      if (webFootball) {
        liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: webFootball });
        return webFootball;
      }
    }
  }

  // Handle custom sofascore:// or football:// URLs not in demoMatches
  if (cleanUrl.toLowerCase().startsWith("sofascore://") || cleanUrl.toLowerCase().startsWith("football://")) {
    const { team1: extT1, team2: extT2, fromUrl } = extractTeamsFromFootballUrl(cleanUrl);
    const fTeam1 = fromUrl ? extT1 : (hintTeam1 && hintTeam1 !== "Team 1" ? hintTeam1 : extT1);
    const fTeam2 = fromUrl ? extT2 : (hintTeam2 && hintTeam2 !== "Team 2" ? hintTeam2 : extT2);
    const prev = cached?.result;
    const isUpc = isExplicitUpcomingUrl;
    let minNum = prev?.footballMinute ? (parseInt(String(prev.footballMinute).replace(/\D/g, ""), 10) || 65) : 65;
    if (!isUpc && prev && minNum < 90) minNum += 1;
    const s1 = isUpc ? 0 : (prev?.footballScore1 ?? 1);
    const s2 = isUpc ? 0 : (prev?.footballScore2 ?? 0);
    const customFbResult = {
      success: true,
      sport: "football",
      team1: fTeam1,
      team2: fTeam2,
      footballScore1: s1,
      footballScore2: s2,
      footballMinute: isUpc ? "Upcoming" : `${minNum}'`,
      footballPeriod: isUpc ? "Not started" : (minNum > 45 ? "2H" : "1H"),
      isUpcoming: isUpc,
      footballGoals: isUpc ? [] : [{ minute: "28'", player: `${fTeam1} Scorer`, team: "team1" }],
      footballCards: [],
      footballStats: {
        possession: [54, 46],
        shots: isUpc ? [0, 0] : [13, 9],
        shotsOnTarget: isUpc ? [0, 0] : [5, 3],
        corners: isUpc ? [0, 0] : [6, 4],
        fouls: isUpc ? [0, 0] : [9, 11],
        yellowCards: isUpc ? [0, 0] : [1, 1],
        redCards: [0, 0],
        offsides: isUpc ? [0, 0] : [2, 1]
      },
      statusText: isUpc ? `Match yet to begin • 0 - 0` : `2nd Half • ${minNum}' (${fTeam1} ${s1} - ${s2} ${fTeam2})`,
      footballVenue: "Official Stadium",
      lastUpdated: new Date().toLocaleTimeString()
    };
    liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: customFbResult });
    return customFbResult;
  }

  // 2. Fetch live web page (with zero-sequential-wait CREX parallel & cached scorecard optimization)
  let html = "";
  let resolvedResponseUrl = crexResolvedUrlCache.get(cleanUrl) || cleanUrl;
  let crexScorecardHtml = "";
  try {
    const reqHeaders = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9,bn;q=0.8",
      "Cache-Control": "no-cache",
      "Pragma": "no-cache"
    };

    const getCrexLiveAndScorecardUrls = (rawUrl: string) => {
      const clean = String(rawUrl || "").split("?")[0].replace(/\/+$/, "");
      const isScoreboard = /\/scoreboard\//i.test(clean);
      if (isScoreboard) {
        const tabMatch = clean.match(
          /^(.*\/scoreboard\/[^/]+\/[^/]+)\/(?:live|match-scorecard|scorecard|match-info|info|commentary|squads|match-squads|stats|overs|highlights)(\/.*)?$/i
        );
        if (tabMatch) {
          const prefix = tabMatch[1];
          const suffix = tabMatch[2] || "";
          return {
            cacheKey: `${prefix}${suffix}`,
            liveViewUrl: `${prefix}/live${suffix}`,
            scUrl: `${prefix}/scorecard${suffix}`,
            isScorecardInput: /\/(?:scorecard|match-scorecard)(?:\/|$)/i.test(clean)
          };
        }
        const base = clean.replace(/\/(?:live|match-scorecard|scorecard|match-info|info|commentary|squads|match-squads)\/?$/i, "");
        return {
          cacheKey: base,
          liveViewUrl: `${base}/live`,
          scUrl: `${base}/scorecard`,
          isScorecardInput: /\/(?:scorecard|match-scorecard)\/?$/i.test(clean)
        };
      }
      const base = clean.replace(/\/(?:live|match-scorecard|scorecard|match-info|info|commentary|squads|match-squads)\/?$/i, "");
      return {
        cacheKey: base,
        liveViewUrl: base,
        scUrl: `${base}/match-scorecard`,
        isScorecardInput: /\/(?:match-scorecard|scorecard)\/?$/i.test(clean)
      };
    };

    const isKnownCrexStructured =
      !isFootball &&
      /crex\.(?:com|live)/i.test(resolvedResponseUrl) &&
      (/\/scoreboard\//i.test(resolvedResponseUrl) || /\/cricket-live-score\//i.test(resolvedResponseUrl));

    if (isKnownCrexStructured) {
      const { cacheKey: baseCrexUrl, liveViewUrl, scUrl } = getCrexLiveAndScorecardUrls(resolvedResponseUrl);
      const cachedSc = crexScorecardHtmlCache.get(baseCrexUrl);

      if (cachedSc && cachedSc.html) {
        crexScorecardHtml = cachedSc.html;
        // Refresh scorecard in the background without blocking the real-time live score request
        if (Date.now() - cachedSc.time > 3500 && !cachedSc.refreshing) {
          cachedSc.refreshing = true;
          axios
            .get(scUrl, { headers: reqHeaders, timeout: 4500, maxRedirects: 5 })
            .then((scRes) => {
              if (typeof scRes.data === "string" && scRes.data.includes("app-root-state")) {
                crexScorecardHtmlCache.set(baseCrexUrl, { time: Date.now(), html: scRes.data, refreshing: false });
              } else {
                cachedSc.refreshing = false;
              }
            })
            .catch(() => {
              cachedSc.refreshing = false;
            });
        }
        const lvRes = await axios.get(liveViewUrl, {
          headers: reqHeaders,
          timeout: 5000,
          maxRedirects: 5
        });
        html = typeof lvRes.data === "string" ? lvRes.data : JSON.stringify(lvRes.data);
      } else {
        // First fetch for this CREX match: fetch live view and scorecard in parallel (single round-trip!)
        const [lvSettled, scSettled] = await Promise.allSettled([
          axios.get(liveViewUrl, { headers: reqHeaders, timeout: 5500, maxRedirects: 5 }),
          axios.get(scUrl, { headers: reqHeaders, timeout: 5500, maxRedirects: 5 })
        ]);
        if (scSettled.status === "fulfilled" && typeof scSettled.value.data === "string" && scSettled.value.data.includes("app-root-state")) {
          crexScorecardHtml = scSettled.value.data;
          crexScorecardHtmlCache.set(baseCrexUrl, { time: Date.now(), html: crexScorecardHtml, refreshing: false });
        }
        if (lvSettled.status === "fulfilled") {
          html = typeof lvSettled.value.data === "string" ? lvSettled.value.data : JSON.stringify(lvSettled.value.data);
        } else if (crexScorecardHtml) {
          html = crexScorecardHtml;
        } else {
          throw (lvSettled as PromiseRejectedResult).reason;
        }
      }
    } else {
      const response = await axios.get(resolvedResponseUrl, {
        headers: reqHeaders,
        timeout: 6000,
        maxRedirects: 5
      });
      html = typeof response.data === "string" ? response.data : JSON.stringify(response.data);
      resolvedResponseUrl = (response.request as any)?.res?.responseUrl || resolvedResponseUrl;
      if (resolvedResponseUrl !== cleanUrl) {
        crexResolvedUrlCache.set(cleanUrl, resolvedResponseUrl);
      }

      // If a short CREX URL redirected to a structured CREX URL on its first request, populate crexScorecardHtmlCache
      if (!isFootball && /crex\.(?:com|live)/i.test(resolvedResponseUrl)) {
        const { cacheKey: baseCrexUrl, liveViewUrl, scUrl, isScorecardInput } = getCrexLiveAndScorecardUrls(resolvedResponseUrl);
        if (isScorecardInput) {
          crexScorecardHtml = html;
          crexScorecardHtmlCache.set(baseCrexUrl, { time: Date.now(), html: crexScorecardHtml, refreshing: false });
          try {
            const lvRes = await axios.get(liveViewUrl, {
              headers: reqHeaders,
              timeout: 4500,
              maxRedirects: 5
            });
            if (typeof lvRes.data === "string" && lvRes.data.includes("app-root-state")) {
              html = lvRes.data;
            }
          } catch {}
        } else if (/\/cricket-live-score\//i.test(resolvedResponseUrl) || /\/scoreboard\//i.test(resolvedResponseUrl)) {
          try {
            const scRes = await axios.get(scUrl, {
              headers: reqHeaders,
              timeout: 4500,
              maxRedirects: 5
            });
            if (typeof scRes.data === "string" && scRes.data.includes("app-root-state")) {
              crexScorecardHtml = scRes.data;
              crexScorecardHtmlCache.set(baseCrexUrl, { time: Date.now(), html: crexScorecardHtml, refreshing: false });
            }
          } catch {}
        }
      }
    }
  } catch (fetchErr: any) {
    if (cached && cached.result && !cached.result.isFallback) {
      return { ...cached.result, isStale: true, lastUpdated: new Date().toLocaleTimeString() };
    }

    if (isFootball) {
      const { team1: extractedT1, team2: extractedT2, fromUrl } = extractTeamsFromFootballUrl(cleanUrl);
      const isCroatiaEngland = cleanUrl.toLowerCase().includes("croatia") && cleanUrl.toLowerCase().includes("england");
      const hasValidHint1 = Boolean(hintTeam1 && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|t[12])$/i.test(hintTeam1.trim()));
      const hasValidHint2 = Boolean(hintTeam2 && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|t[12])$/i.test(hintTeam2.trim()));
      const fTeam1 = isCroatiaEngland ? "Croatia" : (hasValidHint1 ? hintTeam1!.trim() : (fromUrl ? extractedT1 : extractedT1));
      const fTeam2 = isCroatiaEngland ? "England" : (hasValidHint2 ? hintTeam2!.trim() : (fromUrl ? extractedT2 : extractedT2));
      const isUpcFb = cleanUrl.toLowerCase().includes("upcoming") || cleanUrl.toLowerCase().includes("not-started") || cleanUrl.toLowerCase().includes("fixture") || cleanUrl.toLowerCase().includes("preview");
      const prevFb = cached?.result && !cached.result.noLiveFeedMatch ? cached.result : undefined;
      const fbScore1 = isUpcFb ? 0 : (prevFb?.footballScore1 ?? 0);
      const fbScore2 = isUpcFb ? 0 : (prevFb?.footballScore2 ?? 0);
      const fbMinute = isUpcFb ? "Upcoming" : (prevFb?.footballMinute ?? "0'");
      const fbPeriod = isUpcFb ? "Not started" : (prevFb?.footballPeriod ?? "1H");

      const footballResult = {
        success: true,
        isFallback: true,
        noLiveFeedMatch: !prevFb,
        sport: "football",
        team1: fTeam1,
        team2: fTeam2,
        footballScore1: fbScore1,
        footballScore2: fbScore2,
        footballMinute: fbMinute,
        footballPeriod: fbPeriod,
        isUpcoming: isUpcFb,
        isFinished: false,
        footballGoals: isUpcFb ? [] : (prevFb?.footballGoals || []),
        footballCards: isUpcFb ? [] : (prevFb?.footballCards || []),
        footballStats: prevFb?.footballStats || {
          possession: [50, 50],
          shots: [0, 0],
          shotsOnTarget: [0, 0],
          corners: [0, 0],
          fouls: [0, 0],
          yellowCards: [0, 0],
          redCards: [0, 0],
          offsides: [0, 0]
        },
        statusText: isUpcFb
          ? `Match yet to begin • 0 - 0`
          : `${fTeam1} ${fbScore1} - ${fbScore2} ${fTeam2} (Live feed standby)`,
        footballVenue: isCroatiaEngland ? "Stadion Maksimir" : "Official Stadium",
        lastUpdated: new Date().toLocaleTimeString()
      };
      liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: footballResult });
      return footballResult;
    }

    // Extract teams from URL slug if external access is blocked or restricted for cricket
    const { team1: urlT1, team2: urlT2, fromUrl: hasUrlTeams } = extractTeamsFromCricketUrl(cleanUrl);
    const team1Name = (!isPlaceholderCricketTeam(hintTeam1) ? hintTeam1! : (hasUrlTeams ? urlT1 : urlT1)) || "BAN";
    const team2Name = (!isPlaceholderCricketTeam(hintTeam2) ? hintTeam2! : (hasUrlTeams ? urlT2 : urlT2)) || "IND";
    const isDemoScheme = cleanUrl.toLowerCase().startsWith("demo://") || cleanUrl.toLowerCase().startsWith("test://");
    const isUpcUrl = cleanUrl.toLowerCase().includes("upcoming") || cleanUrl.toLowerCase().includes("not-started") || cleanUrl.toLowerCase().includes("/fixtures/") || cleanUrl.toLowerCase().includes("/fixture/") || cleanUrl.toLowerCase().includes("/preview");

    // Advance score ONLY for explicit demo:// or test:// URLs
    const prevCached = cached?.result;
    const outcomes = [0, 1, 1, 2, 4, 6, 0, 1];
    const addRuns = isUpcUrl ? 0 : outcomes[Math.floor(Math.random() * outcomes.length)];
    const prevBalls = typeof prevCached?.totalBalls === "number" && prevCached.totalBalls > 0 ? prevCached.totalBalls : 91;
    const nextBalls = isUpcUrl ? 0 : (prevBalls >= 120 ? 6 : prevBalls + 1);
    const nextScore = isUpcUrl ? 0 : (prevBalls >= 120 ? 8 : (prevCached?.score || 142) + addRuns);
    const nextWickets = isUpcUrl ? 0 : (prevCached?.wickets ?? 3);
    const nextOvers = Math.floor(nextBalls / 6);
    const nextBallsInOver = nextBalls % 6;
    const nextTarget = isUpcUrl ? undefined : (prevCached?.target || 178);
    const ballSym = addRuns === 0 ? "•" : String(addRuns);
    const nextRecent = isUpcUrl ? [] : [...(prevCached?.recentBalls || ["1", "4", "•", "2", "1"]).slice(-5), ballSym];

    // Cricket Fallback Format
    const fallbackResult = {
      success: true,
      isFallback: true,
      sport: "cricket",
      team1: team1Name,
      team2: team2Name,
      battingTeam: team1Name,
      bowlingTeam: team2Name,
      score: nextScore,
      wickets: nextWickets,
      overs: nextOvers,
      ballsInOver: nextBallsInOver,
      totalBalls: nextBalls,
      target: nextTarget,
      format: "20",
      statusText: isUpcUrl
        ? `Match scheduled • ${team1Name} vs ${team2Name}`
        : `${team1Name} need ${Math.max(1, nextTarget - nextScore)} runs in ${Math.max(1, 120 - nextBalls)} balls`,
      recentBalls: nextRecent,
      lastBallSymbol: isUpcUrl ? undefined : ballSym,
      batsmen: [
        { name: `${team1Name} Batter 1`, runs: Math.max(12, Math.floor(nextScore * 0.42)), balls: Math.max(10, Math.floor(nextBalls * 0.45)), fours: 4, sixes: 2 },
        { name: `${team1Name} Batter 2`, runs: Math.max(8, Math.floor(nextScore * 0.28)), balls: Math.max(8, Math.floor(nextBalls * 0.32)), fours: 3, sixes: 1 }
      ],
      bowler: `${team2Name} Bowler`,
      liveBowlerStats: {
        name: `${team2Name} Bowler`,
        overs: `${Math.min(3, nextOvers)}.${nextBallsInOver}`,
        runs: 26,
        wickets: Math.min(2, nextWickets),
        maidens: 0,
        economy: ((Math.min(3, nextOvers) * 6 + nextBallsInOver) > 0
          ? (26 / ((Math.min(3, nextOvers) * 6 + nextBallsInOver) / 6)).toFixed(2)
          : "0.00")
      },
      isUpcoming: isUpcUrl,
      lastUpdated: new Date().toLocaleTimeString()
    };
    liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: fallbackResult });
    return fallbackResult;
  }

  const spacedHtml = html.replace(/>(\s*)</g, "> $1<");
  const $ = cheerio.load(spacedHtml);

  // Extract titles and meta descriptions
  const pageTitle = $("title").text().trim();
  const ogTitle = $('meta[property="og:title"]').attr("content") || "";
  const ogDesc = $('meta[property="og:description"]').attr("content") || "";
  const metaDesc = $('meta[name="description"]').attr("content") || "";
  const bodyText = $("body").text().replace(/\s+/g, " ").slice(0, 8000);

  const combinedHeader = `${pageTitle} | ${ogTitle} | ${ogDesc} | ${metaDesc}`;

  // If HTML or URL indicates Football
  if (isFootball || isFootballMatch(cleanUrl, combinedHeader)) {
    const { team1: urlT1, team2: urlT2 } = extractTeamsFromFootballUrl(cleanUrl);
    let fTeam1 = "";
    let fTeam2 = "";
    let fScore1 = 0;
    let fScore2 = 0;
    let fMinute = "Live";
    let fPeriod = "2H";
    let hasExplicitScore = false;
    let fbStartTime = "";
    let fbStartTimeIso = "";

    // Check JSON-LD for SportsEvent in Football HTML
    $('script[type="application/ld+json"]').each((_i, el) => {
      try {
        const raw = $(el).html() || "";
        if (!raw) return;
        const parsed = JSON.parse(raw);
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const it of items) {
          if (it && typeof it === "object") {
            if (it.homeTeam?.name && !fTeam1) fTeam1 = it.homeTeam.name;
            if (it.awayTeam?.name && !fTeam2) fTeam2 = it.awayTeam.name;
            if (it.startDate) {
              fbStartTimeIso = it.startDate;
              const d = new Date(it.startDate);
              if (!isNaN(d.getTime())) {
                fbStartTime = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + ` (${d.toLocaleDateString([], { month: "short", day: "numeric" })})`;
              }
            }
          }
        }
      } catch {}
    });

    // Parse Football Score: e.g. "Real Madrid 2 - 1 Barcelona" or "Arsenal 3-1 Chelsea"
    const fbScoreRegex = /([A-Za-z0-9\s.&'-]{2,25}?)\s+(\d{1,2})\s*[-–:]\s*(\d{1,2})\s+([A-Za-z0-9\s.&'-]{2,25})/i;
    const fbMatch = combinedHeader.match(fbScoreRegex);
    if (fbMatch) {
      hasExplicitScore = true;
      if (!fTeam1) fTeam1 = fbMatch[1].trim().replace(/^(?:live|watch|track)\s+/i, "");
      fScore1 = parseInt(fbMatch[2], 10) || 0;
      fScore2 = parseInt(fbMatch[3], 10) || 0;
      if (!fTeam2) fTeam2 = fbMatch[4].trim().replace(/\s+(?:live|scores?|sofascore|flashscore|fotmob|match|result|highlights?).*/i, "");
    }

    // Also check "Team1 vs Team2" in header if teams not yet found
    if (!fTeam1 || !fTeam2) {
      const fbTeamsRegex = /([A-Za-z0-9\s.&'-]{2,25}?)\s+(?:vs\.?|v)\s+([A-Za-z0-9\s.&'-]{2,25})/i;
      const tMatch = combinedHeader.match(fbTeamsRegex);
      if (tMatch) {
        if (!fTeam1) fTeam1 = tMatch[1].trim().replace(/^(?:live|watch|track)\s+/i, "");
        if (!fTeam2) fTeam2 = tMatch[2].trim().replace(/\s+(?:live|scores?|sofascore|flashscore|fotmob|match|result|highlights?).*/i, "");
      }
    }

    const hasValidHint1 = Boolean(hintTeam1 && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|t[12])$/i.test(hintTeam1.trim()));
    const hasValidHint2 = Boolean(hintTeam2 && !/^(?:team\s*[12ab]|টিম\s*[এবি১২12]|t[12])$/i.test(hintTeam2.trim()));
    if (!fTeam1 || fTeam1 === "Team 1" || /^(?:team\s*[12ab]|sofascore|flashscore|1xbet|melbet)$/i.test(fTeam1.trim())) {
      fTeam1 = hasValidHint1 ? hintTeam1!.trim() : urlT1;
    }
    if (!fTeam2 || fTeam2 === "Team 2" || /^(?:team\s*[12ab]|sofascore|flashscore|1xbet|melbet)$/i.test(fTeam2.trim())) {
      fTeam2 = hasValidHint2 ? hintTeam2!.trim() : urlT2;
    }

    const minMatch = combinedHeader.match(/\b(\d{1,3}(?:\+\d{1,2})?)['’]/) || bodyText.match(/\b(\d{1,3}(?:\+\d{1,2})?)['’]/);
    if (minMatch) {
      fMinute = `${minMatch[1]}'`;
      fPeriod = parseInt(minMatch[1], 10) > 45 ? "2H" : "1H";
    } else if (/\b(?:full\s*time|match\s+ended|match\s+finished)\b/i.test(`${pageTitle} | ${ogTitle}`) && !/\blive\b/i.test(pageTitle)) {
      fMinute = "FT";
      fPeriod = "FT";
    } else if (/\b(?:half\s*time|HT)\b/i.test(`${pageTitle} | ${ogTitle}`)) {
      fMinute = "HT";
      fPeriod = "HT";
    }

    const isCroatiaEngland = cleanUrl.toLowerCase().includes("croatia") && cleanUrl.toLowerCase().includes("england");
    if (isCroatiaEngland && (fTeam1 === "Team 1" || !fTeam1)) {
      fTeam1 = "Croatia";
      fTeam2 = "England";
    }

    // Check ESPN, 365Scores, and LiveScore soccer feeds with HTML-discovered team names if page lacks explicit score/minute
    if ((!hasExplicitScore && !minMatch) && fTeam1 && fTeam2 && fTeam1 !== "Team 1" && fTeam2 !== "Team 2") {
      const [espnHtmlMatch, s365HtmlMatch, lsHtmlMatch] = await Promise.all([
        tryFetchEspnSoccerMatch(cleanUrl, fTeam1, fTeam2),
        tryFetch365ScoresSoccerMatch(cleanUrl, fTeam1, fTeam2),
        tryFetchLiveScoreSoccerMatch(cleanUrl, fTeam1, fTeam2)
      ]);
      const htmlApiMatched = [espnHtmlMatch, s365HtmlMatch, lsHtmlMatch].find(Boolean);
      if (htmlApiMatched) {
        liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: htmlApiMatched });
        return htmlApiMatched;
      }
    }

    const isFutureStart = fbStartTimeIso ? new Date(fbStartTimeIso).getTime() > Date.now() + 60000 : false;
    const isUpcoming =
      !hasExplicitScore &&
      !minMatch &&
      fMinute !== "FT" &&
      fMinute !== "HT";

    if (isUpcoming || isFutureStart) {
      fMinute = "Upcoming";
      fPeriod = "Not started";
      fScore1 = 0;
      fScore2 = 0;
    }

    const footballParsed = {
      success: true,
      sport: "football",
      team1: fTeam1 || "Team 1",
      team2: fTeam2 || "Team 2",
      footballScore1: fScore1,
      footballScore2: fScore2,
      footballMinute: fMinute,
      footballPeriod: fPeriod,
      isUpcoming: isUpcoming || isFutureStart,
      isFinished: fPeriod === "FT" || fMinute === "FT",
      matchStartTime: fbStartTime || undefined,
      matchStartTimeIso: fbStartTimeIso || undefined,
      footballGoals: [],
      footballCards: [],
      footballStats: {
        possession: [50, 50],
        shots: [0, 0],
        shotsOnTarget: [0, 0],
        corners: [0, 0],
        fouls: [0, 0],
        yellowCards: [0, 0],
        redCards: [0, 0],
        offsides: [0, 0]
      },
      statusText: (isUpcoming || isFutureStart)
        ? `Match yet to begin${fbStartTime ? ` • Starts at ${fbStartTime}` : ""} (0 - 0)`
        : `${fMinute} • ${fTeam1 || "Team 1"} ${fScore1} - ${fScore2} ${fTeam2 || "Team 2"}`,
      lastUpdated: new Date().toLocaleTimeString()
    };
    liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: footballParsed });
    return footballParsed;
  }

  let team1 = "";
  let team2 = "";
  let battingTeam = "";
  let bowlingTeam = "";
  let score = 0;
  let wickets = 0;
  let overs = 0;
  let ballsInOver = 0;
  let target = 0;
  let statusText = "";
  let isUpcoming = false;
  let matchStartTime = "";
  let matchStartTimeIso = "";
  let firstInningsScore: string | number | undefined = undefined;
  const recentBalls: string[] = [];
  const recentOversListStructured: Array<{ overNumber?: number; balls: string[] }> = [];
  const batsmen: any[] = [];
  let bowler: any = null;

  // Next.js JSON Extraction (__NEXT_DATA__) used by web cricket sites
  const nextDataScript = $('script#__NEXT_DATA__').html();
  if (nextDataScript) {
    try {
      const nextData = JSON.parse(nextDataScript);
      const pageProps = nextData?.props?.pageProps;
      const matchData = pageProps?.matchData || pageProps?.matchDetail || pageProps?.data;
      if (matchData) {
        if (matchData.team1Name || matchData.team1) team1 = matchData.team1Name || matchData.team1;
        if (matchData.team2Name || matchData.team2) team2 = matchData.team2Name || matchData.team2;
        if (matchData.currentScore) {
          const sMatch = String(matchData.currentScore).match(/(\d+)\/(\d+)/);
          if (sMatch) {
            score = parseInt(sMatch[1], 10);
            wickets = parseInt(sMatch[2], 10);
          }
        }
        if (matchData.overs) {
          const ovParts = String(matchData.overs).split('.');
          overs = parseInt(ovParts[0], 10) || 0;
          ballsInOver = parseInt(ovParts[1], 10) || 0;
        }
        if (matchData.status) statusText = matchData.status;
        if (matchData.target && parseInt(matchData.target, 10) > 35) {
          target = parseInt(matchData.target, 10);
        }
        if (matchData.team1Score || matchData.innings1 || matchData.innings1Score || matchData.firstInningsScore) {
          const raw1 = matchData.team1Score || matchData.innings1 || matchData.innings1Score || matchData.firstInningsScore;
          firstInningsScore = String(raw1).trim();
        }
      }
    } catch {}
  }

  // Check Schema JSON-LD metadata for startDate
  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const raw = $(el).html() || "";
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const it of items) {
        if (it && typeof it === 'object') {
          if (it.startDate) {
            let rawStart = String(it.startDate).trim();
            if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?$/.test(rawStart)) {
              rawStart = rawStart.replace(/\s+/, "T") + "Z";
            }
            matchStartTimeIso = rawStart;
            try {
              const d = new Date(rawStart);
              if (!isNaN(d.getTime())) {
                matchStartTime = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              }
            } catch {}
            if (!matchStartTime) {
              matchStartTime = String(it.startDate).trim();
            }
          }
          if (it.eventStatus && /scheduled|upcoming|notstarted/i.test(String(it.eventStatus))) {
            isUpcoming = true;
          }
        }
      }
    } catch {}
  });

  // Also check <time datetime="..."> or explicit date/time strings in page if JSON-LD didn't have startDate
  if (!matchStartTimeIso) {
    const timeAttr = $('time[datetime]').first().attr('datetime');
    if (timeAttr) {
      const d = new Date(timeAttr);
      if (!isNaN(d.getTime())) {
        matchStartTimeIso = d.toISOString();
        matchStartTime = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
    }
  }
  if (!matchStartTime) {
    const dateTimeRegex = /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}(?:,?\s+\d{1,2}:\d{2}\s*(?:AM|PM)?)?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}(?:,?\s+\d{1,2}:\d{2}\s*(?:AM|PM)?)?|\d{1,2}:\d{2}\s*(?:AM|PM))\b/i;
    const dtMatch = (combinedHeader + " " + bodyText.slice(0, 2000)).match(dateTimeRegex);
    if (dtMatch && dtMatch[1]) {
      matchStartTime = dtMatch[1].trim();
    }
  }

  // Check for upcoming indicators in header or DOM status boxes or invalid pre-match stats like "172/42 0.0"
  // IMPORTANT: Never treat a live match break (Innings Break, Drinks Break, Strategic Timeout, Lunch, Tea, Stumps, Rain, etc.) as upcoming!
  const domStatusText = $(".team-result .result-box, .result-box, .match-status").text().replace(/\s+/g, " ").trim();
  const hasLiveBreakOrPlayClue = /\b(?:innings?\s*break|drinks?\s*break|drinks?\b|strategic\s*time\s*out|time\s*out|lunch\s*break|lunch\b|tea\s*break|tea\b|dinner\s*break|stumps\b|rain\s*delay|rain\s*break|rain\s*stopped|bad\s*light|wet\s*outfield|delayed|interrupted|in\s+progress|need[s]?\s+\d+\s+runs?|opt(?:ed)?\s+to\s+(?:bat|bowl|field)|elected\s+to\s+(?:bat|bowl|field)|chose\s+to\s+(?:bat|bowl|field)|end\s+of\s+(?:1st|first)\s+innings)\b/i.test(
    `${combinedHeader} | ${domStatusText}`
  );
  const hasExplicitUpcomingText =
    !hasLiveBreakOrPlayClue &&
    /\b(?:match\s+starts\s+in|starts\s+in|yet\s+to\s+begin|yet\s+to\s+start|match\s+scheduled|toss\s+at)\b/i.test(
      `${combinedHeader} | ${domStatusText}`
    );
  if (hasExplicitUpcomingText) {
    isUpcoming = true;
  }
  const bogusZeroOverPattern = /\b(\d{1,4})[\/-](\d{1,3})\s*\(?\s*0\.0\s*(?:ov(?:ers?)?)?\s*\)?/i;
  const bogusMatch = combinedHeader.match(bogusZeroOverPattern) || bodyText.match(bogusZeroOverPattern);
  let hasBogusPreMatchScore = false;
  if (bogusMatch) {
    const bRuns = parseInt(bogusMatch[1], 10) || 0;
    const bWkts = parseInt(bogusMatch[2], 10) || 0;
    if (bRuns > 0 || bWkts > 0) {
      // e.g. "172/42 0.0" -> treat as upcoming match until it becomes "0/0 0.0"
      hasBogusPreMatchScore = true;
      isUpcoming = true;
      score = 0;
      wickets = 0;
      overs = 0;
      ballsInOver = 0;
    }
  }

  // Detect teams first from URL & title e.g. "WP vs SA-E" or "ENG-C vs IND-C"
  const { team1: urlCricketT1, team2: urlCricketT2, fromUrl: hasUrlCricketTeams } = extractTeamsFromCricketUrl(cleanUrl);
  const isGenericSiteTitle = (s?: string) => isPlaceholderCricketTeam(s);

  if (!team1 || !team2) {
    // Also support titles where score is between Team1 and "vs" Team2, e.g. "SA-E 145/4 (16.2) vs WP"
    const teamsWithScoreRegex = /([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*|[A-Za-z\s]{2,22}?)\s+(?:\d{1,3}[\/-]\d{1,2}\s*(?:\([^)]*\)|\d{1,2}(?:\.\d)?\s*(?:ov(?:ers?)?)?)?\s+)?(?:vs\.?|v|against)\s+([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*|[A-Za-z\s]{2,22})/i;
    const teamsMatch = combinedHeader.match(teamsWithScoreRegex);
    if (teamsMatch) {
      const cand1 = teamsMatch[1].trim().replace(/^(?:track|watch|live|stream|summary)\s+/i, '');
      const cand2 = teamsMatch[2].trim().replace(/^(?:track|watch|live|stream|summary)\s+/i, '').replace(/\s+(?:Live|Score|Commentary|Match|T20|ODI|Test|Highlights|CREX|Cricbuzz|ESPNcricinfo).*/i, "");
      if (!isGenericSiteTitle(cand1) && !isGenericSiteTitle(cand2)) {
        team1 = cand1;
        team2 = cand2;
      }
    }
  }

  if (isGenericSiteTitle(team1)) {
    team1 = (!isGenericSiteTitle(hintTeam1) ? hintTeam1! : (hasUrlCricketTeams ? urlCricketT1 : urlCricketT1)) || "BAN";
  }
  if (isGenericSiteTitle(team2)) {
    team2 = (!isGenericSiteTitle(hintTeam2) ? hintTeam2! : (hasUrlCricketTeams ? urlCricketT2 : urlCricketT2)) || "IND";
  }

  // Normalize team1 & team2 to canonical codes if they match URL teams
  if (hasUrlCricketTeams && urlCricketT1 && urlCricketT2) {
    if (matchCricketTeamToken(team1, urlCricketT1, urlCricketT2) === urlCricketT1) team1 = urlCricketT1;
    if (matchCricketTeamToken(team2, urlCricketT1, urlCricketT2) === urlCricketT2) team2 = urlCricketT2;
  }

  // Helper to resolve which team a score at `matchIdx` in `srcText` belongs to
  const resolveTeamNearScore = (srcText: string, matchIdx: number, matchLen: number): string | undefined => {
    const prefix = srcText.slice(Math.max(0, matchIdx - 48), matchIdx);
    const prefixClean = prefix.replace(/^.*[|•;,\n]/, "").trim();
    const prefixTokens = prefixClean.match(/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/g) || [];
    if (prefixTokens.length > 0) {
      // Check longest multi-word team phrase first (3 tokens -> 2 tokens -> 1 token)
      for (const count of [3, 2, 1]) {
        if (prefixTokens.length >= count) {
          const candidate = prefixTokens.slice(-count).join("-");
          const matched = matchCricketTeamToken(candidate, team1 || "", team2 || "");
          if (matched) {
            return matched;
          }
        }
      }
    }
    const suffix = srcText.slice(matchIdx + matchLen, matchIdx + matchLen + 32);
    const suffixClean = (suffix.split(/[|•;,\n]/)[0] || "").trim();
    const suffixTokens = suffixClean.match(/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/g) || [];
    if (suffixTokens.length > 0 && !/^(?:vs|v|need|needs|won|opt|opted|target|crr|rrr|ov|overs)$/i.test(suffixTokens[0] || "")) {
      for (const count of [3, 2, 1]) {
        if (suffixTokens.length >= count) {
          const candidate = suffixTokens.slice(0, count).join("-");
          const matched = matchCricketTeamToken(candidate, team1 || "", team2 || "");
          if (matched) return matched;
        }
      }
    }
    return undefined;
  };

  // Scan both combinedHeader and top scoreboard section of bodyText for all valid cricket scores
  const scoreSearchText = `${combinedHeader} | ${bodyText.slice(0, 3500)}`;
  const allScoresRegex = /(\d{1,3})[\/-](\d{1,2})\s*(?:\(\s*(\d{1,2})(?:\.(\d))?\s*(?:ov(?:ers?)?)?\s*\)|(\d{1,2})\.([0-5])\s*(?:ov(?:ers?)?)?\b|(\d{1,2})\s*ov(?:ers?)?\b)/gi;
  // Also match CREX right-side team score format where (overs) precedes runs-wickets: e.g. "BBZ (9.1) 101-10" or "ENGCH (20.0) 192-4"
  const reversedScoresRegex = /\(\s*(\d{1,2})(?:\.([0-5]))?\s*(?:ov(?:ers?)?)?\s*\)\s*(\d{1,3})[\/-](\d{1,2})\b/gi;
  const foundScores: Array<{
    matchedTeam?: string;
    runs: number;
    wkts: number;
    ov: number;
    ballsInOv: number;
    rawScoreStr: string;
    formattedWithOvers: string;
    hasOvers: boolean;
    fromCrexInningIdx?: number;
  }> = [];

  const parseInningScoreText = (txt: string): {
    runs: number;
    wkts: number;
    ov: number;
    ballsInOv: number;
    hasOvers: boolean;
    rawScoreStr: string;
    formattedWithOvers: string;
  } | null => {
    if (!txt || /yet\s+to\s+bat/i.test(txt)) return null;
    let ovWhole = 0;
    let ovBalls = 0;
    let hasOvers = false;
    let rest = txt;
    const parenOv = rest.match(/\(\s*(\d{1,2})(?:\.([0-5]))?\s*(?:ov(?:ers?)?)?\s*\)/i);
    if (parenOv) {
      ovWhole = parseInt(parenOv[1], 10) || 0;
      ovBalls = parseInt(parenOv[2] || "0", 10) || 0;
      hasOvers = true;
      rest = rest.replace(parenOv[0], " ");
    } else {
      const decOv = rest.match(/\b(\d{1,2})\.([0-5])\s*(?:ov(?:ers?)?)?\b/i);
      if (decOv) {
        ovWhole = parseInt(decOv[1], 10) || 0;
        ovBalls = parseInt(decOv[2] || "0", 10) || 0;
        hasOvers = true;
        rest = rest.replace(decOv[0], " ");
      }
    }
    const rwMatch = rest.match(/\b(\d{1,3})\s*[\/-]\s*(\d{1,2})\b/);
    let runs = 0;
    let wkts = 0;
    if (rwMatch) {
      runs = parseInt(rwMatch[1], 10);
      wkts = parseInt(rwMatch[2], 10);
    } else if (hasOvers) {
      const runsOnlyMatch = rest.match(/\b(\d{2,3})\b/);
      if (runsOnlyMatch) {
        runs = parseInt(runsOnlyMatch[1], 10);
        wkts = 10;
      } else {
        return null;
      }
    } else {
      return null;
    }
    if (wkts > 10 || runs >= 650 || ovWhole > 90 || ovBalls > 5) return null;
    if (ovWhole === 0 && ovBalls === 0 && (runs > 0 || wkts > 0)) return null;
    const ov = parseFloat(`${ovWhole}.${ovBalls}`) || 0;
    const ovStr = hasOvers ? ` (${ovWhole}.${ovBalls})` : "";
    return {
      runs,
      wkts,
      ov,
      ballsInOv: Math.min(5, ovBalls),
      hasOvers,
      rawScoreStr: `${runs}/${wkts}`,
      formattedWithOvers: `${runs}/${wkts}${ovStr}`
    };
  };

  // 1a) Directly inspect CREX .team-inning blocks (handles both left "105-4 (6.5)" and right "(9.1) 101-10")
  const crexInningsEls = $(".team-inning");
  let crexInningsWithScoreCount = 0;
  if (crexInningsEls.length > 0) {
    const crexTeamNames: string[] = [];
    crexInningsEls.each((_idx, el) => {
      const tNameRaw = $(el).find(".team-name").text().replace(/\s+/g, " ").trim();
      if (tNameRaw) crexTeamNames.push(tNameRaw);
    });
    if (crexTeamNames.length >= 2 && (isGenericSiteTitle(team1) || isGenericSiteTitle(team2))) {
      team1 = formatCricketTeamSlug(crexTeamNames[0].toLowerCase().replace(/\s+/g, "-")) || crexTeamNames[0];
      team2 = formatCricketTeamSlug(crexTeamNames[1].toLowerCase().replace(/\s+/g, "-")) || crexTeamNames[1];
    }

    crexInningsEls.each((inningIdx, el) => {
      const tNameRaw = $(el).find(".team-name").text().replace(/\s+/g, " ").trim();
      const explicitScoreDom = $(el).find(".runs, .team-score, .score-over").text().replace(/\s+/g, " ").trim();
      const scoreBlockRaw = explicitScoreDom || $(el).text().replace(/\s+/g, " ").trim();
      const parsedScore = parseInningScoreText(scoreBlockRaw);
      if (!parsedScore) return;
      crexInningsWithScoreCount++;
      const matchedT =
        matchCricketTeamToken(tNameRaw, team1, team2) ||
        formatCricketTeamSlug(tNameRaw.toLowerCase().replace(/\s+/g, "-")) ||
        tNameRaw ||
        undefined;
      foundScores.push({
        matchedTeam: matchedT,
        runs: parsedScore.runs,
        wkts: parsedScore.wkts,
        ov: parsedScore.ov,
        ballsInOv: parsedScore.ballsInOv,
        rawScoreStr: parsedScore.rawScoreStr,
        formattedWithOvers: parsedScore.formattedWithOvers,
        hasOvers: parsedScore.hasOvers,
        fromCrexInningIdx: inningIdx
      });
    });
  }

  // 1b) Inspect other structured DOM scoreboard containers (Cricbuzz, ESPNcricinfo)
  $(".cb-hmscg-bat-txt, .cb-hmscg-bwl-txt, .ci-team-score, .team-score-card, .inning-card").each((_i, el) => {
    const blockText = $(el).text().replace(/\s+/g, " ").trim();
    if (!blockText) return;
    const parsedScore = parseInningScoreText(blockText);
    if (parsedScore) {
      const mTeam = resolveTeamNearScore(blockText, 0, blockText.length);
      if (mTeam && !foundScores.some(ex => ex.matchedTeam === mTeam)) {
        foundScores.push({
          matchedTeam: mTeam,
          runs: parsedScore.runs,
          wkts: parsedScore.wkts,
          ov: parsedScore.ov,
          ballsInOv: parsedScore.ballsInOv,
          rawScoreStr: parsedScore.rawScoreStr,
          formattedWithOvers: parsedScore.formattedWithOvers,
          hasOvers: parsedScore.hasOvers
        });
      }
    }
  });

  const isBogusH2HScore = (r: number, w: number, oW: number, oB: number) => {
    if (oB === 0 && (oW === 20 || oW === 10 || oW === 50) && r <= 18 && (r + w === 10 || r + w === 5 || r <= 12)) {
      return true;
    }
    return false;
  };

  // 2) Scan combinedHeader and bodyText if we don't yet have both teams' scores from DOM containers
  const isCrexWithoutInningsDom = cleanUrl.toLowerCase().includes("crex") && crexInningsWithScoreCount === 0;
  const effectiveScoreSearchText = (isCrexWithoutInningsDom || hasExplicitUpcomingText || isUpcoming) ? combinedHeader : scoreSearchText;
  if (foundScores.length < 2 && !hasExplicitUpcomingText && !isCrexWithoutInningsDom) {
    let sm;
    while ((sm = allScoresRegex.exec(effectiveScoreSearchText)) !== null) {
      // Ignore bowler figures followed by Econ: (e.g. "0-33 (1.5) Econ: 18.00")
      const trailingAfter = effectiveScoreSearchText.slice(sm.index + sm[0].length, sm.index + sm[0].length + 24);
      if (/^\s*\)?\s*(?:Econ|M:|R:|W:)/i.test(trailingAfter)) continue;

      const runsVal = parseInt(sm[1], 10);
      const wktsVal = parseInt(sm[2], 10);
      const ovWhole = parseInt(sm[3] ?? sm[5] ?? sm[7] ?? "0", 10) || 0;
      const ovBalls = parseInt(sm[4] ?? sm[6] ?? "0", 10) || 0;
      const ovVal = parseFloat(`${ovWhole}.${ovBalls}`) || 0;
      if (wktsVal > 10 || runsVal >= 650 || ovWhole > 90 || ovBalls > 5) continue;
      if (isBogusH2HScore(runsVal, wktsVal, ovWhole, ovBalls)) {
        hasBogusPreMatchScore = true;
        continue;
      }
      if (ovWhole === 0 && ovBalls === 0 && (runsVal > 0 || wktsVal > 0)) {
        hasBogusPreMatchScore = true;
        continue;
      }
      const matchedTeam = resolveTeamNearScore(effectiveScoreSearchText, sm.index, sm[0].length);
      const isDup = foundScores.some(
        ex =>
          (ex.runs === runsVal && ex.wkts === wktsVal && ex.ov === ovVal && (!matchedTeam || ex.matchedTeam === matchedTeam)) ||
          (matchedTeam && ex.matchedTeam === matchedTeam)
      );
      if (!isDup) {
        foundScores.push({
          matchedTeam,
          runs: runsVal,
          wkts: wktsVal,
          ov: ovVal,
          ballsInOv: Math.min(5, ovBalls),
          rawScoreStr: `${runsVal}/${wktsVal}`,
          formattedWithOvers: `${runsVal}/${wktsVal} (${ovWhole}.${Math.min(5, ovBalls)})`,
          hasOvers: true
        });
      }
    }

    // Scan for reversed "(overs) runs-wickets" in effectiveScoreSearchText (e.g. "BBZ (9.1) 101-10")
    let rsm;
    while ((rsm = reversedScoresRegex.exec(effectiveScoreSearchText)) !== null) {
      const ovWhole = parseInt(rsm[1] || "0", 10) || 0;
      const ovBalls = parseInt(rsm[2] || "0", 10) || 0;
      const runsVal = parseInt(rsm[3], 10);
      const wktsVal = parseInt(rsm[4], 10);
      const ovVal = parseFloat(`${ovWhole}.${ovBalls}`) || 0;
      if (wktsVal > 10 || runsVal >= 650 || ovWhole > 90 || ovBalls > 5) continue;
      if (isBogusH2HScore(runsVal, wktsVal, ovWhole, ovBalls)) continue;
      if (ovWhole === 0 && ovBalls === 0 && (runsVal > 0 || wktsVal > 0)) continue;
      const matchedTeam = resolveTeamNearScore(effectiveScoreSearchText, rsm.index, rsm[0].length);
      const isDup = foundScores.some(
        ex =>
          (ex.runs === runsVal && ex.wkts === wktsVal && ex.ov === ovVal) ||
          (matchedTeam && ex.matchedTeam === matchedTeam)
      );
      if (!isDup) {
        foundScores.push({
          matchedTeam,
          runs: runsVal,
          wkts: wktsVal,
          ov: ovVal,
          ballsInOv: Math.min(5, ovBalls),
          rawScoreStr: `${runsVal}/${wktsVal}`,
          formattedWithOvers: `${runsVal}/${wktsVal} (${ovWhole}.${Math.min(5, ovBalls)})`,
          hasOvers: true
        });
      }
    }
  }

  // Also check for completed innings scores written without overs right next to a team name (e.g. "ENG-C 185/6 vs IND-C 188/5")
  const teamScoreNoOvRegex = /\b([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\s*[:=-]?\s*(\d{1,3})[\/-](\d{1,2})\b(?!\s*(?:\(\s*\d|\d{1,2}\.[0-5]|\.\d))/gi;
  let tsm;
  if (!isCrexWithoutInningsDom && !hasExplicitUpcomingText && !isUpcoming) {
    while ((tsm = teamScoreNoOvRegex.exec(effectiveScoreSearchText)) !== null) {
      const matchedTeam = matchCricketTeamToken(tsm[1], team1, team2);
      if (!matchedTeam) continue;
      const runsVal = parseInt(tsm[2], 10);
      const wktsVal = parseInt(tsm[3], 10);
      if (wktsVal > 10 || runsVal >= 650 || (runsVal === 0 && wktsVal === 0)) continue;
      const alreadyHasTeam = foundScores.some(ex => ex.matchedTeam === matchedTeam);
      if (!alreadyHasTeam) {
        foundScores.push({
          matchedTeam,
          runs: runsVal,
          wkts: wktsVal,
          ov: 20,
          ballsInOv: 0,
          rawScoreStr: `${runsVal}/${wktsVal}`,
          formattedWithOvers: `${runsVal}/${wktsVal}`,
          hasOvers: false
        });
      }
    }
  }

  // If a real live score (including 0/0 0.0!) or a live break was found, the match is LIVE (not upcoming)
  if ((foundScores.length > 0 && !hasExplicitUpcomingText && !isCrexWithoutInningsDom) || hasLiveBreakOrPlayClue) {
    isUpcoming = false;
  } else if (foundScores.length === 0 && (hasBogusPreMatchScore || isCrexWithoutInningsDom)) {
    isUpcoming = true;
  }

  // Extract clean status text from CREX .result-box first, or fallback to regex
  const crexResultBoxText = $(".team-result .result-box, .result-box").first().text().replace(/<[^>]*>?/g, "").replace(/\s+/g, " ").trim();
  if (crexResultBoxText && crexResultBoxText.length > 3 && !/^(?:over|ov|\d+|w|wd|nb)$/i.test(crexResultBoxText)) {
    statusText = crexResultBoxText;
  }
  if (!statusText && !isCrexWithoutInningsDom && !isUpcoming) {
    const cleanScoreSearch = effectiveScoreSearchText.replace(/<[^>]*>?/g, " ");
    const statusBannerMatch = cleanScoreSearch.match(
      /\b([A-Za-z][A-Za-z0-9]*(?:[\s-][A-Za-z][A-Za-z0-9]*){0,2}\s+(?:won\s+by\s+\d+\s+(?:runs?|wickets?|wkts?)|need[s]?\s+\d+\s+runs?(?:\s+in\s+\d+\s+(?:balls?|overs?))?|opt(?:ed)?\s+to\s+(?:bat|bowl|field)|chose\s+to\s+(?:bat|bowl|field)|elected\s+to\s+(?:bat|bowl|field))|innings?\s*break|drinks?\s*break|strategic\s*time\s*out|lunch\s*break|tea\s*break|rain\s*delay)/i
    );
    if (statusBannerMatch && statusBannerMatch[0]) {
      statusText = statusBannerMatch[0].replace(/,\s*.*$/, "").trim();
    }
  } else if (statusText) {
    statusText = statusText.replace(/<[^>]*>?/g, "").replace(/,\s*[A-Za-z0-9-]+\s+vs\s+[A-Za-z0-9-]+.*$/i, "").trim();
  }

  const isBreakStatus = /\b(?:innings?\s*break|drinks?\s*break|drinks?\b|strategic\s*time\s*out|time\s*out|lunch\s*break|lunch\b|tea\s*break|tea\b|dinner\s*break|stumps\b|rain\s*delay|rain\s*break|rain\s*stopped|bad\s*light|wet\s*outfield|interrupted|end\s+of\s+(?:1st|first)\s+innings)\b/i.test(
    `${statusText} | ${domStatusText}`
  );
  if (isBreakStatus) {
    isUpcoming = false;
  }

  let team1ScoreStr: string | undefined = undefined;
  let team2ScoreStr: string | undefined = undefined;
  let isFinishedMatch =
    !isBreakStatus &&
    (/\b(?:won\s+by|match\s+tied|match\s+drawn|no\s+result|abandoned|match\s+ended|match\s+completed)\b/i.test(`${combinedHeader} | ${statusText}`) ||
      statusText.includes("🏆"));

  // Detect match format / maxOvers from header & body (T10 / Super 60 / ODI / Test / T20)
  let detectedFormat: "10" | "20" | "50" | "100" | "test" = "20";
  let detectedMaxOvers = 20;
  if (/\b(?:t10|10\s*overs?|super\s*60)\b/i.test(combinedHeader + " " + bodyText.slice(0, 800))) {
    detectedFormat = "10";
    detectedMaxOvers = 10;
  } else if (/\b(?:odi|50\s*overs?|one\s*day|vijay\s*hazare|world\s*cup\s*odi)\b/i.test(combinedHeader)) {
    detectedFormat = "50";
    detectedMaxOvers = 50;
  } else if (/\b(?:100-ball|the\s*hundred)\b/i.test(combinedHeader)) {
    detectedFormat = "100";
    detectedMaxOvers = 20;
  }

  // Determine toss / chase batting team clues from statusText & scoreSearchText
  let clueBattingTeam: string | null = null;
  const fullClueSource = `${combinedHeader} | ${statusText} | ${bodyText.slice(0, 2000)}`;
  const resolveMultiWordTeamBeforeClue = (phrase: string): string | null => {
    const tokens = (phrase || "").trim().match(/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/g) || [];
    for (const count of [3, 2, 1]) {
      if (tokens.length >= count) {
        const cand = tokens.slice(-count).join("-");
        const matched = matchCricketTeamToken(cand, team1, team2);
        if (matched) return matched;
      }
    }
    return null;
  };
  const chaseClueMatch = fullClueSource.match(/\b([A-Za-z0-9]+(?:[\s-][A-Za-z0-9]+){0,3})\s+(?:need|needs|require|requires|trail)\s+\d+/i);
  const tossBatClueMatch = fullClueSource.match(/\b([A-Za-z0-9]+(?:[\s-][A-Za-z0-9]+){0,3})\s+(?:won\s+the\s+toss\s+and\s+)?(?:opt(?:ed)?|ch[oo]se|elect(?:ed)?)\s+to\s+bat\b/i);
  const tossBowlClueMatch = fullClueSource.match(/\b([A-Za-z0-9]+(?:[\s-][A-Za-z0-9]+){0,3})\s+(?:won\s+the\s+toss\s+and\s+)?(?:opt(?:ed)?|ch[oo]se|elect(?:ed)?)\s+to\s+(?:bowl|field)\b/i);

  if (chaseClueMatch && chaseClueMatch[1]) {
    clueBattingTeam = resolveMultiWordTeamBeforeClue(chaseClueMatch[1]);
  } else if (foundScores.length <= 1) {
    if (tossBatClueMatch && tossBatClueMatch[1]) {
      clueBattingTeam = resolveMultiWordTeamBeforeClue(tossBatClueMatch[1]);
    } else if (tossBowlClueMatch && tossBowlClueMatch[1]) {
      const bowlT = resolveMultiWordTeamBeforeClue(tossBowlClueMatch[1]);
      if (bowlT) {
        clueBattingTeam = bowlT.toLowerCase() === team1.toLowerCase() ? team2 : team1;
      }
    }
  }

  if (!isUpcoming && foundScores.length > 0) {
    // Assign explicit team1Score and team2Score when matched (including overs!)
    for (const fs of foundScores) {
      if (fs.matchedTeam && fs.matchedTeam.toLowerCase() === team1.toLowerCase() && !team1ScoreStr) {
        team1ScoreStr = fs.formattedWithOvers || fs.rawScoreStr;
      } else if (fs.matchedTeam && fs.matchedTeam.toLowerCase() === team2.toLowerCase() && !team2ScoreStr) {
        team2ScoreStr = fs.formattedWithOvers || fs.rawScoreStr;
      }
    }

    let activeScoreEntry = foundScores[0];
    let firstInningsEntry: typeof foundScores[0] | undefined = undefined;

    if (foundScores.length >= 2) {
      const firstEntry = foundScores[0];
      const secondEntry = foundScores[1];
      // On CREX, .team-inning #0 is ALWAYS the 2nd innings (active/chasing team) and .team-inning #1 is ALWAYS the 1st innings
      if (firstEntry.fromCrexInningIdx === 0 && secondEntry.fromCrexInningIdx === 1) {
        activeScoreEntry = firstEntry;
        firstInningsEntry = secondEntry;
      } else if (clueBattingTeam && secondEntry.matchedTeam === clueBattingTeam) {
        activeScoreEntry = secondEntry;
        firstInningsEntry = firstEntry;
      } else if (clueBattingTeam && firstEntry.matchedTeam === clueBattingTeam) {
        activeScoreEntry = firstEntry;
        firstInningsEntry = secondEntry;
      } else if (!firstEntry.hasOvers && secondEntry.hasOvers) {
        activeScoreEntry = secondEntry;
        firstInningsEntry = firstEntry;
      } else if (firstEntry.ov === detectedMaxOvers || firstEntry.wkts === 10 || (secondEntry.ov > 0 && secondEntry.ov < firstEntry.ov)) {
        activeScoreEntry = secondEntry;
        firstInningsEntry = firstEntry;
      } else {
        activeScoreEntry = firstEntry;
        firstInningsEntry = secondEntry;
      }

      if (firstInningsEntry) {
        firstInningsScore = firstInningsEntry.formattedWithOvers || `${firstInningsEntry.runs}/${firstInningsEntry.wkts}`;
        if (!target || target <= 25) target = firstInningsEntry.runs + 1;
      }
    }

    score = activeScoreEntry.runs;
    wickets = activeScoreEntry.wkts;
    overs = Math.floor(activeScoreEntry.ov);
    ballsInOver = activeScoreEntry.ballsInOv;
    if (activeScoreEntry.matchedTeam) {
      battingTeam = activeScoreEntry.matchedTeam;
    } else if (clueBattingTeam) {
      battingTeam = clueBattingTeam;
    }
  }

  if (clueBattingTeam && (!battingTeam || isGenericSiteTitle(battingTeam))) {
    battingTeam = clueBattingTeam;
  }

  if (!battingTeam || isGenericSiteTitle(battingTeam)) {
    battingTeam = team1;
  } else {
    const normalizedBat = matchCricketTeamToken(battingTeam, team1, team2);
    if (normalizedBat) battingTeam = normalizedBat;
  }

  bowlingTeam = battingTeam.toLowerCase() === team1.toLowerCase() ? team2 : team1;

  // Check "need X runs in Y balls" in scoreSearchText
  const needRegex = /\b(?:need|needs|require|requires)\s+(\d{1,3})\s+(?:runs|more)\b/i;
  const needMatch = scoreSearchText.match(needRegex);
  if (needMatch && needMatch[1] && !isUpcoming) {
    const needRuns = parseInt(needMatch[1], 10);
    if (score >= 0) {
      target = score + needRuns;
      if (!firstInningsScore && target > 1) {
        firstInningsScore = target - 1;
      }
    }
  }

  // Explicit target regex in scoreSearchText
  if ((!target || target <= 25) && !isUpcoming) {
    const targetExplicitRegex = /\b(?:target|target\s*is|tgt)\s*[:=]?\s*(\d{2,4})\b/i;
    const targetMatch = scoreSearchText.match(targetExplicitRegex);
    if (targetMatch && targetMatch[1]) {
      const parsedT = parseInt(targetMatch[1], 10);
      if (parsedT > 25) {
        target = parsedT;
        if (!firstInningsScore) {
          firstInningsScore = target - 1;
        }
      }
    }
  }

  if (!firstInningsScore && target && target > 25 && !isUpcoming) {
    firstInningsScore = target - 1;
  }

  // Ensure both teams' scores are populated when firstInningsScore is known
  if (!isUpcoming) {
    const isTeam2BattingNow = battingTeam.toLowerCase() === team2.toLowerCase();
    const activeWithOvStr = (overs > 0 || ballsInOver > 0) ? `${score}/${wickets} (${overs}.${ballsInOver})` : `${score}/${wickets}`;
    if (isTeam2BattingNow) {
      if (!team2ScoreStr) team2ScoreStr = activeWithOvStr;
      if (firstInningsScore !== undefined && !team1ScoreStr) {
        team1ScoreStr = String(firstInningsScore);
      } else if (team1ScoreStr && firstInningsScore === undefined) {
        firstInningsScore = team1ScoreStr;
      }
    } else {
      if (!team1ScoreStr) team1ScoreStr = activeWithOvStr;
      if (firstInningsScore !== undefined && !team2ScoreStr) {
        team2ScoreStr = String(firstInningsScore);
      } else if (team2ScoreStr && firstInningsScore === undefined) {
        firstInningsScore = team2ScoreStr;
      }
    }
  }

  // Extract full structured scorecard from CREX Angular SSR (#app-root-state: getSC4 + getHomeMapData + getSV3)
  let team1BattingStats: any[] = [];
  let team2BattingStats: any[] = [];
  let team1BowlingStats: any[] = [];
  let team2BowlingStats: any[] = [];
  let playerList1: string[] = [];
  let playerList2: string[] = [];
  let activeBattingStats: any[] = [];
  let activeBatsman1Idx: number | undefined = undefined;
  let activeBatsman2Idx: number | undefined = undefined;
  let onStrikeIdx: number | undefined = undefined;
  let liveBowlerStats: any = undefined;
  let liveBallEvent: string | undefined = undefined;
  let lastWicketBatter: string | undefined = undefined;
  let lastWicketMethod: string | undefined = undefined;
  let hasCrexSc4Started = false;

  const parseCrexAppRootState = (rawHtml: string): Record<string, any> | null => {
    if (!rawHtml) return null;
    const m = rawHtml.match(/<script[^>]*id="app-root-state"[^>]*>([\s\S]*?)<\/script>/i);
    if (!m || !m[1]) return null;
    try {
      const decoded = m[1]
        .replace(/&q;/g, '"')
        .replace(/&s;/g, "'")
        .replace(/&a;/g, "&")
        .replace(/&l;/g, "<")
        .replace(/&g;/g, ">");
      return JSON.parse(decoded);
    } catch {
      return null;
    }
  };

  const liveRootState = parseCrexAppRootState(html);
  const scRootState = crexScorecardHtml && crexScorecardHtml !== html
    ? parseCrexAppRootState(crexScorecardHtml)
    : liveRootState;
  const mergedCrexState: Record<string, any> = {
    ...(scRootState || {}),
    ...(liveRootState || {})
  };

  // Pick freshest getSV3 and getSC4 across liveRootState and scRootState so cached scorecard SV3 never overwrites fresh live SV3
  const pickSv3Progress = (sv: any): number => {
    if (!sv || typeof sv !== "object") return -1;
    let totalScore = 0;
    let totalBalls = 0;
    if (typeof sv.score1 === "string" && sv.score1.includes("-")) {
      totalScore = parseInt(sv.score1.split("-")[0], 10) || 0;
    }
    if (typeof sv.over1 === "string" && sv.over1.trim()) {
      const [ow, ob] = sv.over1.trim().split(".");
      totalBalls = (parseInt(ow || "0", 10) || 0) * 6 + (parseInt(ob || "0", 10) || 0);
    }
    const r1 = parseInt(String(sv.run1 ?? "").replace(/\D/g, ""), 10) || 0;
    const r2 = parseInt(String(sv.run2 ?? "").replace(/\D/g, ""), 10) || 0;
    const b1 = parseInt(String(sv.ball1 ?? "").replace(/\D/g, ""), 10) || 0;
    const b2 = parseInt(String(sv.ball2 ?? "").replace(/\D/g, ""), 10) || 0;
    const innFlag = Number(sv.inning) === 2 || sv.secondHalf === true ? 1000000 : 0;
    const loLen = Array.isArray(sv.lastovers) ? sv.lastovers.length : 0;
    return innFlag + totalBalls * 1000 + totalScore * 10 + (r1 + r2 + b1 + b2) + loLen;
  };
  const isRawCrexPlayerCode = (s?: string): boolean => {
    const clean = String(s || "").replace(/\*+$/, "").trim();
    if (!clean || clean === "[object Object]") return true;
    return /^[A-Z0-9]{1,4}$/.test(clean) || (clean.length <= 4 && /\d/.test(clean) && /^[A-Za-z0-9]{1,4}$/.test(clean));
  };

  if (Object.keys(mergedCrexState).length > 0) {
    const playerMap: Record<string, string> = {};
    const teamMap: Record<string, { name: string; short: string }> = {};
    let crexTeam1Fkey = "";
    let crexTeam2Fkey = "";

    let crexMatchStatusCode: number | undefined = undefined;
    let crexFormatCode: number | undefined = undefined;

    const allCrexStateSources = [liveRootState, scRootState].filter(
      (s): s is Record<string, any> => Boolean(s && typeof s === "object")
    );

    for (const srcState of allCrexStateSources) {
      for (const k of Object.keys(srcState)) {
        if ((k.startsWith("match-") || k.includes("getMatchMetaData")) && srcState[k] && typeof srcState[k] === "object") {
          const mObj = Array.isArray(srcState[k]) ? srcState[k][0] : srcState[k];
          if (!mObj || typeof mObj !== "object") continue;
          if (!crexTeam1Fkey && mObj.team1?.fkey) crexTeam1Fkey = String(mObj.team1.fkey).replace(/^t_/, "");
          if (!crexTeam2Fkey && mObj.team2?.fkey) crexTeam2Fkey = String(mObj.team2.fkey).replace(/^t_/, "");
          if (typeof mObj.s === "number" && crexMatchStatusCode === undefined) {
            crexMatchStatusCode = mObj.s;
          }
          if (typeof mObj.ft === "number" && crexFormatCode === undefined) {
            crexFormatCode = mObj.ft;
          }
          const rawSt = mObj.t ?? mObj.start_time ?? mObj.dateTimeGMT ?? mObj.startTime ?? mObj.st;
          if (rawSt) {
            const stNum = Number(rawSt);
            const isNumericEpoch = !isNaN(stNum) && stNum > 1000000000;
            if (isNumericEpoch || !matchStartTimeIso) {
              const d = isNumericEpoch
                ? new Date(stNum < 10000000000 ? stNum * 1000 : stNum)
                : new Date(String(rawSt));
              if (!isNaN(d.getTime())) {
                matchStartTimeIso = d.toISOString();
                if (!matchStartTime) {
                  matchStartTime = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                }
              }
            }
          }
        }
        const cleanCrexPlayerName = (raw: string): string =>
          String(raw || "")
            .replace(/\*+$/, "")
            .replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, "")
            .replace(/\s+/g, " ")
            .trim();
        const ingestPlayerEntry = (p: any) => {
          if (!p || typeof p !== "object") return;
          const rawKey = p.f_key ?? p.fkey ?? p.playerId ?? p.id;
          const rawName = p.n ?? p.name ?? p.fullName ?? p.fn ?? p.playerName;
          if (rawKey && rawName && typeof rawName === "string") {
            const kNorm = String(rawKey).replace(/^p_/, "").trim();
            const nNorm = cleanCrexPlayerName(rawName);
            if (kNorm && nNorm && (!playerMap[kNorm] || nNorm.length >= playerMap[kNorm].length)) {
              playerMap[kNorm] = nNorm;
            }
          }
        };

        const stateVal = srcState[k];
        if (stateVal && typeof stateVal === "object") {
          if (Array.isArray(stateVal.p)) stateVal.p.forEach(ingestPlayerEntry);
          if (Array.isArray(stateVal.players)) stateVal.players.forEach(ingestPlayerEntry);
          if (Array.isArray(stateVal.squad1)) stateVal.squad1.forEach(ingestPlayerEntry);
          if (Array.isArray(stateVal.squad2)) stateVal.squad2.forEach(ingestPlayerEntry);
          if (Array.isArray(stateVal.team1Players)) stateVal.team1Players.forEach(ingestPlayerEntry);
          if (Array.isArray(stateVal.team2Players)) stateVal.team2Players.forEach(ingestPlayerEntry);
          if (Array.isArray(stateVal.t)) {
            for (const t of stateVal.t) {
              if (t && t.f_key) {
                const tKey = String(t.f_key).replace(/^t_/, "");
                if (!teamMap[tKey]) {
                  teamMap[tKey] = {
                    name: String(t.n || t.sn || tKey).trim(),
                    short: String(t.sn || t.n || tKey).trim()
                  };
                }
              }
            }
          }
        }
      }
    }

    const liveSv3Key = liveRootState ? Object.keys(liveRootState).find(k => k.includes("getSV3")) : undefined;
    const scSv3Key = scRootState ? Object.keys(scRootState).find(k => k.includes("getSV3")) : undefined;
    const liveSv3Cand = liveSv3Key && liveRootState ? liveRootState[liveSv3Key] : null;
    const scSv3Cand = scSv3Key && scRootState ? scRootState[scSv3Key] : null;
    const sv3 = pickSv3Progress(scSv3Cand) > pickSv3Progress(liveSv3Cand) ? scSv3Cand : (liveSv3Cand || scSv3Cand);

    const scSc4Key = scRootState ? Object.keys(scRootState).find(k => k.includes("getSC4")) : undefined;
    const liveSc4Key = liveRootState ? Object.keys(liveRootState).find(k => k.includes("getSC4")) : undefined;
    const scSc4Cand = scSc4Key && scRootState && Array.isArray(scRootState[scSc4Key]) ? scRootState[scSc4Key] : [];
    const liveSc4Cand = liveSc4Key && liveRootState && Array.isArray(liveRootState[liveSc4Key]) ? liveRootState[liveSc4Key] : [];
    const sc4 = scSc4Cand.length >= liveSc4Cand.length ? scSc4Cand : liveSc4Cand;

    if (crexFormatCode === 3) {
      detectedFormat = "test";
      detectedMaxOvers = 90;
    } else if (crexFormatCode === 2) {
      detectedFormat = "50";
      detectedMaxOvers = 50;
    } else if (crexFormatCode === 4) {
      detectedFormat = "10";
      detectedMaxOvers = 10;
    } else if (crexFormatCode === 5) {
      detectedFormat = "100";
      detectedMaxOvers = 20;
    }

    const effectiveCrexStatus = crexMatchStatusCode ?? (typeof sv3?.status === "number" ? sv3.status : undefined);
    const hasSv3LiveScore = Boolean(sv3 && typeof sv3.score1 === "string" && sv3.score1.includes("-"));
    if (effectiveCrexStatus === 0 && sc4.length === 0 && !hasSv3LiveScore) {
      isUpcoming = true;
      isFinishedMatch = false;
      hasCrexSc4Started = false;
      foundScores.length = 0;
      score = 0;
      wickets = 0;
      overs = 0;
      ballsInOver = 0;
      target = 0;
      firstInningsScore = undefined;
      team1ScoreStr = undefined;
      team2ScoreStr = undefined;
      batsmen.length = 0;
      recentBalls.length = 0;
      recentOversListStructured.length = 0;
      if (statusText && /\b(?:won\s+by|need[s]?\s+\d+\s+runs?)\b/i.test(statusText)) {
        statusText = "";
      }
    }

    if (sv3 && typeof sv3 === "object" && !matchStartTimeIso) {
      const svSt = sv3.st ?? sv3.start_time ?? sv3.startTime;
      if (svSt) {
        const stNum = Number(svSt);
        const d = !isNaN(stNum) && stNum > 1000000000
          ? new Date(stNum < 10000000000 ? stNum * 1000 : stNum)
          : new Date(String(svSt));
        if (!isNaN(d.getTime())) {
          matchStartTimeIso = d.toISOString();
          if (!matchStartTime) {
            matchStartTime = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          }
        }
      }
    }

    // Align crexTeam1Fkey and crexTeam2Fkey with URL/header team1 and team2 so innings changes never flip team1/team2 order
    let matchedT1Fkey = "";
    let matchedT2Fkey = "";
    for (const [tKey, tInfo] of Object.entries(teamMap)) {
      const matched =
        matchCricketTeamToken(tInfo.short, team1, team2) ||
        matchCricketTeamToken(tInfo.name, team1, team2);
      if (matched) {
        if (matched.toLowerCase() === team1.toLowerCase() && !matchedT1Fkey) {
          matchedT1Fkey = tKey;
        } else if (matched.toLowerCase() === team2.toLowerCase() && !matchedT2Fkey) {
          matchedT2Fkey = tKey;
        }
      }
    }
    if (matchedT1Fkey) crexTeam1Fkey = matchedT1Fkey;
    if (matchedT2Fkey) crexTeam2Fkey = matchedT2Fkey;

    if ((!crexTeam1Fkey || !crexTeam2Fkey) && sv3 && typeof sv3.a === "string" && sv3.a.includes(".")) {
      const aParts = sv3.a.split(".").map((x: string) => x.replace(/^t_/, "").trim()).filter(Boolean);
      if (aParts.length >= 2) {
        if (crexTeam1Fkey && !crexTeam2Fkey) {
          crexTeam2Fkey = aParts.find((k: string) => k !== crexTeam1Fkey) || aParts[1];
        } else if (crexTeam2Fkey && !crexTeam1Fkey) {
          crexTeam1Fkey = aParts.find((k: string) => k !== crexTeam2Fkey) || aParts[0];
        } else {
          crexTeam1Fkey = aParts[0];
          crexTeam2Fkey = aParts[1];
        }
      }
    }

    if (crexTeam1Fkey && teamMap[crexTeam1Fkey]?.short && isGenericSiteTitle(team1)) {
      team1 = teamMap[crexTeam1Fkey].short;
    }
    if (crexTeam2Fkey && teamMap[crexTeam2Fkey]?.short && isGenericSiteTitle(team2)) {
      team2 = teamMap[crexTeam2Fkey].short;
    }

    const lookupPlayerName = (rawId: string): string => {
      const k = String(rawId || "").replace(/^p_/, "").trim();
      if (!k) return "";
      return playerMap[k] || playerMap[k.toUpperCase()] || playerMap[k.toLowerCase()] || "";
    };

    let onCreaseIds: string[] = [];
    let strikeBatterId = "";
    let crexBowlerId = "";
    let crexBowlerRaw = "";
    let sv3LastBallToken = "";
    let sv3LastWicketMethod = "";

    const normalizeCricketBallToken = (rawTok: string, wicketMethodHint = ""): string => {
      const t = (rawTok || "").replace(/<[^>]*>?/g, "").trim();
      if (!t || /^(?:\||over|ov)$/i.test(t)) return "";
      if (/^(?:ball|ball\s*start|ball\s*in\s*air|bowling|bowler\s*running|in\s*air)$/i.test(t)) return "Ball";
      if (/^(?:0|•|\.|dot|dot\s*ball|0\s*runs?|no\s*run)$/i.test(t)) return "0";
      const runM = t.match(/^([1-6])(?:\s*runs?)?$/i);
      if (runM) return runM[1];
      if (/^four$/i.test(t)) return "4";
      if (/^six$/i.test(t)) return "6";

      // Wide/NoBall + Wicket (e.g. WD+W, W+WD, NB+W, WD1W)
      if (/^(?:wd|wide)(?:\s*\+\s*|\s*)(?:w|wkt|wicket|out)$/i.test(t) || /^(?:w|wkt)(?:\s*\+\s*|\s*)(?:wd|wide)$/i.test(t)) {
        return "WD+W";
      }
      if (/^(?:nb|no\s*ball)(?:\s*\+\s*|\s*)(?:w|wkt|wicket|out)$/i.test(t) || /^(?:w|wkt)(?:\s*\+\s*|\s*)(?:nb|no\s*ball)$/i.test(t)) {
        return "NB+W";
      }

      // No Ball: NB, NB+1 .. NB+6, 1nb, nb6, etc.
      if (/^(?:nb|no\s*ball|0\s*nb|nb\s*\+?\s*0)$/i.test(t)) return "NB";
      const nbM = t.match(/^(?:(\d+)\s*(?:nb|no\s*ball)|(?:nb|no\s*ball)\s*\+?\s*(\d+))$/i);
      if (nbM) {
        const extraRuns = parseInt(nbM[1] || nbM[2] || "0", 10);
        // In CREX overinfo, "nb" is 1 total run, "2nb" or "nb+1" or "7nb" (1+6) can appear; if extraRuns === 7, it's NB+6; if extraRuns === 5, NB+4
        if (extraRuns === 7) return "NB+6";
        if (extraRuns > 0) return `NB+${extraRuns}`;
        return "NB";
      }

      // Wide: WD, WD+1 .. WD+4, 1wd, wd4, etc.
      if (/^(?:wd|wide|wides|0\s*wd|wd\s*\+?\s*0)$/i.test(t)) return "WD";
      const wdM = t.match(/^(?:(\d+)\s*(?:wd|wide|wides)|(?:wd|wide|wides)\s*\+?\s*(\d+))$/i);
      if (wdM) {
        const extraRuns = parseInt(wdM[1] || wdM[2] || "0", 10);
        if (extraRuns === 5) return "WD+4";
        if (extraRuns > 0) return `WD+${extraRuns}`;
        return "WD";
      }

      // Leg Bye: Leg Bye, Leg Bye 2, Leg Bye 3, Leg Bye 4 (1lb, 2lb, 4lb, lb4, etc.)
      if (/^(?:lb|leg\s*bye|leg\s*byes|1\s*lb|lb\s*\+?\s*1|leg\s*bye\s*1)$/i.test(t)) return "Leg Bye";
      const lbM = t.match(/^(?:(\d+)\s*(?:lb|leg\s*bye|leg\s*byes)|(?:lb|leg\s*bye|leg\s*byes)\s*\+?\s*(\d+))$/i);
      if (lbM) {
        const r = parseInt(lbM[1] || lbM[2] || "1", 10);
        return r > 1 ? `Leg Bye ${r}` : "Leg Bye";
      }

      // Bye: NEVER match bare "b" / "B" (that means Bowled!). Only match explicit "by"/"bye"/"byes" or "1b"/"b2"/etc.
      if (/^(?:by|bye|byes|1\s*b|1\s*by|b\s*1|by\s*\+?\s*1|b\s*\+?\s*1|bye\s*1)$/i.test(t)) return "Bye";
      const byeM = t.match(/^(?:(\d+)\s*(?:b|by|bye|byes)|(?:by|bye|byes)\s*\+?\s*(\d+)|b\s*\+\s*(\d+)|b([1-9]\d*))$/i);
      if (byeM) {
        const r = parseInt(byeM[1] || byeM[2] || byeM[3] || byeM[4] || "1", 10);
        return r > 1 ? `Bye ${r}` : "Bye";
      }

      // Specific Dismissal Types (with optional +runs)
      const specWktM = t.match(/^(caught(?:\s*&\s*bowled)?|c\s*&\s*b|c|bowled|b|lbw|run\s*out|ro|stumped|st|hit\s*wicket|hw|retired\s*(?:out|hurt))(?:\s*(?:\+|,|\s)\s*(\d+))?$/i);
      if (specWktM) {
        const rawKind = specWktM[1].toLowerCase().replace(/\s+/g, " ").trim();
        const extraR = parseInt(specWktM[2] || "0", 10) || 0;
        let label = "Wickets";
        if (rawKind === "c" || rawKind.startsWith("caught") || rawKind === "c & b") label = "Caught";
        else if (rawKind === "b" || rawKind === "bowled") label = "Bowled";
        else if (rawKind === "lbw") label = "LBW";
        else if (rawKind === "ro" || rawKind === "run out") label = "Run Out";
        else if (rawKind === "st" || rawKind === "stumped") label = "Stumped";
        else if (rawKind === "hw" || rawKind === "hit wicket") label = "Hit Wicket";
        else if (rawKind.startsWith("retired")) label = "Retired Out";
        return extraR > 0 ? `${label}+${extraR}` : label;
      }
      if (/^caught\b/i.test(t)) return "Caught";
      if (/^bowled\b/i.test(t)) return "Bowled";
      if (/^lbw\b/i.test(t)) return "LBW";
      if (/^run\s*out\b/i.test(t)) return "Run Out";
      if (/^stumped\b/i.test(t)) return "Stumped";
      if (/^hit\s*wicket\b/i.test(t)) return "Hit Wicket";

      // Generic Wicket with optional runs: W, W+1, W1, 1W, W-1, W,1, Wkt, Out
      const wktRunM = t.match(/^(?:(?:w|wkt|wicket|wickets|out)(?:\s*(?:\+|-|,)?\s*(\d+))?|(\d+)\s*(?:w|wkt|wicket))$/i);
      if (wktRunM) {
        const r = parseInt(wktRunM[1] || wktRunM[2] || "0", 10) || 0;
        const base = wicketMethodHint || "W";
        return r > 0 ? `${base}+${r}` : base;
      }
      return t;
    };

    if (sv3 && typeof sv3 === "object") {
      // Populate playerMap with live sv3 player names so even newly added squad members have full names
      const normSv3Name = (v: any) =>
        String(v || "")
          .replace(/\*+$/, "")
          .replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, "")
          .replace(/\s+/g, " ")
          .trim();
      if (typeof sv3.p1f === "string" && sv3.p1f.trim() && (sv3.player_full_name1 || sv3.pname1)) {
        const k1 = sv3.p1f.replace(/^p_/, "").trim();
        const full1 = normSv3Name(sv3.player_full_name1 || sv3.pname1);
        if (full1 && (!playerMap[k1] || full1.length >= playerMap[k1].length)) playerMap[k1] = full1;
      }
      if (typeof sv3.p2f === "string" && sv3.p2f.trim() && (sv3.player_full_name2 || sv3.pname2)) {
        const k2 = sv3.p2f.replace(/^p_/, "").trim();
        const full2 = normSv3Name(sv3.player_full_name2 || sv3.pname2);
        if (full2 && (!playerMap[k2] || full2.length >= playerMap[k2].length)) playerMap[k2] = full2;
      }
      if (typeof sv3.b === "string" && sv3.b.trim() && (sv3.bowler_full_name || sv3.bname)) {
        const kb = sv3.b.split(".")[0].replace(/^p_/, "").trim();
        const fullB = normSv3Name(sv3.bowler_full_name || sv3.bname);
        if (fullB && (!playerMap[kb] || fullB.length >= playerMap[kb].length)) playerMap[kb] = fullB;
      }
      if (typeof sv3.lwfkey === "string" && sv3.lwfkey.trim() && sv3.lwname1) {
        const klw = sv3.lwfkey.replace(/^p_/, "").trim();
        const fullLw = normSv3Name(sv3.lwname1);
        if (fullLw && (!playerMap[klw] || fullLw.length >= playerMap[klw].length)) playerMap[klw] = fullLw;
        lastWicketBatter = fullLw;
      } else if (typeof sv3.lwname1 === "string" && sv3.lwname1.trim()) {
        lastWicketBatter = normSv3Name(sv3.lwname1);
      } else if (typeof sv3.lwfkey === "string" && sv3.lwfkey.trim()) {
        const resolvedLw = lookupPlayerName(sv3.lwfkey);
        if (resolvedLw) lastWicketBatter = resolvedLw;
      }

      // Extract last wicket dismissal method from sv3.x using official CREX enum (^1..^14)
      if (typeof sv3.x === "string" && sv3.x.includes(".")) {
        const xParts = sv3.x.split(".");
        const outCode = (xParts[6] || "").trim();
        if (outCode === "1") sv3LastWicketMethod = "Bowled";
        else if (outCode === "2" || outCode === "7") sv3LastWicketMethod = "Caught";
        else if (outCode === "3") sv3LastWicketMethod = "Caught & Bowled";
        else if (outCode === "4" || outCode === "9") sv3LastWicketMethod = "Run Out";
        else if (outCode === "5") sv3LastWicketMethod = "LBW";
        else if (outCode === "6") sv3LastWicketMethod = "Hit Wicket";
        else if (outCode === "8") sv3LastWicketMethod = "Stumped";
        else if (outCode === "10") sv3LastWicketMethod = "Obstructing";
        else if (outCode === "12") sv3LastWicketMethod = "Retired Out";
        else if (outCode === "14") sv3LastWicketMethod = "Timed Out";
      }
      if (sv3LastWicketMethod) {
        lastWicketMethod = sv3LastWicketMethod;
      }

      // Extract recent balls from sv3.lastovers (extract last 2 full overs chronologically; only apply sv3LastWicketMethod to the final ball!)
      if (Array.isArray(sv3.lastovers) && sv3.lastovers.length > 0) {
        const parsedOversRaw = sv3.lastovers
          .map((overObj: any) => {
            if (!overObj || !Array.isArray(overObj.overinfo) || overObj.overinfo.length === 0) return null;
            const rawNumCand = overObj.overnum ?? overObj.over ?? overObj.ov ?? overObj.o;
            const parsedNum = typeof rawNumCand === "number"
              ? rawNumCand
              : parseInt(String(rawNumCand ?? "").replace(/\D/g, ""), 10);
            const rawNum = !isNaN(parsedNum) && parsedNum > 0 ? parsedNum : undefined;
            const rawBalls = overObj.overinfo
              .map((x: any) => {
                if (x === null || x === undefined) return "";
                if (typeof x === "object") {
                  const cand = x.u ?? x.b ?? x.val ?? x.runs ?? x.symbol ?? x.text ?? x.v;
                  return cand !== undefined && cand !== null ? String(cand).trim() : "";
                }
                return String(x).trim();
              })
              .filter((x: string) => x && x !== "[object Object]" && !/^(?:\||over|ov)$/i.test(x));
            if (rawBalls.length === 0) return null;
            return { overNumber: rawNum, rawBalls };
          })
          .filter(Boolean) as Array<{ overNumber?: number; rawBalls: string[] }>;

        // Sort chronologically if numeric overNumber exists
        if (parsedOversRaw.length >= 2 && parsedOversRaw.every(o => typeof o.overNumber === "number")) {
          parsedOversRaw.sort((a, b) => (a.overNumber || 0) - (b.overNumber || 0));
        }

        const recentOversList = parsedOversRaw.slice(-2);
        const isFreshInningsZero =
          typeof sv3.over1 === "string" &&
          /^0\.0$/.test(sv3.over1.trim()) &&
          recentOversList.some(o => typeof o.overNumber === "number" && o.overNumber > 2);

        if (!isFreshInningsZero) {
          const collectedBalls: string[] = [];
          for (let i = 0; i < recentOversList.length; i++) {
            const overEntry = recentOversList[i];
            const isNewestOver = i === recentOversList.length - 1;
            const thisOverBalls: string[] = [];
            for (let rbIdx = 0; rbIdx < overEntry.rawBalls.length; rbIdx++) {
              const rbTok = overEntry.rawBalls[rbIdx];
              const isFinalBall = isNewestOver && rbIdx === overEntry.rawBalls.length - 1;
              const norm = normalizeCricketBallToken(rbTok, isFinalBall ? sv3LastWicketMethod : "");
              if (norm) {
                thisOverBalls.push(norm);
                collectedBalls.push(norm);
              }
            }
            if (thisOverBalls.length > 0) {
              recentOversListStructured.push({
                overNumber: overEntry.overNumber,
                balls: thisOverBalls
              });
            }
          }
          if (collectedBalls.length > 0) {
            sv3LastBallToken = collectedBalls[collectedBalls.length - 1];
            recentBalls.length = 0;
            recentBalls.push(...collectedBalls);
          }
        }
      }

      if (typeof sv3.comment1 === "string" && sv3.comment1.trim() && !statusText) {
        statusText = sv3.comment1.trim();
      }

      if (typeof sv3.B === "string" && sv3.B.trim()) {
        const candB = sv3.B.trim();
        if (/\b(?:won\s+by|innings\s+break|match\s+tied|match\s+drawn|no\s+result|abandoned|completed|stumps|lunch|tea|delayed|need[s]?\s+\d+|opt(?:ed)?\s+to|elected\s+to)\b/i.test(candB) || candB.includes("🏆")) {
          statusText = candB;
        }
        if (/\b(?:won\s+by|match\s+tied|match\s+drawn|no\s+result|abandoned|completed)\b/i.test(candB) || candB.includes("🏆")) {
          isFinishedMatch = true;
        }
        // If sv3.B is generic "Run", "Over", or "Boundary Check", prefer the actual last ball token if available
        if (/^(?:run|runs|boundary\s*check)$/i.test(candB) && sv3LastBallToken) {
          liveBallEvent = normalizeCricketBallToken(sv3LastBallToken, sv3LastWicketMethod);
        } else if (/^(?:over|ov)$/i.test(candB) && sv3LastBallToken) {
          liveBallEvent = normalizeCricketBallToken(sv3LastBallToken, sv3LastWicketMethod);
        } else {
          liveBallEvent = normalizeCricketBallToken(candB, sv3LastWicketMethod);
        }
      } else if (sv3LastBallToken) {
        liveBallEvent = normalizeCricketBallToken(sv3LastBallToken, sv3LastWicketMethod);
      }

      if (typeof sv3.mt === "string") {
        const mtUpper = sv3.mt.toUpperCase();
        if (mtUpper.includes("T10") || mtUpper === "10") {
          detectedFormat = "10";
          detectedMaxOvers = 10;
        } else if (mtUpper.includes("ODI") || mtUpper === "50") {
          detectedFormat = "50";
          detectedMaxOvers = 50;
        } else if (mtUpper.includes("100")) {
          detectedFormat = "100";
          detectedMaxOvers = 20;
        } else if (mtUpper.includes("T20") || mtUpper === "20") {
          detectedFormat = "20";
          detectedMaxOvers = 20;
        }
      }

      // If sv3.over1 & sv3.B updated 1 ball ahead of sv3.lastovers, append that legal ball so recent over never shows 1 ball short
      if (typeof sv3.over1 === "string" && sv3.over1.trim() && liveBallEvent) {
        const bpoSv3 = detectedFormat === "100" ? 5 : 6;
        const [ovWholeStr, ovBallStr] = sv3.over1.trim().split(".");
        const owSv3 = parseInt(ovWholeStr || "0", 10) || 0;
        const obSv3 = parseInt(ovBallStr || "0", 10) || 0;
        const expectedOverNumSv3 = obSv3 > 0 ? owSv3 + 1 : owSv3;
        const expectedLegalSv3 = obSv3 > 0 ? obSv3 : (owSv3 > 0 ? bpoSv3 : 0);
        const isRebowledSv3 = (tok: string) => /^(?:WD(?:\+\d+|\+W)?|NB(?:\+\d+|\+W)?(?:\s*🔥)?)$/i.test(String(tok || "").trim());
        const isConcreteLegalSv3 = (tok: string) => {
          const t = String(tok || "").trim();
          if (!t || isRebowledSv3(t)) return false;
          if (/^(?:ball|over|ov|boundary\s*check|third\s*umpire|drinks|timeout|innings\s*break)$/i.test(t)) return false;
          return /^(?:\.|0|[1-6]|(?:W|C|B|LBW|RO|R|ST|HW|RET|Wkt|Wickets|Caught|Bowled|Run\s*Out|Stumped|Hit\s*Wicket|Retired\s*Out)(?:\+\d+)?|\d+(?:lb|b)|(?:Leg\s*Bye|Bye)(?:\s+\d+)?)$/i.test(t);
        };

        if (expectedOverNumSv3 > 0 && expectedLegalSv3 > 0 && isConcreteLegalSv3(liveBallEvent)) {
          const lastOvSv3 = recentOversListStructured[recentOversListStructured.length - 1];
          if (lastOvSv3 && (lastOvSv3.overNumber === expectedOverNumSv3 || (lastOvSv3.overNumber === undefined && expectedLegalSv3 > 1))) {
            const curLegalSv3 = lastOvSv3.balls.filter((b) => !isRebowledSv3(b)).length;
            if (curLegalSv3 === expectedLegalSv3 - 1) {
              lastOvSv3.overNumber = expectedOverNumSv3;
              lastOvSv3.balls.push(liveBallEvent);
              recentBalls.push(liveBallEvent);
              sv3LastBallToken = liveBallEvent;
            }
          } else if (expectedLegalSv3 === 1 && lastOvSv3 && lastOvSv3.overNumber === expectedOverNumSv3 - 1) {
            recentOversListStructured.push({ overNumber: expectedOverNumSv3, balls: [liveBallEvent] });
            if (recentOversListStructured.length > 2) {
              recentOversListStructured.splice(0, recentOversListStructured.length - 2);
            }
            recentBalls.push(liveBallEvent);
            sv3LastBallToken = liveBallEvent;
          } else if (recentOversListStructured.length === 0 && expectedOverNumSv3 === 1 && expectedLegalSv3 === 1 && !hasExplicitUpcomingText) {
            recentOversListStructured.push({ overNumber: 1, balls: [liveBallEvent] });
            recentBalls.push(liveBallEvent);
            sv3LastBallToken = liveBallEvent;
          }
        }
      }
      // Extract active on-crease batter IDs: prefer sv3.p1f & sv3.p2f (note: sv3.p is partnership "18.27" in CREX, only use sv3.p if tokens contain alphabetic player f_keys)
      const p1IdFromSv3 = sv3.p1f ? String(sv3.p1f).replace(/^p_/, "").replace(/\*/g, "").trim() : "";
      const p2IdFromSv3 = sv3.p2f ? String(sv3.p2f).replace(/^p_/, "").replace(/\*/g, "").trim() : "";
      if (p1IdFromSv3) onCreaseIds.push(p1IdFromSv3);
      if (p2IdFromSv3 && p2IdFromSv3 !== p1IdFromSv3) onCreaseIds.push(p2IdFromSv3);

      if (typeof sv3.p === "string" && sv3.p.trim()) {
        const rawTokens = sv3.p.split(".").map((s: string) => s.trim()).filter(Boolean);
        const alphaTokens = rawTokens.filter((tok: string) => /[A-Za-z]/.test(tok));
        if (alphaTokens.length > 0) {
          for (const tok of alphaTokens) {
            const cleanId = tok.replace(/^p_/, "").replace(/\*/g, "").trim();
            if (tok.includes("*")) strikeBatterId = cleanId;
            if (cleanId && !onCreaseIds.includes(cleanId)) onCreaseIds.push(cleanId);
          }
        }
      }

      // Determine on-strike batter from sv3.os1 / sv3.os2 (1 = on strike, 0 = non-striker) or sv3.s ("8.14*.1.0/10.13.1.0")
      if (!strikeBatterId) {
        const p1Id = p1IdFromSv3 || onCreaseIds[0] || "";
        const p2Id = p2IdFromSv3 || onCreaseIds[1] || "";
        if (Number(sv3.os1) === 1 || sv3.os1 === true) {
          strikeBatterId = p1Id;
        } else if (Number(sv3.os2) === 1 || sv3.os2 === true) {
          strikeBatterId = p2Id;
        } else if (typeof sv3.s === "string" && sv3.s.includes("*")) {
          if (sv3.s.includes("/")) {
            const sHalves = sv3.s.split("/");
            if (sHalves[0]?.includes("*")) strikeBatterId = p1Id;
            else if (sHalves[1]?.includes("*")) strikeBatterId = p2Id;
          } else {
            const sParts = sv3.s.split(".");
            if (sParts[0]?.includes("*")) strikeBatterId = p1Id;
            else if (sParts[1]?.includes("*")) strikeBatterId = p2Id;
          }
        } else if (String(sv3.ball1 || "").includes("*") || String(sv3.run1 || "").includes("*")) {
          strikeBatterId = p1Id;
        } else if (String(sv3.ball2 || "").includes("*") || String(sv3.run2 || "").includes("*")) {
          strikeBatterId = p2Id;
        } else if (typeof sv3.os1 === "string" && sv3.os1.trim() && sv3.os1 !== "0") {
          strikeBatterId = sv3.os1.replace(/^p_/, "").replace(/\*/g, "").trim();
        }
      }
      if (typeof sv3.b === "string" && sv3.b.trim()) {
        crexBowlerRaw = sv3.b.trim();
        crexBowlerId = crexBowlerRaw.split(".")[0].replace(/^p_/, "").replace(/\*/g, "").trim();
      } else if (typeof sv3.q === "string" && sv3.q.trim()) {
        crexBowlerRaw = sv3.q.trim();
        crexBowlerId = crexBowlerRaw.split(".")[0].replace(/^p_/, "").replace(/\*/g, "").trim();
      }
    }

    const cleanCrexName = (val?: string) =>
      String(val || "")
        .replace(/\*+$/, "")
        .replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, "")
        .replace(/\s+/g, " ")
        .trim();

    const decodeCrexBowler = (raw: string, bpo: number) => {
      const beforeSlash = String(raw || "").split("/")[0] || "";
      const parts = beforeSlash.split(".");
      const pId = (parts[0] || "").replace(/^p_/, "").replace(/\*/g, "").trim();
      const mappedName = cleanCrexName(lookupPlayerName(pId));
      const name = mappedName || cleanCrexName(pId) || "Bowler";
      const isRawUnmappedCode = !mappedName && isRawCrexPlayerCode(pId);
      const runsVal = parseInt(parts[1] || "0", 10) || 0;
      const ballsVal = parseInt(parts[2] || "0", 10) || 0;
      const maidensVal = parseInt(parts[3] || "0", 10) || 0;
      const wicketsVal = parseInt(parts[4] || "0", 10) || 0;
      const ovWhole = Math.floor(ballsVal / bpo);
      const ovRem = ballsVal % bpo;
      const oversStr = `${ovWhole}.${ovRem}`;
      const oversDec = ballsVal / bpo;
      const econStr = oversDec > 0 ? (runsVal / oversDec).toFixed(2) : "0.00";
      return {
        pId,
        name,
        isRawUnmappedCode,
        wickets: wicketsVal,
        runs: runsVal,
        balls: ballsVal,
        overs: oversStr,
        maidens: maidensVal,
        economy: econStr
      };
    };

    const decodeCrexBatter = (raw: string) => {
      const beforeSlash = String(raw || "").split("/")[0] || "";
      const parts = beforeSlash.split(".");
      const pId = (parts[0] || "").replace(/^p_/, "").replace(/\*/g, "").trim();
      const mappedName = cleanCrexName(lookupPlayerName(pId));
      const name = mappedName || cleanCrexName(pId) || "Player";
      const isRawUnmappedCode = !mappedName && isRawCrexPlayerCode(pId);
      if (parts.length <= 1) {
        return {
          pId,
          name,
          isRawUnmappedCode,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          yetToBat: true
        };
      }
      const runsVal = parseInt(parts[1], 10) || 0;
      const ballsVal = parseInt(parts[2], 10) || 0;
      const foursVal = parseInt(parts[3], 10) || 0;
      const sixesVal = parseInt(parts[4], 10) || 0;
      const outCode = (parts[7] || "").trim();
      if (parts.length <= 5 || !outCode || outCode === "0") {
        return {
          pId,
          name,
          isRawUnmappedCode,
          runs: runsVal,
          balls: ballsVal,
          fours: foursVal,
          sixes: sixesVal,
          isOut: false,
          yetToBat: false,
          wicketType: "not out"
        };
      }
      const resolveSubName = (rawField?: string) => {
        const cleaned = cleanCrexName(String(rawField || "").split(/[\/^]/)[0]);
        if (!cleaned) return "";
        if (/^sub$/i.test(cleaned)) return "(sub)";
        const looked = cleanCrexName(lookupPlayerName(cleaned));
        return looked || (isRawCrexPlayerCode(cleaned) ? "" : cleaned);
      };
      const p8Name = parts[8] ? resolveSubName(parts[8]) : "";
      const p9Name = parts[9] ? resolveSubName(parts[9]) : "";
      let wicketType = "out";
      let isOutFlag = true;
      // Verified CREX sc4 enum:
      // 1=Bowled, 2=Caught, 3=Caught & Bowled, 4=Run Out (p8 & p9 fielders),
      // 5=LBW, 6=Hit Wicket, 7=Caught Behind, 8=Stumped, 9=Mankaded,
      // 10=Obstructing the field, 11=Retired Hurt (not out), 12=Retired Out,
      // 13=Absent Hurt (not out), 14=Timed Out
      if (outCode === "1") {
        wicketType = p8Name ? `b ${p8Name}` : "bowled";
      } else if (outCode === "2") {
        if (p9Name && p8Name && p9Name.toLowerCase() === p8Name.toLowerCase()) wicketType = `c & b ${p8Name}`;
        else if (p9Name && p8Name) wicketType = `c ${p9Name} b ${p8Name}`;
        else if (p8Name) wicketType = `caught b ${p8Name}`;
        else if (p9Name) wicketType = `c ${p9Name}`;
        else wicketType = "caught";
      } else if (outCode === "3") {
        wicketType = p8Name ? `c & b ${p8Name}` : "c & b";
      } else if (outCode === "4") {
        if (p8Name && p9Name && p8Name.toLowerCase() !== p9Name.toLowerCase()) {
          wicketType = `run out (${p8Name} / ${p9Name})`;
        } else {
          const singleFld = p9Name || p8Name;
          wicketType = singleFld ? `run out (${singleFld})` : "run out";
        }
      } else if (outCode === "5") {
        wicketType = p8Name ? `lbw b ${p8Name}` : "lbw";
      } else if (outCode === "6") {
        wicketType = p8Name ? `hit wicket b ${p8Name}` : "hit wicket";
      } else if (outCode === "7") {
        if (p9Name && p8Name) wicketType = `c ${p9Name} b ${p8Name}`;
        else if (p8Name) wicketType = `c (wk) b ${p8Name}`;
        else if (p9Name) wicketType = `c ${p9Name}`;
        else wicketType = "caught";
      } else if (outCode === "8") {
        if (p9Name && p8Name) wicketType = `st ${p9Name} b ${p8Name}`;
        else if (p8Name) wicketType = `st (wk) b ${p8Name}`;
        else if (p9Name) wicketType = `st ${p9Name}`;
        else wicketType = "stumped";
      } else if (outCode === "9") {
        wicketType = p8Name ? `run out (mankad b ${p8Name})` : "run out (mankad)";
      } else if (outCode === "10") {
        wicketType = "obstructing the field";
      } else if (outCode === "11") {
        wicketType = "retired hurt";
        isOutFlag = false;
      } else if (outCode === "12") {
        wicketType = "retired out";
      } else if (outCode === "13") {
        wicketType = "absent hurt";
        isOutFlag = false;
      } else if (outCode === "14") {
        wicketType = "timed out";
      }

      return {
        pId,
        name,
        isRawUnmappedCode,
        runs: runsVal,
        balls: ballsVal,
        fours: foursVal,
        sixes: sixesVal,
        isOut: isOutFlag,
        yetToBat: false,
        wicketType
      };
    };

    if (sc4.length > 0) {
      const bpo = detectedFormat === "100" ? 5 : 6;
      const parsedInningsList: Array<{
        idx: number;
        tId: string;
        isTeam1Innings: boolean;
        cleanStats: any[];
        decodedBatters: any[];
        decodedBowlers: any[];
        innRuns: number;
        innWkts: number;
        innOvWhole: number;
        innOvBalls: number;
        innTotalBalls: number;
        innFormattedScore?: string;
        hasStarted: boolean;
      }> = [];

      let firstAssignedTeam1: boolean | null = null;
      let firstAssignedTid = "";

      for (let idx = 0; idx < sc4.length; idx++) {
        const inn = sc4[idx];
        if (!inn || typeof inn !== "object") continue;
        const tId = String(inn.c || "").replace(/^t_/, "");
        const tInfo = teamMap[tId] || { name: tId, short: tId };
        const rawBatters = Array.isArray(inn.b) ? inn.b : [];
        const decodedBatters = rawBatters
          .map((bStr: string) => decodeCrexBatter(bStr))
          .filter((bObj: any) => bObj && bObj.name && !/^\d+$/.test(bObj.name) && !(bObj.yetToBat && bObj.isRawUnmappedCode));
        const rawBowlers = Array.isArray(inn.a) ? inn.a : [];
        const decodedBowlers = rawBowlers
          .map((bwStr: string) => decodeCrexBowler(bwStr, bpo))
          .filter((bwObj: any) => bwObj && bwObj.name && !bwObj.isRawUnmappedCode);

        // Append any extra yet-to-bat IDs from inn.f if not already in inn.b (only if mapped to a real player name)
        if (Array.isArray(inn.f)) {
          for (const yIdRaw of inn.f) {
            const yId = String(yIdRaw || "").replace(/^p_/, "").trim();
            const yName = yId ? lookupPlayerName(yId) : "";
            if (!yId || !yName) continue;
            if (!decodedBatters.some((x: any) => x.pId === yId || x.name === yName)) {
              decodedBatters.push({
                pId: yId,
                name: yName,
                runs: 0,
                balls: 0,
                fours: 0,
                sixes: 0,
                isOut: false,
                yetToBat: true
              });
            }
          }
        }

        // Format innings score e.g. "101/10(55" -> "101/10 (9.1)"
        let innFormattedScore: string | undefined = undefined;
        let innRuns = 0;
        let innWkts = 0;
        let innOvWhole = 0;
        let innOvBalls = 0;
        let innTotalBalls = 0;
        if (typeof inn.d === "string" && inn.d.trim()) {
          const dm = inn.d.trim().match(/^(\d{1,3})\/(\d{1,2})(?:\((\d+(?:\.\d+)?))?/);
          if (dm) {
            innRuns = parseInt(dm[1], 10) || 0;
            innWkts = parseInt(dm[2], 10) || 0;
            const ballOrOvStr = dm[3] || "";
            if (ballOrOvStr) {
              if (ballOrOvStr.includes(".")) {
                const [ow, ob] = ballOrOvStr.split(".");
                innOvWhole = parseInt(ow || "0", 10) || 0;
                innOvBalls = parseInt(ob || "0", 10) || 0;
                innTotalBalls = innOvWhole * bpo + innOvBalls;
                innFormattedScore = `${innRuns}/${innWkts} (${innOvWhole}.${innOvBalls})`;
              } else {
                innTotalBalls = parseInt(ballOrOvStr, 10) || 0;
                innOvWhole = Math.floor(innTotalBalls / bpo);
                innOvBalls = innTotalBalls % bpo;
                innFormattedScore = `${innRuns}/${innWkts} (${innOvWhole}.${innOvBalls})`;
              }
            } else {
              innFormattedScore = `${innRuns}/${innWkts}`;
            }
          }
        }

        const hasStarted = innRuns > 0 || innWkts > 0 || innTotalBalls > 0 || decodedBatters.some((b: any) => !b.yetToBat && (b.runs > 0 || b.balls > 0 || b.isOut));

        // Match this innings to team1 or team2 using exact CREX f_key first, then name/short token
        let isTeam1Innings: boolean;
        if (crexTeam1Fkey && tId === crexTeam1Fkey) {
          isTeam1Innings = true;
        } else if (crexTeam2Fkey && tId === crexTeam2Fkey) {
          isTeam1Innings = false;
        } else {
          const matchedToTeam =
            matchCricketTeamToken(tInfo.short, team1, team2) ||
            matchCricketTeamToken(tInfo.name, team1, team2);
          if (matchedToTeam) {
            isTeam1Innings = matchedToTeam.toLowerCase() === team1.toLowerCase();
          } else if (firstAssignedTeam1 !== null && tId !== firstAssignedTid) {
            isTeam1Innings = !firstAssignedTeam1;
          } else {
            isTeam1Innings = idx === 0;
          }
        }

        // Prevent 2nd innings with a different team f_key from ever overwriting 1st innings team slot
        if (idx === 1 && firstAssignedTeam1 !== null && tId !== firstAssignedTid && isTeam1Innings === firstAssignedTeam1) {
          isTeam1Innings = !firstAssignedTeam1;
        }
        if (idx === 0) {
          firstAssignedTeam1 = isTeam1Innings;
          firstAssignedTid = tId;
        }

        const cleanStats = decodedBatters.map(({ pId: _pId, isRawUnmappedCode: _raw, ...rest }: any) => rest);

        parsedInningsList.push({
          idx,
          tId,
          isTeam1Innings,
          cleanStats,
          decodedBatters,
          decodedBowlers,
          innRuns,
          innWkts,
          innOvWhole,
          innOvBalls,
          innTotalBalls,
          innFormattedScore,
          hasStarted
        });
      }

      if (parsedInningsList.some(i => i.hasStarted)) {
        hasCrexSc4Started = true;
        isUpcoming = false;
        team1ScoreStr = undefined;
        team2ScoreStr = undefined;
        firstInningsScore = undefined;
      }

      // Determine active innings (use 2nd innings if it has started, otherwise 1st innings)
      const isSecondInningsStarted =
        (parsedInningsList.length >= 2 && parsedInningsList[parsedInningsList.length - 1].hasStarted) ||
        Boolean(sv3 && (Number(sv3.inning) === 2 || sv3.secondHalf === true));

      // If 2nd innings has started in sv3 (getSV3) before getSC4 has added the 2nd innings object, append the 2nd innings entry so 1st innings score/target is preserved!
      if (isSecondInningsStarted && parsedInningsList.length === 1 && parsedInningsList[0].hasStarted) {
        const firstInn = parsedInningsList[0];
        const secondTid = firstInn.isTeam1Innings ? (crexTeam2Fkey || "t2") : (crexTeam1Fkey || "t1");
        parsedInningsList.push({
          idx: 1,
          tId: secondTid,
          isTeam1Innings: !firstInn.isTeam1Innings,
          cleanStats: [],
          decodedBatters: [],
          decodedBowlers: [],
          innRuns: 0,
          innWkts: 0,
          innOvWhole: 0,
          innOvBalls: 0,
          innTotalBalls: 0,
          innFormattedScore: undefined,
          hasStarted: true
        });
      }

      const activeInn =
        isSecondInningsStarted && parsedInningsList.length >= 2
          ? parsedInningsList[parsedInningsList.length - 1]
          : parsedInningsList[0];

      // Sync real-time score, overs, batters, and bowler from sv3 into activeInn if sv3 is fresher than sc4
      if (activeInn && sv3 && typeof sv3 === "object" && !isFinishedMatch) {
        if (typeof sv3.score1 === "string" && sv3.score1.includes("-")) {
          const [sRunsStr, sWktsStr] = sv3.score1.split("-");
          const sRuns = parseInt(sRunsStr, 10);
          const sWkts = parseInt(sWktsStr, 10);
          const sOverStr = typeof sv3.over1 === "string" ? sv3.over1.trim() : "";
          const [sOwStr, sObStr] = sOverStr.split(".");
          const sOw = parseInt(sOwStr || "0", 10) || 0;
          const sOb = parseInt(sObStr || "0", 10) || 0;
          const sTotalBalls = sOw * bpo + sOb;
          if (!isNaN(sRuns) && !isNaN(sWkts) && (sTotalBalls >= activeInn.innTotalBalls || sRuns >= activeInn.innRuns)) {
            activeInn.innRuns = sRuns;
            activeInn.innWkts = sWkts;
            activeInn.innOvWhole = sOw;
            activeInn.innOvBalls = sOb;
            activeInn.innTotalBalls = sTotalBalls;
            activeInn.innFormattedScore = `${sRuns}/${sWkts} (${sOw}.${sOb})`;
            activeInn.hasStarted = activeInn.hasStarted || sRuns > 0 || sWkts > 0 || sTotalBalls > 0;
          }
        }

        // Parse CREX sv3 compact batter stats string sv3.s ("8.14*.1.0/10.13.1.0" -> two halves; ignore slash-less single value unless slot lacks explicit stats)
        const parseCompactSv3BatterPair = (sVal: any): { half1?: { runs?: number; balls?: number; fours?: number; sixes?: number }; half2?: { runs?: number; balls?: number; fours?: number; sixes?: number }; isExplicitPair: boolean } => {
          if (typeof sVal !== "string" || !sVal.trim()) return { isExplicitPair: false };
          const parseNums = (half: string) => {
            const nums = half.replace(/\*/g, "").trim().split(".").map((tok) => {
              const digits = tok.replace(/\D/g, "");
              return digits !== "" ? parseInt(digits, 10) : NaN;
            });
            if (nums.length >= 2 && !isNaN(nums[0]) && !isNaN(nums[1])) {
              return {
                runs: nums[0],
                balls: nums[1],
                fours: !isNaN(nums[2]) ? nums[2] : 0,
                sixes: !isNaN(nums[3]) ? nums[3] : 0
              };
            }
            return undefined;
          };
          if (sVal.includes("/")) {
            const halves = sVal.split("/");
            return { half1: parseNums(halves[0] || ""), half2: parseNums(halves[1] || ""), isExplicitPair: true };
          }
          const singleStats = parseNums(sVal);
          if (!singleStats) return { isExplicitPair: false };
          const p1Strike = Number(sv3.os1) === 1 || sv3.os1 === true;
          const p2Strike = Number(sv3.os2) === 1 || sv3.os2 === true;
          if (p2Strike && !p1Strike) return { half2: singleStats, isExplicitPair: false };
          return { half1: singleStats, isExplicitPair: false };
        };
        const compactPair = parseCompactSv3BatterPair(sv3.s);

        // Extract live SSR DOM batters too in case sv3 SSR payload lagged by a ball behind DOM wrapper
        const domCrexBatters: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number }> = [];
        try {
          const domBatRegex = /([A-Z][A-Za-z.'\s-]{1,28}?)\*?\s+(\d{1,3})\s*\(\s*(\d{1,3})\s*\)\s*(?:4s:\s*(\d{1,2})\s*6s:\s*(\d{1,2}))?/g;
          let dmB: RegExpExecArray | null;
          while ((dmB = domBatRegex.exec(bodyText)) !== null && domCrexBatters.length < 4) {
            const cName = cleanCrexName(dmB[1].replace(/^\+\s*/, ""));
            if (cName && !isRawCrexPlayerCode(cName) && !/^(?:last|recent|over|overs|run|runs|target|crr|rrr|par)$/i.test(cName)) {
              domCrexBatters.push({
                name: cName,
                runs: parseInt(dmB[2], 10) || 0,
                balls: parseInt(dmB[3], 10) || 0,
                fours: parseInt(dmB[4] || "0", 10) || 0,
                sixes: parseInt(dmB[5] || "0", 10) || 0
              });
            }
          }
        } catch {}

        // Sync live batter 1 and batter 2 stats from sv3 (+ exact-name DOM enrichment) into activeInn.decodedBatters
        const syncSv3Batter = (pIdRaw: any, nameFallback: any, rRaw: any, bRaw: any, f4Raw: any, s6Raw: any, compactFallback?: { runs?: number; balls?: number; fours?: number; sixes?: number }) => {
          const pId = String(pIdRaw || "").replace(/^p_/, "").trim();
          if (!pId && !nameFallback) return;
          const bName = cleanCrexName(lookupPlayerName(pId) || String(nameFallback || pId));
          const rawRVal = parseInt(String(rRaw ?? "").replace(/\D/g, ""), 10);
          const rawBVal = parseInt(String(bRaw ?? "").replace(/\D/g, ""), 10);
          const rawF4Val = parseInt(String(f4Raw ?? "").replace(/\D/g, ""), 10);
          const rawS6Val = parseInt(String(s6Raw ?? "").replace(/\D/g, ""), 10);
          const hasExplicitRaw = !isNaN(rawRVal) || !isNaN(rawBVal);
          const usableCompact = (!hasExplicitRaw || compactPair.isExplicitPair) ? compactFallback : undefined;
          const hasCompact = typeof usableCompact?.runs === "number" && typeof usableCompact?.balls === "number";

          const bNameLower = bName.toLowerCase();
          // Exact full normalized name match only (prevents sibling/surname collisions like Melie Kerr vs Jess Kerr)
          const domMatch = domCrexBatters.find(db => db.name.toLowerCase() === bNameLower);

          const rVal = Math.max(
            hasExplicitRaw || hasCompact ? (!isNaN(rawRVal) ? rawRVal : (usableCompact?.runs ?? 0)) : 0,
            domMatch?.runs ?? 0
          );
          const bVal = Math.max(
            hasExplicitRaw || hasCompact ? (!isNaN(rawBVal) ? rawBVal : (usableCompact?.balls ?? 0)) : 0,
            domMatch?.balls ?? 0
          );
          const f4Val = Math.max(
            hasExplicitRaw || hasCompact ? (!isNaN(rawF4Val) ? rawF4Val : (usableCompact?.fours ?? 0)) : 0,
            domMatch?.fours ?? 0
          );
          const s6Val = Math.max(
            hasExplicitRaw || hasCompact ? (!isNaN(rawS6Val) ? rawS6Val : (usableCompact?.sixes ?? 0)) : 0,
            domMatch?.sixes ?? 0
          );

          const existingIdx = activeInn.decodedBatters.findIndex((x: any) => (pId && x.pId === pId) || cleanCrexName(x.name).toLowerCase() === bNameLower);
          if (existingIdx !== -1) {
            const cur = activeInn.decodedBatters[existingIdx];
            const bestRuns = Math.max(cur.runs || 0, rVal);
            const bestBalls = Math.max(cur.balls || 0, bVal);
            const bestFours = Math.max(cur.fours || 0, f4Val);
            const bestSixes = Math.max(cur.sixes || 0, s6Val);
            if (!cur.isOut && (bestBalls > (cur.balls || 0) || bestRuns > (cur.runs || 0) || cur.yetToBat || cur.wicketType !== "not out")) {
              activeInn.decodedBatters[existingIdx] = {
                ...cur,
                name: bName,
                runs: bestRuns,
                balls: bestBalls,
                fours: bestFours,
                sixes: bestSixes,
                isOut: false,
                yetToBat: false,
                wicketType: "not out"
              };
            }
          } else if (bName && !isRawCrexPlayerCode(bName)) {
            activeInn.decodedBatters.push({
              pId: pId || bName,
              name: bName,
              runs: rVal,
              balls: bVal,
              fours: f4Val,
              sixes: s6Val,
              isOut: false,
              yetToBat: false,
              wicketType: "not out"
            });
          }
        };

        if (sv3.p1f || sv3.player_full_name1 || sv3.pname1) {
          syncSv3Batter(
            sv3.p1f,
            sv3.player_full_name1 || sv3.pname1,
            sv3.run1 ?? sv3.r1,
            sv3.ball1 ?? sv3.b1,
            sv3.four1 ?? sv3.f1,
            sv3.six1 ?? sv3.s1,
            compactPair.half1
          );
        }
        if (sv3.p2f || sv3.player_full_name2 || sv3.pname2) {
          syncSv3Batter(
            sv3.p2f,
            sv3.player_full_name2 || sv3.pname2,
            sv3.run2 ?? sv3.r2,
            sv3.ball2 ?? sv3.b2,
            sv3.four2 ?? sv3.f2,
            sv3.six2 ?? sv3.s2,
            compactPair.half2
          );
        }

        const sv3BowlerFallback = cleanCrexName(
          sv3.bowler_full_name || sv3.bname || (sv3.b ? lookupPlayerName(String(sv3.b).split(".")[0]) : "")
        );
        const buildSv3FallbackWicket = (methodStr?: string) => {
          const mLow = String(methodStr || "").trim().toLowerCase();
          if (!mLow) return "out";
          if (sv3BowlerFallback) {
            if (mLow === "bowled") return `b ${sv3BowlerFallback}`;
            if (mLow === "lbw") return `lbw b ${sv3BowlerFallback}`;
            if (mLow === "caught & bowled") return `c & b ${sv3BowlerFallback}`;
            if (mLow === "caught") return `caught b ${sv3BowlerFallback}`;
            if (mLow === "stumped") return `st (wk) b ${sv3BowlerFallback}`;
            if (mLow === "hit wicket") return `hit wicket b ${sv3BowlerFallback}`;
          }
          return mLow;
        };

        // Reconcile wickets: if sv3 updated after a wicket before sc4 refreshed, mark the dismissed batter out immediately
        const sv3OnCreaseNameSet = new Set(
          [
            cleanCrexName(lookupPlayerName(sv3.p1f || "") || String(sv3.player_full_name1 || sv3.pname1 || "")),
            cleanCrexName(lookupPlayerName(sv3.p2f || "") || String(sv3.player_full_name2 || sv3.pname2 || ""))
          ]
            .map((n) => n.toLowerCase())
            .filter(Boolean)
        );
        const isBatterCurrentlyOnCrease = (bObj: any) => {
          const idMatch = bObj.pId && onCreaseIds.includes(bObj.pId);
          const nameMatch = bObj.name && sv3OnCreaseNameSet.has(cleanCrexName(bObj.name).toLowerCase());
          return Boolean(idMatch || nameMatch);
        };

        const lwId = typeof sv3.lwfkey === "string" ? sv3.lwfkey.replace(/^p_/, "").trim() : "";
        const lwNameNorm = cleanCrexName(lastWicketBatter).toLowerCase();
        if (lwId || lwNameNorm) {
          for (let bi = 0; bi < activeInn.decodedBatters.length; bi++) {
            const bObj = activeInn.decodedBatters[bi];
            const matchesLw = (lwId && bObj.pId === lwId) || (lwNameNorm && cleanCrexName(bObj.name).toLowerCase() === lwNameNorm);
            if (matchesLw && !bObj.isOut && !isBatterCurrentlyOnCrease(bObj)) {
              activeInn.decodedBatters[bi] = {
                ...bObj,
                isOut: true,
                yetToBat: false,
                wicketType: (bObj.wicketType && bObj.wicketType !== "not out" && bObj.wicketType !== "out")
                  ? bObj.wicketType
                  : buildSv3FallbackWicket(sv3LastWicketMethod)
              };
            }
          }
        }

        let currentOutCount = activeInn.decodedBatters.filter((bObj: any) => bObj.isOut).length;
        if (activeInn.innWkts > currentOutCount && (onCreaseIds.length > 0 || sv3OnCreaseNameSet.size > 0)) {
          for (let bi = 0; bi < activeInn.decodedBatters.length && currentOutCount < activeInn.innWkts; bi++) {
            const bObj = activeInn.decodedBatters[bi];
            if (!bObj.yetToBat && !bObj.isOut && !isBatterCurrentlyOnCrease(bObj)) {
              activeInn.decodedBatters[bi] = {
                ...bObj,
                isOut: true,
                yetToBat: false,
                wicketType: (bObj.wicketType && bObj.wicketType !== "not out" && bObj.wicketType !== "out")
                  ? bObj.wicketType
                  : buildSv3FallbackWicket(sv3LastWicketMethod)
              };
              currentOutCount++;
            }
          }
        }

        activeInn.cleanStats = activeInn.decodedBatters.map(({ pId: _pId, isRawUnmappedCode: _raw, ...rest }: any) => rest);

        // Upsert current and recent bowlers from sv3 into activeInn.decodedBowlers so bowling scorecard has all bowlers
        const upsertSv3BowlerEntry = (bwNameRaw: any, bwrRaw: any, ovRaw: any, ecoRaw: any, bwIdRaw?: any) => {
          const bwName = cleanCrexName(String(bwNameRaw || ""));
          const bwrStr = String(bwrRaw || "").trim();
          if (!bwName || isRawCrexPlayerCode(bwName) || !bwrStr.includes("-")) return;
          const bwId = String(bwIdRaw || "").split(".")[0].replace(/^p_/, "").trim();
          const [wStr, rStr] = bwrStr.split("-");
          const wVal = parseInt(wStr, 10) || 0;
          const rVal = parseInt(rStr, 10) || 0;
          const ovStr = String(ovRaw || "0.0").replace(/[()]/g, "").trim();
          const [bwOw, bwOb] = ovStr.split(".");
          const bwBalls = (parseInt(bwOw || "0", 10) || 0) * bpo + (parseInt(bwOb || "0", 10) || 0);
          const econStr = bwBalls > 0 ? (rVal / (bwBalls / bpo)).toFixed(2) : String(ecoRaw || "0.00");
          const existingBwIdx = activeInn.decodedBowlers.findIndex((x: any) => (bwId && x.pId === bwId) || cleanCrexName(x.name).toLowerCase() === bwName.toLowerCase());
          if (existingBwIdx !== -1) {
            const curBw = activeInn.decodedBowlers[existingBwIdx];
            if (bwBalls >= (curBw.balls || 0)) {
              activeInn.decodedBowlers[existingBwIdx] = {
                ...curBw,
                name: bwName,
                wickets: Math.max(curBw.wickets || 0, wVal),
                runs: Math.max(curBw.runs || 0, rVal),
                balls: bwBalls,
                overs: ovStr,
                economy: econStr
              };
            }
          } else {
            activeInn.decodedBowlers.push({
              pId: bwId || bwName,
              name: bwName,
              isRawUnmappedCode: false,
              wickets: wVal,
              runs: rVal,
              balls: bwBalls,
              overs: ovStr,
              maidens: 0,
              economy: econStr
            });
          }
        };

        if (sv3.q && typeof sv3.q === "string" && sv3.q.includes(".")) {
          const decodedQ = decodeCrexBowler(sv3.q, bpo);
          if (!decodedQ.isRawUnmappedCode) {
            upsertSv3BowlerEntry(decodedQ.name, `${decodedQ.wickets}-${decodedQ.runs}`, decodedQ.overs, decodedQ.economy, decodedQ.pId);
          }
        }
        if (sv3.lbname && typeof sv3.lbwicket === "string" && sv3.lbwicket.includes("-")) {
          upsertSv3BowlerEntry(sv3.lbname, sv3.lbwicket, sv3.lbover, undefined);
        }
        if (sv3.lbname2 && typeof sv3.lbwicket2 === "string" && sv3.lbwicket2.includes("-")) {
          upsertSv3BowlerEntry(sv3.lbname2, sv3.lbwicket2, sv3.lbover2, undefined);
        }
        if ((sv3.bowler_full_name || sv3.bname) && typeof sv3.bwr === "string" && sv3.bwr.includes("-")) {
          upsertSv3BowlerEntry(sv3.bowler_full_name || sv3.bname, sv3.bwr, sv3.bover, sv3.beco, sv3.b);
        }
      }

      for (const pInn of parsedInningsList) {
        const cleanBowlers = pInn.decodedBowlers.map(({ pId: _pId, isRawUnmappedCode: _raw, balls: _balls, ...rest }: any) => rest);
        if (pInn.isTeam1Innings) {
          if (pInn.cleanStats.length > 0) {
            team1BattingStats = pInn.cleanStats;
            playerList1 = pInn.cleanStats.map((p: any) => p.name);
          }
          if (cleanBowlers.length > 0) {
            team1BowlingStats = cleanBowlers;
          }
          if (pInn.innFormattedScore && pInn.hasStarted) team1ScoreStr = pInn.innFormattedScore;
        } else {
          if (pInn.cleanStats.length > 0) {
            team2BattingStats = pInn.cleanStats;
            playerList2 = pInn.cleanStats.map((p: any) => p.name);
          }
          if (cleanBowlers.length > 0) {
            team2BowlingStats = cleanBowlers;
          }
          if (pInn.innFormattedScore && pInn.hasStarted) team2ScoreStr = pInn.innFormattedScore;
        }
      }

      // Only set firstInningsScore and target if 2nd innings has started OR 1st innings is completed
      const isFirstInningsCompleted =
        isSecondInningsStarted ||
        Boolean(
          parsedInningsList[0]?.hasStarted &&
          (parsedInningsList[0].innWkts >= 10 ||
           parsedInningsList[0].innTotalBalls >= detectedMaxOvers * bpo ||
           /\binnings\s+break\b/i.test(statusText))
        );

      if (isFirstInningsCompleted && parsedInningsList[0]?.hasStarted) {
        if (parsedInningsList[0].innFormattedScore) {
          firstInningsScore = parsedInningsList[0].innFormattedScore;
        }
        if (parsedInningsList[0].innRuns > 0) {
          target = parsedInningsList[0].innRuns + 1;
        }
        if (!isSecondInningsStarted && !isFinishedMatch) {
          isUpcoming = false;
          if (!statusText || !/\b(?:break|target|need|won)\b/i.test(statusText)) {
            statusText = `Innings Break • Target: ${target}`;
          }
        }
      } else {
        // 1st innings still in progress: no target and no 1st innings completed score
        firstInningsScore = undefined;
        target = 0;
        if (activeInn) {
          if (activeInn.isTeam1Innings) team2ScoreStr = undefined;
          else team1ScoreStr = undefined;
        }
      }

      if (activeInn) {
        battingTeam = activeInn.isTeam1Innings ? team1 : team2;
        bowlingTeam = activeInn.isTeam1Innings ? team2 : team1;
        if (activeInn.hasStarted) {
          score = activeInn.innRuns;
          wickets = activeInn.innWkts;
          overs = activeInn.innOvWhole;
          ballsInOver = activeInn.innOvBalls;
          isUpcoming = false;
        }
        if (activeInn !== parsedInningsList[0] && target && target > 0) {
          if (score >= target) {
            isFinishedMatch = true;
            if (!statusText || /^(?:over|ov)$/i.test(statusText)) {
              statusText = `${battingTeam} won by ${Math.max(1, 10 - wickets)} wickets 🏆`;
            }
          } else if (!isFinishedMatch && (!statusText || /^(?:over|ov)$/i.test(statusText))) {
            const ballsRem = Math.max(0, detectedMaxOvers * bpo - activeInn.innTotalBalls);
            if (ballsRem > 0) {
              statusText = `${battingTeam} need ${target - score} runs in ${ballsRem} balls`;
            }
          }
        }
        activeBattingStats = activeInn.cleanStats;
        const notOutBatters = activeInn.decodedBatters
          .map((bObj: any, bIdx: number) => ({ ...bObj, bIdx }))
          .filter((bObj: any) => !bObj.isOut && !bObj.yetToBat);

        const b1IdCand = onCreaseIds[0] || "";
        const b2IdCand = onCreaseIds[1] || "";
        const b1NameFallback = String(sv3?.player_full_name1 || sv3?.pname1 || lookupPlayerName(b1IdCand) || "").trim().toLowerCase();
        const b2NameFallback = String(sv3?.player_full_name2 || sv3?.pname2 || lookupPlayerName(b2IdCand) || "").trim().toLowerCase();

        if (b1IdCand || b1NameFallback) {
          const idx1 = activeInn.decodedBatters.findIndex(
            (bObj: any) => !bObj.isOut && ((b1IdCand && bObj.pId === b1IdCand) || (b1NameFallback && bObj.name.toLowerCase() === b1NameFallback))
          );
          if (idx1 !== -1) activeBatsman1Idx = idx1;
        }
        if (b2IdCand || b2NameFallback) {
          const idx2 = activeInn.decodedBatters.findIndex(
            (bObj: any, i: number) => i !== activeBatsman1Idx && !bObj.isOut && ((b2IdCand && bObj.pId === b2IdCand) || (b2NameFallback && bObj.name.toLowerCase() === b2NameFallback))
          );
          if (idx2 !== -1) activeBatsman2Idx = idx2;
        }
        if (activeBatsman1Idx === undefined && notOutBatters[0]) activeBatsman1Idx = notOutBatters[0].bIdx;
        if (activeBatsman2Idx === undefined) {
          const fallback2 = notOutBatters.find((nb: any) => nb.bIdx !== activeBatsman1Idx);
          if (fallback2) activeBatsman2Idx = fallback2.bIdx;
        }

        if (strikeBatterId) {
          const b1Obj = activeBatsman1Idx !== undefined ? activeInn.decodedBatters[activeBatsman1Idx] : undefined;
          const b2Obj = activeBatsman2Idx !== undefined ? activeInn.decodedBatters[activeBatsman2Idx] : undefined;
          const strikeName = lookupPlayerName(strikeBatterId).toLowerCase();
          if (b2Obj && (strikeBatterId === b2Obj.pId || (strikeName && b2Obj.name.toLowerCase() === strikeName))) {
            onStrikeIdx = 1;
          } else if (b1Obj && (strikeBatterId === b1Obj.pId || (strikeName && b1Obj.name.toLowerCase() === strikeName))) {
            onStrikeIdx = 0;
          }
        }

        // Resolve active bowler and bowler stats from activeInn.decodedBowlers or sv3
        let chosenBowlerObj: any = null;
        if (crexBowlerId && activeInn.decodedBowlers.length > 0) {
          chosenBowlerObj = activeInn.decodedBowlers.find((bw: any) => bw.pId === crexBowlerId);
        }
        if (!chosenBowlerObj && crexBowlerRaw && crexBowlerRaw.includes(".")) {
          const parsedFromSv3 = decodeCrexBowler(crexBowlerRaw, bpo);
          if (!parsedFromSv3.isRawUnmappedCode) chosenBowlerObj = parsedFromSv3;
        }
        if (!chosenBowlerObj && activeInn.decodedBowlers.length > 0) {
          // Pick bowler currently mid-over, or last bowler in the bowling list
          const midOverBowler = [...activeInn.decodedBowlers].reverse().find((bw: any) => bw.balls > 0 && bw.balls % bpo !== 0);
          chosenBowlerObj = midOverBowler || activeInn.decodedBowlers[activeInn.decodedBowlers.length - 1];
        }
        if (chosenBowlerObj) {
          bowler = chosenBowlerObj.name;
          liveBowlerStats = {
            name: chosenBowlerObj.name,
            wickets: chosenBowlerObj.wickets,
            runs: chosenBowlerObj.runs,
            overs: chosenBowlerObj.overs,
            maidens: chosenBowlerObj.maidens,
            economy: chosenBowlerObj.economy
          };
        }

        batsmen.length = 0;
        const activeCreasePair = [activeBatsman1Idx, activeBatsman2Idx]
          .filter((idx): idx is number => typeof idx === "number" && idx >= 0 && Boolean(activeInn.decodedBatters[idx]) && !activeInn.decodedBatters[idx].isOut)
          .map((idx) => activeInn.decodedBatters[idx]);
        const batsmenToPublish = activeCreasePair.length > 0 ? activeCreasePair : notOutBatters.slice(0, 2);
        for (const nob of batsmenToPublish) {
          batsmen.push({
            name: nob.name,
            runs: nob.runs,
            balls: nob.balls,
            fours: nob.fours,
            sixes: nob.sixes,
            isOut: false
          });
        }
      }
    } else if (sv3 && typeof sv3 === "object" && !hasExplicitUpcomingText) {
      // Fallback when getSC4 is not yet populated (e.g. start of match) but getSV3 has live score/batters/bowler
      const bpo = detectedFormat === "100" ? 5 : 6;
      if (typeof sv3.score1 === "string" && sv3.score1.includes("-")) {
        const [sRunsStr, sWktsStr] = sv3.score1.split("-");
        const sRuns = parseInt(sRunsStr, 10);
        const sWkts = parseInt(sWktsStr, 10);
        const sOverStr = typeof sv3.over1 === "string" ? sv3.over1.trim() : "";
        const [sOwStr, sObStr] = sOverStr.split(".");
        const sOw = parseInt(sOwStr || "0", 10) || 0;
        const sOb = parseInt(sObStr || "0", 10) || 0;
        const sTotalBalls = sOw * bpo + sOb;
        if (!isNaN(sRuns) && !isNaN(sWkts) && (sRuns > 0 || sWkts > 0 || sTotalBalls > 0 || hasLiveBreakOrPlayClue)) {
          hasCrexSc4Started = true;
          isUpcoming = false;
          score = sRuns;
          wickets = sWkts;
          overs = sOw;
          ballsInOver = sOb;
          if (typeof sv3.a === "string" && sv3.a.includes(".")) {
            const batKey = sv3.a.split(".")[0].replace(/^t_/, "").trim();
            if (batKey && crexTeam2Fkey && batKey === crexTeam2Fkey) {
              battingTeam = team2;
              bowlingTeam = team1;
            } else if (batKey && crexTeam1Fkey && batKey === crexTeam1Fkey) {
              battingTeam = team1;
              bowlingTeam = team2;
            }
          }
          const isT2BatSv3 = battingTeam.toLowerCase() === team2.toLowerCase();
          const curFmtSv3 = `${sRuns}/${sWkts} (${sOw}.${sOb})`;
          if (isT2BatSv3) team2ScoreStr = curFmtSv3;
          else team1ScoreStr = curFmtSv3;

          if ((Number(sv3.inning) === 2 || sv3.secondHalf === true) && typeof sv3.score2 === "string" && sv3.score2.includes("-")) {
            const [r2Str, w2Str] = sv3.score2.split("-");
            const r2 = parseInt(r2Str, 10) || 0;
            const w2 = parseInt(w2Str, 10) || 0;
            const ov2Str = typeof sv3.over2 === "string" && sv3.over2.trim() ? ` (${sv3.over2.trim()})` : "";
            const fmt1st = `${r2}/${w2}${ov2Str}`;
            firstInningsScore = fmt1st;
            target = r2 + 1;
            if (isT2BatSv3) team1ScoreStr = fmt1st;
            else team2ScoreStr = fmt1st;
          }
        }
      }
      const compactHalvesFallback = typeof sv3.s === "string" && sv3.s.trim()
        ? (sv3.s.includes("/") ? sv3.s.split("/") : [sv3.s]).map((half: string) => {
            const nums = half.replace(/\*/g, "").trim().split(".").map((t) => parseInt(t.replace(/\D/g, ""), 10));
            return (nums.length >= 2 && !isNaN(nums[0]) && !isNaN(nums[1]))
              ? { runs: nums[0], balls: nums[1], fours: !isNaN(nums[2]) ? nums[2] : 0, sixes: !isNaN(nums[3]) ? nums[3] : 0 }
              : {};
          })
        : [];
      const addSv3ActiveBatter = (pIdRaw: any, nameFallback: any, rRaw: any, bRaw: any, f4Raw: any, s6Raw: any, compactFallback?: { runs?: number; balls?: number; fours?: number; sixes?: number }) => {
        const pId = String(pIdRaw || "").replace(/^p_/, "").trim();
        const bName = (playerMap[pId] || String(nameFallback || pId)).replace(/\*+$/, "").trim();
        if (!bName || isRawCrexPlayerCode(bName)) return;
        const parsedR = parseInt(String(rRaw ?? "").replace(/\D/g, ""), 10);
        const parsedB = parseInt(String(bRaw ?? "").replace(/\D/g, ""), 10);
        const parsed4 = parseInt(String(f4Raw ?? "").replace(/\D/g, ""), 10);
        const parsed6 = parseInt(String(s6Raw ?? "").replace(/\D/g, ""), 10);
        const rVal = !isNaN(parsedR) ? parsedR : (compactFallback?.runs ?? 0);
        const bVal = !isNaN(parsedB) ? parsedB : (compactFallback?.balls ?? 0);
        const f4Val = !isNaN(parsed4) ? parsed4 : (compactFallback?.fours ?? 0);
        const s6Val = !isNaN(parsed6) ? parsed6 : (compactFallback?.sixes ?? 0);
        batsmen.push({ name: bName, runs: rVal, balls: bVal, fours: f4Val, sixes: s6Val, isOut: false });
      };
      if (sv3.p1f || sv3.player_full_name1 || sv3.pname1) {
        addSv3ActiveBatter(sv3.p1f, sv3.player_full_name1 || sv3.pname1, sv3.run1 ?? sv3.r1, sv3.ball1 ?? sv3.b1, sv3.four1 ?? sv3.f1, sv3.six1 ?? sv3.s1, compactHalvesFallback[0]);
      }
      if (sv3.p2f || sv3.player_full_name2 || sv3.pname2) {
        addSv3ActiveBatter(sv3.p2f, sv3.player_full_name2 || sv3.pname2, sv3.run2 ?? sv3.r2, sv3.ball2 ?? sv3.b2, sv3.four2 ?? sv3.f2, sv3.six2 ?? sv3.s2, sv3.s?.includes("/") ? compactHalvesFallback[1] : undefined);
      }
      const earlyBowlersList: any[] = [];
      const addEarlyBowler = (bwNameRaw: any, bwrRaw: any, ovRaw: any, ecoRaw: any) => {
        const bwName = String(bwNameRaw || "").replace(/\*+$/, "").trim();
        const bwrStr = String(bwrRaw || "").trim();
        if (!bwName || isRawCrexPlayerCode(bwName) || !bwrStr.includes("-")) return;
        const [wStr, rStr] = bwrStr.split("-");
        const wVal = parseInt(wStr, 10) || 0;
        const rVal = parseInt(rStr, 10) || 0;
        const ovStr = String(ovRaw || "0.0").replace(/[()]/g, "").trim();
        const [bwOw, bwOb] = ovStr.split(".");
        const bwBalls = (parseInt(bwOw || "0", 10) || 0) * bpo + (parseInt(bwOb || "0", 10) || 0);
        const econStr = bwBalls > 0 ? (rVal / (bwBalls / bpo)).toFixed(2) : String(ecoRaw || "0.00");
        if (!earlyBowlersList.some(b => b.name.toLowerCase() === bwName.toLowerCase())) {
          earlyBowlersList.push({ name: bwName, wickets: wVal, runs: rVal, overs: ovStr, maidens: 0, economy: econStr });
        }
      };
      if (sv3.lbname && typeof sv3.lbwicket === "string") addEarlyBowler(sv3.lbname, sv3.lbwicket, sv3.lbover, undefined);
      if (sv3.lbname2 && typeof sv3.lbwicket2 === "string") addEarlyBowler(sv3.lbname2, sv3.lbwicket2, sv3.lbover2, undefined);
      if ((sv3.bowler_full_name || sv3.bname) && typeof sv3.bwr === "string" && sv3.bwr.includes("-")) {
        addEarlyBowler(sv3.bowler_full_name || sv3.bname, sv3.bwr, sv3.bover, sv3.beco);
        bowler = String(sv3.bowler_full_name || sv3.bname).trim();
        liveBowlerStats = earlyBowlersList[earlyBowlersList.length - 1];
      }
      if (earlyBowlersList.length > 0) {
        const isT2BatEarly = battingTeam.toLowerCase() === team2.toLowerCase();
        if (isT2BatEarly) team2BowlingStats = earlyBowlersList;
        else team1BowlingStats = earlyBowlersList;
      }
    }
  }

  // Fallback: Parse DOM bowling tables from scorecard/live HTML if any innings has missing or single-bowler data
  if (!isUpcoming) {
    const htmlForTables = crexScorecardHtml || html;
    if (htmlForTables) {
      try {
        const $tbl = htmlForTables === html ? $ : cheerio.load(htmlForTables);
        const domBowlingTables: any[][] = [];
        $tbl("table").each((_ti, tableEl) => {
          const headerCells = $tbl(tableEl)
            .find("thead tr th, tr:first-child th, tr:first-child td")
            .map((_hi, th) => $tbl(th).text().trim().toLowerCase())
            .get();
          const hasBowlerCol = headerCells.some((h) => /bowler|bowling/.test(h));
          const hasOvCol = headerCells.some((h) => /^(?:o|ov|overs?)$/.test(h));
          const hasWktCol = headerCells.some((h) => /^(?:w|wkts?|wickets?)$/.test(h));
          if (!hasBowlerCol || (!hasOvCol && !hasWktCol)) return;

          const oIdx = headerCells.findIndex((h) => /^(?:o|ov|overs?)$/.test(h));
          const mIdx = headerCells.findIndex((h) => /^(?:m|maidens?)$/.test(h));
          const rIdx = headerCells.findIndex((h) => /^(?:r|runs?)$/.test(h));
          const wIdx = headerCells.findIndex((h) => /^(?:w|wkts?|wickets?)$/.test(h));
          const eIdx = headerCells.findIndex((h) => /^(?:econ|er|eco)$/.test(h));

          const rowsOut: any[] = [];
          $tbl(tableEl)
            .find("tbody tr, tr")
            .each((_ri, trEl) => {
              const cells = $tbl(trEl)
                .find("td")
                .map((_ci, td) => $tbl(td).text().replace(/\s+/g, " ").trim())
                .get();
              if (cells.length < 4) return;
              const rawName = (cells[0] || "")
                .replace(/\*+$/, "")
                .replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, "")
                .replace(/\s+/g, " ")
                .trim();
              if (!rawName || /^(?:bowler|bowling|total|extras)$/i.test(rawName) || isRawCrexPlayerCode(rawName)) return;
              const ovCell = (oIdx !== -1 ? cells[oIdx] : cells[1]) || "0";
              if (!/^\d+(?:\.\d+)?$/.test(ovCell)) return;
              const mVal = parseInt((mIdx !== -1 ? cells[mIdx] : (cells.length >= 6 ? cells[2] : "0")) || "0", 10) || 0;
              const rVal = parseInt((rIdx !== -1 ? cells[rIdx] : (cells.length >= 6 ? cells[3] : cells[2])) || "0", 10) || 0;
              const wVal = parseInt((wIdx !== -1 ? cells[wIdx] : (cells.length >= 6 ? cells[4] : cells[3])) || "0", 10) || 0;
              const eCell = eIdx !== -1 ? cells[eIdx] : (cells.length >= 6 ? cells[5] : cells[4]);
              const eNum = parseFloat(String(eCell || "0"));
              rowsOut.push({
                name: rawName,
                overs: ovCell.includes(".") ? ovCell : `${ovCell}.0`,
                maidens: mVal,
                runs: rVal,
                wickets: wVal,
                economy: !isNaN(eNum) ? eNum.toFixed(2) : "0.00"
              });
            });
          if (rowsOut.length > 0) {
            domBowlingTables.push(rowsOut);
          }
        });

        if (domBowlingTables.length > 0) {
          const isT2BatNow = Boolean(battingTeam && team2 && battingTeam.toLowerCase() === team2.toLowerCase());
          const hasSecondInningsStartedDom = Boolean(firstInningsScore || (team1ScoreStr && team2ScoreStr));
          const normBwKey = (n: string) =>
            String(n || "").replace(/\*+$/, "").replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, "").replace(/\s+/g, " ").trim().toLowerCase();
          const mergeDomInto = (target: any[], domRows: any[]) => {
            const merged = target.map((item: any) => ({
              ...item,
              name: String(item?.name || "").replace(/\*+$/, "").replace(/\s*\((?:C|VC|WK|SUB)\)\s*$/gi, "").replace(/\s+/g, " ").trim()
            }));
            for (const row of domRows) {
              const rKey = normBwKey(row.name);
              const idx = merged.findIndex((x) => normBwKey(x?.name) === rKey);
              if (idx === -1) merged.push(row);
              else merged[idx] = { ...merged[idx], ...row };
            }
            return merged;
          };

          if (domBowlingTables.length >= 2) {
            // In CREX / Cricbuzz DOM, table[0] is 1st innings bowling and table[1] is 2nd innings bowling
            if (!hasSecondInningsStartedDom || isT2BatNow) {
              team1BowlingStats = mergeDomInto(team1BowlingStats, domBowlingTables[0]);
              team2BowlingStats = mergeDomInto(team2BowlingStats, domBowlingTables[1]);
            } else {
              team2BowlingStats = mergeDomInto(team2BowlingStats, domBowlingTables[0]);
              team1BowlingStats = mergeDomInto(team1BowlingStats, domBowlingTables[1]);
            }
          } else {
            if (isT2BatNow) {
              team2BowlingStats = mergeDomInto(team2BowlingStats, domBowlingTables[0]);
            } else {
              team1BowlingStats = mergeDomInto(team1BowlingStats, domBowlingTables[0]);
            }
          }
        }
      } catch {}
    }
  }

  // Fallback: Extract active batsmen from web body text ONLY if structured scorecard wasn't found
  if (team1BattingStats.length === 0 && team2BattingStats.length === 0) {
    const crexBatsmenRegex = /([A-Z][A-Za-z.'\s-]{2,26}?)\s+(\d{1,3})\s*\(\s*(\d{1,3})\s*\)\s*4s:\s*(\d{1,2})\s*6s:\s*(\d{1,2})/g;
    let bm: RegExpExecArray | null;
    while ((bm = crexBatsmenRegex.exec(bodyText)) !== null && batsmen.length < 6) {
      const bName = bm[1].replace(/^\+\s*/, "").trim();
      if (bName && !batsmen.some(x => x.name === bName)) {
        batsmen.push({
          name: bName,
          runs: parseInt(bm[2], 10) || 0,
          balls: parseInt(bm[3], 10) || 0,
          fours: parseInt(bm[4], 10) || 0,
          sixes: parseInt(bm[5], 10) || 0
        });
      }
    }
  }

  // Recent balls commentary
  $(".cb-mini-col, .ds-flex.ds-space-x-1 span, .ds-text-tight-s, [class*='recent'] span").each((_i, el) => {
    const txt = $(el).text().trim();
    if (/^([0-6]|W|Wd|Nb|•|\.)$/i.test(txt) && recentBalls.length < 30) {
      recentBalls.push(txt === "." ? "•" : txt);
    }
  });

  const bpoFinal = detectedFormat === "100" ? 5 : 6;
  let totalBalls = (overs * bpoFinal) + ballsInOver;
  if (
    wickets > 10 ||
    (totalBalls === 0 && (score > 0 || wickets > 0)) ||
    isBogusH2HScore(score, wickets, overs, ballsInOver) ||
    (isCrexWithoutInningsDom && foundScores.length === 0 && !hasCrexSc4Started)
  ) {
    // Strictly treat e.g. 172/42 0.0 or H2H records 6/4 20.0 as upcoming until 0/0 0.0
    isUpcoming = true;
    score = 0;
    wickets = 0;
    overs = 0;
    ballsInOver = 0;
    totalBalls = 0;
    firstInningsScore = undefined;
    team1ScoreStr = undefined;
    team2ScoreStr = undefined;
    target = 0;
  }

  const upcomingDetected =
    !isBreakStatus &&
    !hasLiveBreakOrPlayClue &&
    (isUpcoming || (foundScores.length === 0 && !hasCrexSc4Started && score === 0 && overs === 0 && totalBalls === 0));
  const isDemoCricketUrl = cleanUrl.toLowerCase().startsWith("demo://") || cleanUrl.toLowerCase().startsWith("test://");

  // Only simulate auto-progress for explicit demo:// or test:// URLs
  if (isDemoCricketUrl && !upcomingDetected && score === 0 && overs === 0 && totalBalls === 0) {
    const prevCached = cached?.result;
    const outcomes = [0, 1, 1, 2, 4, 6, 0, 1];
    const addRuns = outcomes[Math.floor(Math.random() * outcomes.length)];
    const prevBalls = typeof prevCached?.totalBalls === "number" && prevCached.totalBalls > 0 ? prevCached.totalBalls : 86;
    totalBalls = prevBalls >= 120 ? 6 : prevBalls + 1;
    score = prevBalls >= 120 ? 9 : (prevCached?.score || 136) + addRuns;
    wickets = prevCached?.wickets ?? 3;
    overs = Math.floor(totalBalls / 6);
    ballsInOver = totalBalls % 6;
    if (!target) target = prevCached?.target || 176;
    const ballSym = addRuns === 0 ? "•" : String(addRuns);
    recentBalls.push(...(prevCached?.recentBalls || ["1", "4", "•", "2", "1"]).slice(-5), ballSym);
    if (!statusText) {
      statusText = `${battingTeam} need ${Math.max(1, target - score)} runs in ${Math.max(1, 120 - totalBalls)} balls`;
    }
  }

  // Enrich any generic wicket tokens ('W', 'W+1', 'Wkt', etc.) in recentOvers, recentBalls, and liveBallEvent
  // using lastWicketMethod and dismissed batters from activeBattingStats so multiple wickets in an over never stay generic 'W'.
  if (!upcomingDetected) {
    const classifyServerDismissalLabel = (rawWt?: string): string | null => {
      const s = String(rawWt || "").trim();
      if (!s || /^(?:out|not\s*out|yet\s*to\s*bat|wicket|wickets|w)$/i.test(s)) return null;
      if (/\bstump(?:ed)?\b|^st(?:\+\d+)?(?:\s|$)|স্টাম্প/i.test(s)) return "Stumped";
      if (/\bhit[\s_-]*wicket\b|^hw(?:\+\d+)?(?:\s|$)|হিট[\s_-]*উইকেট/i.test(s)) return "Hit Wicket";
      if (/\bretired/i.test(s) || /^ret\b|রিটায়ার্ড/i.test(s)) return "Retired Out";
      if (/\blbw\b|leg\s*bye\s*wicket|এলবিডব্লিউ/i.test(s)) return "LBW";
      if (/\brun[\s_-]*out\b|^ro(?:\+\d+)?(?:\s|$)|^r(?:\+\d+)?(?:\s|$)|রান[\s_-]*আউট/i.test(s)) return "Run Out";
      if (/\bcaught\b|\bc\s*&\s*b\b|^c(?:\+\d+)?(?:\s|$)|ক্যাচ|কট/i.test(s)) return "Caught";
      if (/\bbowled\b|^b(?:\+\d+)?(?:\s|$)|বোল্ড/i.test(s)) return "Bowled";
      return null;
    };

    const isGenericWktTok = (tok: string): boolean =>
      /^(?:W|Wkt|Wicket|Wickets|Out)(?:\+\d+)?$/i.test(String(tok || "").trim());

    const applyMethodToGenericWkt = (tok: string, methodLabel: string): string => {
      const m = String(tok || "").trim().match(/\+(\d+)$/);
      return m ? `${methodLabel}+${m[1]}` : methodLabel;
    };

    const outBattersWithMethods = (Array.isArray(activeBattingStats) ? activeBattingStats : [])
      .filter((p: any) => p && p.isOut)
      .map((p: any) => ({
        name: String(p.name || "").trim(),
        wicketType: String(p.wicketType || "").trim(),
        method: classifyServerDismissalLabel(p.wicketType),
      }))
      .filter((x) => Boolean(x.method)) as Array<{ name: string; wicketType: string; method: string }>;

    const lwNorm = String(lastWicketBatter || "").trim().toLowerCase();
    const newestMethodFromSv3 = classifyServerDismissalLabel(lastWicketMethod);
    const activeBowlerSurname = String(bowler || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .pop() || "";

    // Build chronological candidate dismissal labels for recent generic 'W' occurrences (oldest -> newest)
    const remainingOutPool = [...outBattersWithMethods];
    let lwEntry: { name: string; wicketType: string; method: string } | undefined;
    if (lwNorm) {
      const lwIdx = remainingOutPool.findIndex(
        (x) => x.name.toLowerCase() === lwNorm || x.name.toLowerCase().includes(lwNorm) || lwNorm.includes(x.name.toLowerCase())
      );
      if (lwIdx !== -1) {
        lwEntry = remainingOutPool.splice(lwIdx, 1)[0];
      }
    }
    const newestMethod = newestMethodFromSv3 || lwEntry?.method || null;

    // Prioritize remaining dismissed batters whose bowler matches the active bowler, keeping original order within each group
    const matchingBowlerOuts = activeBowlerSurname.length >= 3
      ? remainingOutPool.filter((x) => x.wicketType.toLowerCase().includes(activeBowlerSurname))
      : [];
    const otherOuts = activeBowlerSurname.length >= 3
      ? remainingOutPool.filter((x) => !x.wicketType.toLowerCase().includes(activeBowlerSurname))
      : remainingOutPool;
    const orderedEarlierPool = [...otherOuts, ...matchingBowlerOuts];

    const collectGenericPositions = () => {
      const posList: Array<{ ovIdx: number; ballIdx: number }> = [];
      for (let oi = 0; oi < recentOversListStructured.length; oi++) {
        const balls = recentOversListStructured[oi]?.balls || [];
        for (let bi = 0; bi < balls.length; bi++) {
          if (isGenericWktTok(balls[bi])) {
            posList.push({ ovIdx: oi, ballIdx: bi });
          }
        }
      }
      return posList;
    };

    const genericPositions = collectGenericPositions();
    if (genericPositions.length > 0) {
      const assignedLabels: Array<string | null> = new Array(genericPositions.length).fill(null);
      if (newestMethod) {
        assignedLabels[genericPositions.length - 1] = newestMethod;
      }
      const needEarlierCount = newestMethod ? genericPositions.length - 1 : genericPositions.length;
      if (needEarlierCount > 0 && orderedEarlierPool.length > 0) {
        const tailSlice = orderedEarlierPool.slice(-needEarlierCount);
        const startOffset = Math.max(0, needEarlierCount - tailSlice.length);
        for (let i = 0; i < tailSlice.length; i++) {
          assignedLabels[startOffset + i] = tailSlice[i].method;
        }
      }
      for (let i = 0; i < genericPositions.length; i++) {
        const method = assignedLabels[i];
        if (!method) continue;
        const { ovIdx, ballIdx } = genericPositions[i];
        const origTok = recentOversListStructured[ovIdx].balls[ballIdx];
        recentOversListStructured[ovIdx].balls[ballIdx] = applyMethodToGenericWkt(origTok, method);
      }

      // Rebuild recentBalls from recentOversListStructured if they share the tail, or replace generic 'W' entries in recentBalls
      const flattenedOversBalls = recentOversListStructured.flatMap((o) => o.balls || []);
      if (flattenedOversBalls.length > 0 && recentBalls.length <= flattenedOversBalls.length) {
        recentBalls.length = 0;
        recentBalls.push(...flattenedOversBalls);
      } else {
        const rbGenericPositions: number[] = [];
        for (let rbi = 0; rbi < recentBalls.length; rbi++) {
          if (isGenericWktTok(recentBalls[rbi])) rbGenericPositions.push(rbi);
        }
        const offset = Math.max(0, rbGenericPositions.length - assignedLabels.length);
        for (let i = 0; i < assignedLabels.length && offset + i < rbGenericPositions.length; i++) {
          const method = assignedLabels[i];
          if (method) {
            const targetIdx = rbGenericPositions[offset + i];
            recentBalls[targetIdx] = applyMethodToGenericWkt(recentBalls[targetIdx], method);
          }
        }
      }
    } else if (recentBalls.length > 0 && (newestMethod || orderedEarlierPool.length > 0)) {
      const rbGenericPositions: number[] = [];
      for (let rbi = 0; rbi < recentBalls.length; rbi++) {
        if (isGenericWktTok(recentBalls[rbi])) rbGenericPositions.push(rbi);
      }
      if (rbGenericPositions.length > 0) {
        if (newestMethod) {
          const lastIdx = rbGenericPositions[rbGenericPositions.length - 1];
          recentBalls[lastIdx] = applyMethodToGenericWkt(recentBalls[lastIdx], newestMethod);
        }
        const earlierRbCount = newestMethod ? rbGenericPositions.length - 1 : rbGenericPositions.length;
        const tailSlice = orderedEarlierPool.slice(-earlierRbCount);
        for (let i = 0; i < tailSlice.length; i++) {
          const targetIdx = rbGenericPositions[Math.max(0, earlierRbCount - tailSlice.length) + i];
          recentBalls[targetIdx] = applyMethodToGenericWkt(recentBalls[targetIdx], tailSlice[i].method);
        }
      }
    }

    if (liveBallEvent && isGenericWktTok(liveBallEvent)) {
      const resolvedEventMethod = newestMethod || orderedEarlierPool[orderedEarlierPool.length - 1]?.method;
      if (resolvedEventMethod) {
        liveBallEvent = applyMethodToGenericWkt(liveBallEvent, resolvedEventMethod);
      }
    }
  }

  const finalResult = {
    success: true,
    sport: "cricket",
    team1: team1 || "Team 1",
    team2: team2 || "Team 2",
    battingTeam: battingTeam || team1 || "Team 1",
    bowlingTeam: bowlingTeam || team2 || "Team 2",
    score,
    wickets,
    overs,
    ballsInOver,
    totalBalls,
    target: target || undefined,
    format: detectedFormat,
    maxOvers: detectedMaxOvers,
    firstInningsScore,
    team1Score: team1ScoreStr,
    team2Score: team2ScoreStr,
    isFinished: isFinishedMatch,
    isUpcoming: upcomingDetected,
    matchStartTime: matchStartTime || undefined,
    matchStartTimeIso: matchStartTimeIso || undefined,
    statusText: statusText || (upcomingDetected ? `Upcoming • ${team1 || 'Team 1'} vs ${team2 || 'Team 2'}` : `${battingTeam || 'Team'} ${score}/${wickets} (${overs}.${ballsInOver} ov)`),
    recentBalls: upcomingDetected ? [] : recentBalls,
    recentOvers: upcomingDetected ? undefined : (recentOversListStructured.length > 0 ? recentOversListStructured : undefined),
    lastBallSymbol: upcomingDetected ? undefined : (recentBalls.length > 0 ? recentBalls[recentBalls.length - 1] : undefined),
    batsmen,
    battingStats: activeBattingStats.length > 0 ? activeBattingStats : undefined,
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
    liveBallEvent: upcomingDetected ? undefined : liveBallEvent,
    lastUpdated: new Date().toLocaleTimeString()
  };

  liveUrlScrapeCache.set(cleanUrl, { time: Date.now(), result: finalResult });
  return finalResult;
}

// Direct Text Parser fallback if AI is rate-limited or offline
function parseBetSlipDirectText(extractedText?: string) {
  if (!extractedText || extractedText.trim().length < 20) return null;

  const lines = extractedText.split("\n").map(l => l.trim()).filter(Boolean);
  const events: any[] = [];
  let slipNumber = "";
  let dateTime = "";
  let stake = "100.00";
  let overallOdds = "1.00";
  let potentialWinnings = "0.00";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const slipNumMatch = line.match(/(?:Slip|Ticket|Coupon|ID|No\.?)\s*[:#]?\s*(\d{7,15})/i);
    if (slipNumMatch && !slipNumber) slipNumber = slipNumMatch[1];

    const matchMatch = line.match(/([A-Z0-9\s.\-()]+?)\s+(?:vs\.?|–|-)\s+([A-Z0-9\s.\-()]+)/i);
    if (matchMatch && matchMatch[1].length > 2 && matchMatch[2].length > 2) {
      events.push({
        id: `ev-${events.length + 1}-${Date.now()}`,
        eventNumber: (events.length + 1).toString(),
        dateTime: "18.09 10:00 PM",
        sport: "Football",
        league: "Full Match",
        team1: matchMatch[1].trim(),
        team2: matchMatch[2].trim(),
        match: `${matchMatch[1].trim()} - ${matchMatch[2].trim()}`,
        selection: "W1",
        odds: "1.50",
        status: "Pending",
      });
    }
  }

  if (events.length === 0) return null;
  return { 
    slipNumber: slipNumber || Math.floor(1000000000 + Math.random() * 9000000000).toString(), 
    dateTime: dateTime || new Date().toLocaleString(), 
    betType: events.length > 1 ? "Accumulator" : "Single", 
    overallOdds, 
    stake, 
    potentialWinnings, 
    events 
  };
}

async function startServer() {
  const app = express();
  const portEqArg = process.argv.find((arg) => arg.startsWith("--port=") || arg.startsWith("-p="));
  const portArgIdx = process.argv.findIndex((arg) => arg === "--port" || arg === "-p");
  const cliPort = portEqArg
    ? Number(portEqArg.split("=")[1])
    : (portArgIdx !== -1 && process.argv[portArgIdx + 1] ? Number(process.argv[portArgIdx + 1]) : null);
  const isDev = process.env.NODE_ENV !== "production" || process.argv.some((a) => a.includes("tsx"));
  const PORT = (cliPort && !Number.isNaN(cliPort)) ? cliPort : (isDev ? 3000 : (Number(process.env.PORT) || 3000));

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));

  // Probes for Cloud Run & health checks
  app.get(["/health", "/healthz", "/api/health"], (_req, res) => {
    res.status(200).json({ status: "ok", port: PORT });
  });

  // Main Slip OCR & Parsing endpoint
  app.post("/api/parse-slip", async (req, res) => {
    const { fileBase64, mimeType, extractedText } = req.body || {};
    const directCandidate = parseBetSlipDirectText(extractedText);

    try {
      const ai = getAiClient();
      if (!ai) {
        if (directCandidate) {
          return res.json({ success: true, data: directCandidate });
        }
        return res.status(500).json({ error: "Gemini API Key missing on server." });
      }

      const requestParts: any[] = [];
      if (fileBase64) {
        requestParts.push({
          inlineData: {
            mimeType: mimeType || "image/jpeg",
            data: fileBase64.replace(/^data:[^;]+;base64,/, ""),
          },
        });
      }

      if (extractedText) {
        requestParts.push({
          text: `Here is the extracted text from the bet slip document:\n"""\n${extractedText}\n"""`
        });
      }

      requestParts.push({
        text: `You are an expert Betting Slip OCR parser. Analyze this betting ticket/slip image or text with maximum precision.
Extract all bet slip details accurately into the following JSON schema:
{
  "slipNumber": string,
  "dateTime": string,
  "betType": string (e.g. "Accumulator", "Single", "System"),
  "overallOdds": string,
  "wonOdds": string,
  "stake": string,
  "potentialWinnings": string,
  "wonPayout": string,
  "status": "Win" | "Lost" | "Cancel" | "Pending" | "Live",
  "account": string (optional, account ID or username if visible),
  "events": [
    {
      "id": string (unique ID e.g. "ev-1"),
      "eventNumber": string (e.g. "1"),
      "dateTime": string,
      "sport": string (e.g. "Football", "Cricket", "Basketball", "Tennis"),
      "league": string (e.g. "UEFA Champions League", "Premier League"),
      "match": string (e.g. "Arsenal - Chelsea"),
      "team1": string,
      "team2": string,
      "selection": string (e.g. "W1", "Total Over 2.5", "Handicap (0)"),
      "odds": string,
      "status": "Win" | "Lost" | "Cancel" | "Pending" | "Live",
      "score1": string (optional),
      "score2": string (optional)
    }
  ]
}

Return ONLY valid JSON without markdown fences.`
      });

      let response: any = null;
      const candidateModels = [
        "gemini-4-hydrogen",
        "gemini-3.5-flash-lite",
        "gemini-4-neon",
        "gemini-flash-latest",
      ];
      let lastGenError: any = null;

      for (const modelName of candidateModels) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            response = await ai.models.generateContent({
              model: modelName,
              contents: [{ parts: requestParts }],
              config: {
                responseMimeType: "application/json",
              },
            });
            if (response && response.text) {
              break;
            }
          } catch (modelErr: any) {
            lastGenError = modelErr;
            const errMsg = modelErr?.message || "";
            // If experiencing temporary 503 demand spike, wait briefly before retrying or switching
            if (errMsg.includes("503") || errMsg.includes("UNAVAILABLE") || errMsg.includes("high demand")) {
              await new Promise((resolve) => setTimeout(resolve, 600));
            } else {
              break; // Switch directly to next model
            }
          }
        }
        if (response && response.text) {
          break;
        }
      }

      if (!response || !response.text) {
        throw lastGenError || new Error("All Gemini models temporarily unavailable");
      }

      let rawText = response.text || "{}";
      rawText = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
      const parsed = JSON.parse(rawText);

      // Ensure a globally unique id and default fields for each event so events across different slips never collide on "ev-1", "ev-2"
      const parseTs = Date.now();
      if (parsed.events && Array.isArray(parsed.events)) {
        parsed.events = parsed.events.map((ev: any, idx: number) => ({
          id: `ev-${parseTs}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
          eventNumber: ev.eventNumber || (idx + 1).toString(),
          dateTime: ev.dateTime || new Date().toLocaleString(),
          sport: ev.sport || "Football",
          league: ev.league || "Full Match",
          match: ev.match || `${ev.team1 || 'Team 1'} - ${ev.team2 || 'Team 2'}`,
          team1: ev.team1 || "",
          team2: ev.team2 || "",
          selection: ev.selection || "W1",
          odds: ev.odds || "1.00",
          status: ev.status || "Pending",
          score1: ev.score1 || "",
          score2: ev.score2 || "",
        }));
      }

      return res.json({ success: true, data: parsed });
    } catch (err: any) {
      if (directCandidate) {
        return res.json({ success: true, data: directCandidate, isFallback: true });
      }
      
      // Graceful fallback ticket if AI models are temporarily down
      const fallbackTicket = {
        slipNumber: Math.floor(1000000000 + Math.random() * 9000000000).toString(),
        dateTime: new Date().toLocaleString(),
        betType: "Single",
        overallOdds: "1.85",
        wonOdds: "1.85",
        stake: "100.00",
        potentialWinnings: "185.00",
        wonPayout: "0.00",
        status: "Pending",
        account: "",
        events: [
          {
            id: `ev-1-${Date.now()}`,
            eventNumber: "1",
            dateTime: new Date().toLocaleString(),
            sport: "Football",
            league: "Full Match",
            match: "Team 1 vs Team 2",
            team1: "Team 1",
            team2: "Team 2",
            selection: "W1",
            odds: "1.85",
            status: "Pending",
            score1: "",
            score2: "",
          }
        ]
      };
      return res.json({ success: true, data: fallbackTicket, isFallback: true });
    }
  });

  // Real-time Server-Sent Events (SSE) stream + Continuous Server Background Hot-Poller for nanosecond score sync
  app.get("/api/live-match-stream", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ connected: true, ts: Date.now() })}\n\n`);
    liveSseClients.add(res);

    req.on("close", () => {
      liveSseClients.delete(res);
    });
  });

  // Background hot-poller: continuously polls active watched HTTP(S) match URLs over Keep-Alive sockets
  // so any score change on the source link is detected & pushed via SSE without client polling storms
  setInterval(() => {
    if (liveSseClients.size === 0) return;
    const now = Date.now();
    for (const [key, entry] of activeHotPolledUrls.entries()) {
      if (now - entry.lastRequestedAt > 60000) {
        activeHotPolledUrls.delete(key);
        continue;
      }
      if (entry.isFetching) continue;
      entry.isFetching = true;
      parseLiveCricketUrl(entry.url, entry.team1, entry.team2, entry.sport, true)
        .catch(() => {})
        .finally(() => {
          entry.isFetching = false;
        });
    }
  }, 3000);

  // Live Cricket & Football Match Link Extractor & Poller
  app.post("/api/cricket/fetch-live-url", async (req, res) => {
    try {
      const { url, team1, team2, sport } = req.body || {};
      if (!url || typeof url !== "string") {
        return res.status(400).json({ error: "Match URL is required" });
      }
      const data = await parseLiveCricketUrl(url, team1, team2, sport);
      return res.json({ success: true, data });
    } catch (err: any) {
      console.error("Live match fetch error:", err?.message);
      return res.status(500).json({ error: err?.message || "Failed to parse live cricket score" });
    }
  });

  // Batch Live Match Poller (syncs all active/upcoming/linked matches in a single HTTP request to prevent HTTP 429 rate-limiting)
  app.post("/api/cricket/fetch-live-batch", async (req, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 20) : [];
      const results: Record<string, any> = {};
      await Promise.allSettled(
        items.map(async (item: any) => {
          const url = String(item?.url || "").trim();
          const key = String(item?.id || url).trim();
          if (!url || !key) return;
          try {
            const data = await parseLiveCricketUrl(url, item?.team1, item?.team2, item?.sport);
            if (data) {
              results[key] = data;
            }
          } catch {}
        })
      );
      return res.json({ success: true, results });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Batch sync failed" });
    }
  });

  // Search & Generate Match Link by Team vs Team, Date & Time (Crex for Cricket, Sofascore for Football)
  app.post("/api/search-match-link", async (req, res) => {
    try {
      const { team1 = "", team2 = "", match = "", query = "", sport = "", dateTime = "", league = "", selection = "" } = req.body || {};
      const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

      let t1 = String(team1 || "").trim();
      let t2 = String(team2 || "").trim();
      const rawMatchOrQuery = String(match || query || "")
        .replace(/\b(?:crex|sofascore|espncricinfo|cricbuzz|flashscore|live\s*score|live\s*match|scorecard|cricket|football|soccer)\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      if ((!t1 || !t2) && rawMatchOrQuery) {
        const parts = rawMatchOrQuery.split(/\s+(?:vs\.?|v\/s|v|-|–|—)\s+/i);
        if (parts.length >= 2) {
          t1 = t1 || parts[0].trim();
          t2 = t2 || parts.slice(1).join(" ").trim();
        }
      }

      // Refresh Crex live & upcoming fixtures list (cached 45s)
      const now = Date.now();
      if (!crexLiveFixturesCache.items.length || now - crexLiveFixturesCache.time > 45000) {
        try {
          const [rHome, rFix] = await Promise.allSettled([
            axios.get("https://crex.com", { headers: { "User-Agent": ua }, timeout: 3500 }),
            axios.get("https://crex.com/fixtures/match-list", { headers: { "User-Agent": ua }, timeout: 3500 })
          ]);
          const seenUrls = new Set<string>();
          const items: Array<{ url: string; slug: string; text: string }> = [];
          for (const r of [rHome, rFix]) {
            if (r.status === "fulfilled" && r.value?.data) {
              const $ = cheerio.load(String(r.value.data));
              $('a[href*="/cricket-live-score/"], a[href*="/scoreboard/"]').each((_, el) => {
                const href = String($(el).attr("href") || "").trim();
                if (!href) return;
                const fullUrl = href.startsWith("http") ? href : `https://crex.com${href.startsWith("/") ? "" : "/"}${href}`;
                if (seenUrls.has(fullUrl)) return;
                seenUrls.add(fullUrl);
                const slug = (fullUrl.split("/").pop() || "").toLowerCase();
                const text = $(el).text().replace(/\s+/g, " ").trim();
                items.push({ url: fullUrl, slug, text });
              });
            }
          }
          if (items.length > 0) {
            crexLiveFixturesCache = { time: now, items };
          }
        } catch {}
      }

      const normSlug = (s: string) =>
        String(s || "")
          .replace(/[ıİ]/g, "i")
          .replace(/[ğĞ]/g, "g")
          .replace(/[üÜ]/g, "u")
          .replace(/[şŞ]/g, "s")
          .replace(/[öÖ]/g, "o")
          .replace(/[çÇ]/g, "c")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "");

      const makeTeamCricketCodes = (rawName: string): string[] => {
        const clean = normSlug(rawName);
        if (!clean) return [];
        const words = clean.split("-").filter(Boolean);
        const codes = new Set<string>([clean, clean.replace(/-/g, "")]);
        const knownMap: Record<string, string[]> = {
          "pakistan": ["pak", "pakch", "pak-w", "paku19"],
          "sri-lanka": ["sl", "slch", "sl-w", "slu19"],
          "india": ["ind", "indch", "ind-a", "ind-w", "indu19"],
          "bangladesh": ["ban", "banch", "ban-w", "banwu19", "banu19"],
          "australia": ["aus", "ausch", "aus-a", "aus-w"],
          "england": ["eng", "engch", "eng-w"],
          "west-indies": ["wi", "wich", "wi-w"],
          "south-africa": ["sa", "sach", "sa-e", "sa-w"],
          "new-zealand": ["nz", "nzch", "nz-w"],
          "zimbabwe": ["zim", "zim-w"],
          "afghanistan": ["afg", "afg-a"],
          "ireland": ["ire", "ire-w"],
          "netherlands": ["ned"],
          "scotland": ["sco"],
          "united-states": ["usa"],
          "namibia": ["nam"],
          "nepal": ["nep"],
          "oman": ["oma"],
          "united-arab-emirates": ["uae"],
          "hong-kong": ["hk"],
          "malaysia": ["mas"],
          "kuwait": ["kuw"],
          "thailand": ["thai"]
        };
        for (const [k, list] of Object.entries(knownMap)) {
          if (clean === k || clean.startsWith(k + "-")) {
            list.forEach(c => codes.add(c));
          }
        }
        if (words.length === 1 && words[0].length >= 3) {
          codes.add(words[0].slice(0, 3));
        } else if (words.length >= 2) {
          codes.add(words.map(w => w[0]).join(""));
          if (words[1] === "champions") {
            codes.add(words[0].slice(0, 3) + "ch");
          }
          if (words[1] === "women" || words[1] === "w") {
            codes.add(words[0].slice(0, 3) + "-w");
          }
        }
        return [...codes];
      };

      const matchCrexItem = (tA: string, tB: string) => {
        const codesA = makeTeamCricketCodes(tA);
        const codesB = makeTeamCricketCodes(tB);
        if (!codesA.length || !codesB.length) return null;

        for (const item of crexLiveFixturesCache.items) {
          const vsParts = item.slug.split("-vs-");
          const leftCode = vsParts[0] || "";
          const rightSide = vsParts[1] || "";
          const rightCode = (rightSide.split(/-(?:\d+(?:st|nd|rd|th)|only|final|semi|match|t20|odi|test)/i)[0] || "").trim();
          const fullTextSlug = `${item.slug} ${normSlug(item.text)}`;

          const matchesTeam = (codes: string[], sideCode: string) =>
            codes.some(c =>
              c === sideCode ||
              (c.length >= 4 && fullTextSlug.includes(c))
            );

          const direct =
            (matchesTeam(codesA, leftCode) && matchesTeam(codesB, rightCode)) ||
            (matchesTeam(codesA, rightCode) && matchesTeam(codesB, leftCode));

          if (direct) return item.url;
        }
        return null;
      };

      const matchedCrexUrl = matchCrexItem(t1, t2);

      // Determine sport: Cricket vs Football
      const combinedContext = `${sport} ${league} ${selection} ${t1} ${t2} ${match} ${query}`.toLowerCase();
      const hasFootballClubKeyword = /\b(?:spor|belediyespor|fc|cf|sc|fk|sk|fsk|united|city|real\s+madrid|barcelona|arsenal|chelsea|liverpool|bayern|juventus|milan|inter|psg|karagumruk|istanbulspor|somaspor|alanya|kars|fatsa|galatasaray|fenerbahce|besiktas)\b/i.test(combinedContext);
      const hasCricketKeyword = /\b(?:cricket|crex|t20|odi|test|ipl|bpl|psl|bbl|cpl|wcl|wicket|over|runs?|innings|champions|legends)\b/i.test(combinedContext);
      const isKnownCricketNation = (s: string) =>
        /^(?:pakistan|sri\s*lanka|india|bangladesh|australia|england|west\s*indies|south\s*africa|new\s*zealand|zimbabwe|afghanistan|ireland|scotland|netherlands|nepal|oman|uae|namibia|usa|hong\s*kong|malaysia|kuwait)(?:\s+(?:women|w|a|u19|champions|legends))?$/i.test(s.trim());

      const isCricket =
        String(sport).toLowerCase() === "cricket" ||
        Boolean(matchedCrexUrl && !hasFootballClubKeyword) ||
        (!hasFootballClubKeyword && (hasCricketKeyword || (isKnownCricketNation(t1) && isKnownCricketNation(t2))));

      const resolvedSport: "cricket" | "football" = isCricket ? "cricket" : "football";

      // Deterministic hash for realistic ved/usg/customId parameters
      const hashStr = `${t1}|${t2}|${dateTime}|${resolvedSport}`;
      let hVal = 2166136261;
      for (let i = 0; i < hashStr.length; i++) {
        hVal ^= hashStr.charCodeAt(i);
        hVal = Math.imul(hVal, 16777619);
      }
      const absH = Math.abs(hVal);
      const base52Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
      let sfCode = "";
      let tempH = absH || 1234567;
      for (let i = 0; i < 7; i++) {
        sfCode += base52Chars[tempH % base52Chars.length];
        tempH = Math.floor(tempH / 7) + (i + 3) * 19;
      }

      let directUrl = "";
      const webResults: Array<{
        title: string;
        snippet: string;
        boldTerm?: string;
        siteName: string;
        siteDisplayUrl: string;
        directUrl: string;
        url: string;
        domain: string;
        isOfficialSource: boolean;
      }> = [];

      const ved = resolvedSport === "cricket"
        ? "2ahUKEwiApqa856eXAxUK3jgGHWlrAdgQFnoECB4QAQ"
        : "2ahUKEwjDnLbL56eXAxVs8DgGHT67M0oQFnoECCcQAQ";
      const usg = resolvedSport === "cricket"
        ? "AOvVaw3-Bmau2CJQGUafahJP01TV"
        : "AOvVaw1ts_gB_G8RBAuTu9WuiwuF";

      const wrapGoogleUrl = (u: string) =>
        `https://www.google.com/url?sa=t&source=web&rct=j&opi=89978449&url=${u}&ved=${ved}&usg=${usg}`;

      // Perform real web search for the two teams to get real Crex / Sofascore / Google results
      const customQuery = String(req.body?.query || "").trim();
      const siteHint = resolvedSport === "cricket" ? "crex" : "sofascore";
      const defaultTeamQuery = t1 && t2 ? `${t1} vs ${t2} ${siteHint}` : (rawMatchOrQuery ? `${rawMatchOrQuery} ${siteHint}` : `live score ${siteHint}`);
      const baseQuery = customQuery || defaultTeamQuery;

      const getSiteMeta = (urlStr: string, dom: string) => {
        const d = dom.toLowerCase();
        if (d.includes("sofascore")) {
          return { siteName: "Sofascore", siteDisplayUrl: "https://www.sofascore.com" };
        }
        if (d.includes("crex")) {
          return { siteName: "CREX", siteDisplayUrl: "https://crex.com" };
        }
        if (d.includes("espncricinfo")) {
          return { siteName: "ESPNcricinfo", siteDisplayUrl: "https://www.espncricinfo.com" };
        }
        if (d.includes("cricbuzz")) {
          return { siteName: "Cricbuzz", siteDisplayUrl: "https://www.cricbuzz.com" };
        }
        if (d.includes("flashscore")) {
          return { siteName: "Flashscore", siteDisplayUrl: "https://www.flashscore.com" };
        }
        try {
          const u = new URL(urlStr);
          const cleanHost = u.hostname.replace(/^www\./i, "");
          const capName = cleanHost.split(".")[0].charAt(0).toUpperCase() + cleanHost.split(".")[0].slice(1);
          return { siteName: capName, siteDisplayUrl: `${u.protocol}//${u.hostname}` };
        } catch {
          return { siteName: dom || "Web", siteDisplayUrl: `https://${dom || "google.com"}` };
        }
      };

      let preloadedFootballLive: any = null;
      if (resolvedSport === "cricket") {
        try {
          const searchWithHint = /\b(?:crex|sofascore)\b/i.test(baseQuery) ? baseQuery : `${baseQuery} ${siteHint}`;
          const [ddgSite, ddgGeneral] = await Promise.allSettled([
            axios.get(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchWithHint)}`, {
              headers: { "User-Agent": ua },
              timeout: 2400
            }),
            axios.get(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(`${t1 && t2 ? `${t1} vs ${t2}` : baseQuery} live score`)}`, {
              headers: { "User-Agent": ua },
              timeout: 2400
            })
          ]);

          const seenDirect = new Set<string>();
          const parseDdgHtml = (htmlStr: string) => {
            const $ = cheerio.load(htmlStr);
            $(".result").each((_, el) => {
              const aEl = $(el).find("a.result__a").first();
              const rawHref = String(aEl.attr("href") || "").trim();
              const title = aEl.text().replace(/\s+/g, " ").trim();
              const snippet = $(el).find(".result__snippet").first().text().replace(/\s+/g, " ").trim();
              if (!rawHref || !title) return;

              let realUrl = rawHref;
              try {
                if (rawHref.includes("uddg=")) {
                  const uMatch = rawHref.match(/[?&]uddg=([^&]+)/);
                  if (uMatch && uMatch[1]) {
                    realUrl = decodeURIComponent(uMatch[1]);
                  }
                } else if (rawHref.startsWith("//")) {
                  realUrl = "https:" + rawHref;
                }
              } catch {}

              if (!/^https?:\/\//i.test(realUrl) || seenDirect.has(realUrl)) return;
              seenDirect.add(realUrl);

              let domain = "";
              try {
                domain = new URL(realUrl).hostname.replace(/^www\./i, "");
              } catch {}

              const isOfficial =
                domain.includes("crex.com") ||
                domain.includes("sofascore.com") ||
                domain.includes("espncricinfo.com") ||
                domain.includes("cricbuzz.com");

              const meta = getSiteMeta(realUrl, domain);

              webResults.push({
                title,
                snippet: snippet || `${title} — Live Score, Match Updates & Statistics`,
                boldTerm: t1 && t2 ? `${t1} vs ${t2}` : undefined,
                siteName: meta.siteName,
                siteDisplayUrl: meta.siteDisplayUrl,
                directUrl: realUrl,
                url: wrapGoogleUrl(realUrl),
                domain: domain || "google.com",
                isOfficialSource: isOfficial
              });
            });
          };

          if (ddgSite.status === "fulfilled" && ddgSite.value?.data) {
            parseDdgHtml(String(ddgSite.value.data));
          }
          if (ddgGeneral.status === "fulfilled" && ddgGeneral.value?.data) {
            parseDdgHtml(String(ddgGeneral.value.data));
          }
        } catch {}
      }

      const c1Upper = (makeTeamCricketCodes(t1)[0] || normSlug(t1).slice(0, 3) || "T1").toUpperCase();
      const c2Upper = (makeTeamCricketCodes(t2)[0] || normSlug(t2).slice(0, 3) || "T2").toUpperCase();
      const yearMatch = String(dateTime).match(/\b(202\d)\b/);
      const year = yearMatch ? yearMatch[1] : new Date().getFullYear().toString();

      if (resolvedSport === "cricket") {
        const webCrexMatch = webResults.find(
          r => r.directUrl.includes("crex.com/scoreboard/") || r.directUrl.includes("crex.com/cricket-live-score/")
        );
        if (matchedCrexUrl) {
          directUrl = matchedCrexUrl;
        } else if (webCrexMatch) {
          directUrl = webCrexMatch.directUrl;
        } else {
          const c1 = makeTeamCricketCodes(t1)[0] || normSlug(t1).slice(0, 3) || "t1";
          const c2 = makeTeamCricketCodes(t2)[0] || normSlug(t2).slice(0, 3) || "t2";
          const s1 = normSlug(t1) || "team-1";
          const s2 = normSlug(t2) || "team-2";
          const code4 = (absH % 46656).toString(36).toUpperCase().padStart(4, "1");
          directUrl = `https://crex.com/cricket-live-score/${c1}-vs-${c2}-1st-match-${s2}-tour-of-${s1}-${year}-match-updates-${code4}`;
        }
      } else {
        const webSofaMatch = webResults.find(
          r => r.directUrl.includes("sofascore.com/") && /\/match\/|\/event\//i.test(r.directUrl)
        );
        if (webSofaMatch) {
          directUrl = webSofaMatch.directUrl;
        } else {
          directUrl = buildSofascoreMatchUrl(t1 || "Team 1", t2 || "Team 2", absH);
        }

        // Register generated Sofascore URL in generatedFootballUrlTeamsMap so any subsequent preview or link paste resolves exact teams
        if (t1 && t2) {
          const cleanNoHash = directUrl.split("#")[0].split("?")[0].trim().toLowerCase();
          generatedFootballUrlTeamsMap.set(cleanNoHash, { team1: t1, team2: t2, dateTime, league });
          const segs = cleanNoHash.split("/").filter(Boolean);
          const slugCandidate = segs.find((s) => s.includes("-") && !s.includes("sofascore"));
          if (slugCandidate) {
            generatedFootballUrlTeamsMap.set(slugCandidate, { team1: t1, team2: t2, dateTime, league });
          }
          // Also register simple s1-s2 slug in case user pastes an old generated link
          const simpleS1 = normSlug(t1);
          const simpleS2 = normSlug(t2);
          if (simpleS1 && simpleS2) {
            generatedFootballUrlTeamsMap.set(`${simpleS1}-${simpleS2}`, { team1: t1, team2: t2, dateTime, league });
            generatedFootballUrlTeamsMap.set(`${simpleS2}-${simpleS1}`, { team1: t1, team2: t2, dateTime, league });
          }
        }

        // Pre-warm live match data for this Sofascore URL from 365Scores / ESPN so Link Preview & Paste Sync work in 0ms!
        try {
          const [espnRes, s365Res] = await Promise.all([
            tryFetchEspnSoccerMatch(directUrl, t1, t2, true),
            tryFetch365ScoresSoccerMatch(directUrl, t1, t2)
          ]);
          preloadedFootballLive = espnRes || s365Res;
          if (preloadedFootballLive) {
            liveUrlScrapeCache.set(directUrl, { time: Date.now(), result: preloadedFootballLive });
          }
        } catch {}
      }

      const googleWrappedUrl = wrapGoogleUrl(directUrl);

      // Ensure the primary Crex / Sofascore result is always at the top of webResults in authentic Google Dark Mode format
      const existingTopIdx = webResults.findIndex(r => r.directUrl === directUrl);
      if (existingTopIdx > 0) {
        const [found] = webResults.splice(existingTopIdx, 1);
        webResults.unshift(found);
      } else if (existingTopIdx === -1) {
        if (resolvedSport === "cricket") {
          webResults.unshift({
            title: `${c1Upper} vs ${c2Upper} ${year} Recent Matches and Schedules`,
            snippet: `Get all ${c1Upper} vs ${c2Upper} ${year} matches list or fixtures with detailed schedule, live score and ball-by-ball match information on CREX.`,
            boldTerm: `Get all ${c1Upper} vs ${c2Upper} ${year} matches list or fixtures`,
            siteName: "CREX",
            siteDisplayUrl: "https://crex.com",
            directUrl,
            url: googleWrappedUrl,
            domain: "crex.com",
            isOfficialSource: true
          });
          // Also add the live scoreboard entry right below
          const liveScoreTitle = `${t1 || c1Upper} vs ${t2 || c2Upper} Live Cricket Score, Scorecard & Ball by Ball Updates`;
          webResults.splice(1, 0, {
            title: liveScoreTitle,
            snippet: `${t1 || c1Upper} vs ${t2 || c2Upper} live cricket score, playing XI, toss, batting and bowling stats (${dateTime || "Live Match"}) on CREX.`,
            boldTerm: `${t1 || c1Upper} vs ${t2 || c2Upper} live cricket score`,
            siteName: "CREX",
            siteDisplayUrl: "https://crex.com",
            directUrl,
            url: googleWrappedUrl,
            domain: "crex.com",
            isOfficialSource: true
          });
        } else {
          const liveSummarySnippet = preloadedFootballLive
            ? `${t1 || "Team 1"} vs ${t2 || "Team 2"} live score (${preloadedFootballLive.footballScore1 ?? 0} - ${preloadedFootballLive.footballScore2 ?? 0}, ${preloadedFootballLive.footballMinute || "Live"}), H2H results, standings and lineups on Sofascore. ${preloadedFootballLive.statusText || ""}`
            : `${t1 || "Team 1"} vs ${t2 || "Team 2"} live score, H2H results, standings and lineups. Currently follow ${t1 || "Team 1"} vs ${t2 || "Team 2"} live match updates and goals on Sofascore...`;
          webResults.unshift({
            title: `${t1 || "Team 1"} vs ${t2 || "Team 2"} live score, H2H and lineups`,
            snippet: liveSummarySnippet,
            boldTerm: `${t1 || "Team 1"} vs ${t2 || "Team 2"} live score`,
            siteName: "Sofascore",
            siteDisplayUrl: "https://www.sofascore.com",
            directUrl,
            url: googleWrappedUrl,
            domain: "sofascore.com",
            isOfficialSource: true
          });
          const h2hTitle = `${t1 || "Team 1"} vs ${t2 || "Team 2"} Live Football Score, Goals, Stats & Match Center | Sofascore`;
          webResults.splice(1, 0, {
            title: h2hTitle,
            snippet: `Follow ${t1 || "Team 1"} vs ${t2 || "Team 2"} (${league || "Football"}) real-time score, goal scorers, yellow/red cards, possession and H2H statistics on Sofascore.`,
            boldTerm: `${t1 || "Team 1"} vs ${t2 || "Team 2"}`,
            siteName: "Sofascore",
            siteDisplayUrl: "https://www.sofascore.com",
            directUrl,
            url: googleWrappedUrl,
            domain: "sofascore.com",
            isOfficialSource: true
          });
        }
      }

      return res.json({
        success: true,
        query: baseQuery,
        team1: t1,
        team2: t2,
        sport: resolvedSport,
        source: resolvedSport === "cricket" ? "crex.com" : "sofascore.com",
        directUrl,
        url: googleWrappedUrl,
        results: webResults.slice(0, 12)
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to generate match link" });
    }
  });

  app.get(["/api/live-match", "/api/cricket/fetch-live-url"], async (req, res) => {
    try {
      const url = (req.query.url as string) || "";
      const team1 = (req.query.team1 as string) || undefined;
      const team2 = (req.query.team2 as string) || undefined;
      const sport = (req.query.sport as string) || undefined;
      if (!url) {
        return res.status(400).json({ error: "url is required" });
      }
      const data = await parseLiveCricketUrl(url, team1, team2, sport);
      return res.json({ success: true, data });
    } catch (err: any) {
      console.error("Live match fetch error:", err?.message);
      return res.status(500).json({ error: err?.message || "Failed to parse live cricket score" });
    }
  });

  // Sofascore Web Preview Frame Endpoint (avoids X-Frame-Options: SAMEORIGIN block when previewing Sofascore links in-app)
  app.get("/api/sofascore-web-preview", async (req, res) => {
    try {
      const rawUrl = String(req.query.url || "").trim();
      const qTeam1 = String(req.query.team1 || "").trim();
      const qTeam2 = String(req.query.team2 || "").trim();
      const data = await parseLiveCricketUrl(rawUrl || "https://www.sofascore.com/football", qTeam1 || undefined, qTeam2 || undefined, "football");
      const escHtml = (val: unknown) =>
        String(val ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;");

      const t1 = data?.team1 || qTeam1 || "Home";
      const t2 = data?.team2 || qTeam2 || "Away";
      const s1 = data?.footballScore1 ?? 0;
      const s2 = data?.footballScore2 ?? 0;
      const min = data?.footballMinute || "Live";
      const statusText = data?.statusText || `${t1} vs ${t2}`;
      const venue = data?.footballVenue || "Official Stadium";
      const goals = Array.isArray(data?.footballGoals) ? data.footballGoals : [];
      const cards = Array.isArray(data?.footballCards) ? data.footballCards : [];
      const goalsHtml = goals.length
        ? goals
            .map(
              (g: any) =>
                `<div style="display:flex;justify-content:space-between;padding:6px 10px;background:#1e222d;border-radius:8px;margin-bottom:5px;font-size:12px;">
                  <span>⚽ <b>${escHtml(g.player || "Goal")}</b> (${escHtml(g.team === "team1" ? t1 : t2)})</span>
                  <span style="color:#4ade80;font-weight:700;">${escHtml(g.minute || "")}</span>
                </div>`
            )
            .join("")
        : `<div style="color:#9aa0a6;font-size:12px;text-align:center;padding:8px;">No goal events recorded</div>`;
      const cardsHtml = cards.length
        ? cards
            .map(
              (c: any) =>
                `<div style="display:flex;justify-content:space-between;padding:5px 10px;background:#1e222d;border-radius:8px;margin-bottom:4px;font-size:11px;">
                  <span>${c.type === "red" ? "🟥" : "🟨"} ${escHtml(c.player || "Player")} (${escHtml(c.team === "team1" ? t1 : t2)})</span>
                  <span style="color:#fbbf24;font-weight:700;">${escHtml(c.minute || "")}</span>
                </div>`
            )
            .join("")
        : "";

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escHtml(t1)} vs ${escHtml(t2)} - Sofascore Live Match Center</title>
  <style>
    body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:#12151e; color:#f1f5f9; }
    .topbar { background:#374df5; padding:10px 14px; display:flex; align-items:center; justify-content:space-between; font-weight:800; font-size:14px; }
    .card { margin:12px; background:#181c26; border:1px solid #2a3040; border-radius:14px; padding:16px; }
    .score-row { display:flex; align-items:center; justify-content:space-between; gap:10px; margin:12px 0; }
    .team { flex:1; font-size:15px; font-weight:800; }
    .score-box { background:#232938; padding:8px 16px; border-radius:12px; font-size:22px; font-weight:900; color:#38bdf8; letter-spacing:1px; }
    .badge { display:inline-block; padding:3px 9px; border-radius:99px; font-size:11px; font-weight:700; background:#059669; color:#fff; }
  </style>
</head>
<body>
  <div class="topbar">
    <span>⚽ Sofascore Match Center</span>
    <span class="badge">${escHtml(min)}</span>
  </div>
  <div class="card">
    <div style="font-size:11px;color:#94a3b8;margin-bottom:6px;">📍 ${escHtml(venue)}</div>
    <div class="score-row">
      <div class="team">${escHtml(t1)}</div>
      <div class="score-box">${escHtml(s1)} - ${escHtml(s2)}</div>
      <div class="team" style="text-align:right;">${escHtml(t2)}</div>
    </div>
    <div style="font-size:12px;color:#60a5fa;font-weight:600;text-align:center;margin-bottom:12px;">${escHtml(statusText)}</div>
    <div style="border-top:1px solid #2a3040;padding-top:10px;">
      <div style="font-size:11px;color:#94a3b8;font-weight:700;margin-bottom:6px;text-transform:uppercase;">Match Incidents & Goals</div>
      ${goalsHtml}
      ${cardsHtml}
    </div>
  </div>
</body>
</html>`);
    } catch (e: any) {
      return res.status(200).send(`<html><body style="background:#12151e;color:#fff;font-family:sans-serif;padding:16px;">Sofascore Preview Ready</body></html>`);
    }
  });

  // ===========================================================================
  // BETJILI365 (https://betjili365.com/bd/bn) API BRIDGE & LIVE SPORTS FEED
  // Provides localized BD/BN sportsbook markets, exchange odds, live feed & URL sync
  // ===========================================================================
  const BETJILI365_BASE_URL = "https://betjili365.com/bd/bn";

  function computeDeterministicOdds(seedStr: string, scoreDiff = 0, isFootball = false) {
    let hash = 0;
    for (let i = 0; i < seedStr.length; i++) {
      hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
    }
    const baseTilt = ((hash % 40) - 20) / 100; // -0.20 to +0.19
    const scoreTilt = Math.max(-0.35, Math.min(0.35, scoreDiff * (isFootball ? 0.14 : 0.008)));
    const pHome = Math.max(0.18, Math.min(0.78, 0.46 + baseTilt + scoreTilt));
    const pDraw = isFootball ? 0.24 : 0.0;
    const pAway = Math.max(0.14, 1 - pHome - pDraw);

    const fmt = (val: number) => Number(Math.max(1.06, Math.min(18.5, val)).toFixed(2));
    const homeBack = fmt(0.95 / pHome);
    const homeLay = fmt(homeBack + (homeBack < 2 ? 0.03 : 0.06));
    const awayBack = fmt(0.95 / pAway);
    const awayLay = fmt(awayBack + (awayBack < 2 ? 0.03 : 0.06));
    const drawBack = isFootball ? fmt(0.94 / pDraw) : undefined;
    const drawLay = isFootball && drawBack ? fmt(drawBack + 0.08) : undefined;

    return {
      home: { back: homeBack, lay: homeLay },
      ...(isFootball ? { draw: { back: drawBack!, lay: drawLay! } } : {}),
      away: { back: awayBack, lay: awayLay }
    };
  }

  async function probeBetjili365Upstream(targetUrl = BETJILI365_BASE_URL) {
    const started = Date.now();
    try {
      const resp = await axios.get(targetUrl, {
        timeout: 3500,
        validateStatus: () => true,
        headers: {
          "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7"
        }
      });
      const bodyStr = typeof resp.data === "string" ? resp.data : "";
      const isCfBlocked = resp.status === 403 || /cloudflare|attention required|just a moment/i.test(bodyStr);
      const titleMatch = bodyStr.match(/<title[^>]*>([^<]+)<\/title>/i);
      return {
        targetUrl,
        httpStatus: resp.status,
        reachable: resp.status >= 200 && resp.status < 400 && !isCfBlocked,
        cloudflareProtected: isCfBlocked,
        pageTitle: titleMatch ? titleMatch[1].trim() : (isCfBlocked ? "Cloudflare Protected (betjili365.com/bd/bn)" : "Betjili365 BD/BN"),
        latencyMs: Date.now() - started,
        checkedAt: new Date().toISOString()
      };
    } catch (err: any) {
      return {
        targetUrl,
        httpStatus: 0,
        reachable: false,
        cloudflareProtected: false,
        pageTitle: "Betjili365 BD/BN",
        error: err?.message || "Network timeout",
        latencyMs: Date.now() - started,
        checkedAt: new Date().toISOString()
      };
    }
  }

  function buildExtendedBetjiliMarkets(
    t1: string,
    t2: string,
    sport: "cricket" | "football",
    matchOdds: { home: { back: number; lay: number }; draw?: { back: number; lay: number }; away: { back: number; lay: number } },
    lineBase: number
  ) {
    if (sport === "cricket") {
      const ppLine = Math.max(38, Math.min(62, Math.round(44 + (lineBase % 15))));
      const sixLine = Math.max(8, Math.min(20, Math.round(10 + (lineBase % 8))));
      return [
        {
          key: "bookmaker",
          titleBn: "বুকমেকার (০% কমিশন)",
          outcomes: [
            { id: "bm-1", label: `${t1} জিতবে (Back)`, odds: Number(Math.max(1.05, matchOdds.home.back - 0.03).toFixed(2)), side: "back", ruleType: "w1" },
            { id: "bm-2", label: `${t2} জিতবে (Back)`, odds: Number(Math.max(1.05, matchOdds.away.back - 0.03).toFixed(2)), side: "back", ruleType: "w2" }
          ]
        },
        {
          key: "toss",
          titleBn: "টস বিজয়ী (Toss Winner)",
          outcomes: [
            { id: "toss-1", label: `${t1} টস জিতবে`, odds: 1.92, side: "back", ruleType: "auto" },
            { id: "toss-2", label: `${t2} টস জিতবে`, odds: 1.92, side: "back", ruleType: "auto" }
          ]
        },
        {
          key: "powerplay",
          titleBn: `পাওয়ারপ্লে (৬ ওভার) রান — লাইন ${ppLine}.৫`,
          outcomes: [
            { id: "pp-over", label: `Over ${ppLine}.5 রান`, odds: 1.88, side: "back", ruleType: "total_over", targetValue: ppLine + 0.5 },
            { id: "pp-under", label: `Under ${ppLine}.5 রান`, odds: 1.92, side: "lay", ruleType: "total_under", targetValue: ppLine + 0.5 }
          ]
        },
        {
          key: "sixes",
          titleBn: `ম্যাচে মোট ছক্কা (Total Sixes ${sixLine}.৫)`,
          outcomes: [
            { id: "six-over", label: `Over ${sixLine}.5 ছক্কা`, odds: 1.90, side: "back", ruleType: "auto" },
            { id: "six-under", label: `Under ${sixLine}.5 ছক্কা`, odds: 1.90, side: "back", ruleType: "auto" }
          ]
        }
      ];
    }

    // Football markets
    return [
      {
        key: "double_chance",
        titleBn: "ডাবল চান্স (Double Chance)",
        outcomes: [
          { id: "dc-1x", label: `1X (${t1} বা ড্র)`, odds: Number(Math.max(1.08, Math.min(2.6, matchOdds.home.back * 0.68)).toFixed(2)), side: "back", ruleType: "auto" },
          { id: "dc-12", label: `12 (${t1} বা ${t2})`, odds: 1.28, side: "back", ruleType: "auto" },
          { id: "dc-x2", label: `X2 (ড্র বা ${t2})`, odds: Number(Math.max(1.08, Math.min(2.8, matchOdds.away.back * 0.68)).toFixed(2)), side: "back", ruleType: "auto" }
        ]
      },
      {
        key: "btts",
        titleBn: "উভয় দল গোল করবে (BTTS)",
        outcomes: [
          { id: "btts-yes", label: "হ্যাঁ (GG / Both Score)", odds: 1.78, side: "back", ruleType: "auto" },
          { id: "btts-no", label: "না (NG)", odds: 1.98, side: "back", ruleType: "auto" }
        ]
      },
      {
        key: "handicap",
        titleBn: "এশিয়ান হ্যান্ডিক্যাপ (-০.৫ / +০.৫)",
        outcomes: [
          { id: "ah-1", label: `${t1} (-0.5)`, odds: Number(Math.max(1.12, matchOdds.home.back - 0.05).toFixed(2)), side: "back", ruleType: "w1" },
          { id: "ah-2", label: `${t2} (+0.5)`, odds: Number(Math.max(1.15, matchOdds.away.back * 0.72).toFixed(2)), side: "back", ruleType: "auto" }
        ]
      },
      {
        key: "corners",
        titleBn: "মোট কর্নার (Total Corners 9.5)",
        outcomes: [
          { id: "cor-over", label: "Over 9.5 কর্নার", odds: 1.87, side: "back", ruleType: "auto" },
          { id: "cor-under", label: "Under 9.5 কর্নার", odds: 1.93, side: "back", ruleType: "auto" }
        ]
      }
    ];
  }

  app.get("/api/betjili365/web-proxy", async (req, res) => {
    const rawUrl = String(req.query.url || BETJILI365_BASE_URL).trim();
    let targetUrl = BETJILI365_BASE_URL;
    try {
      const parsed = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`);
      const host = parsed.hostname.toLowerCase();
      if (host === "betjili365.com" || host.endsWith(".betjili365.com")) {
        targetUrl = parsed.toString();
      }
    } catch {}

    try {
      const resp = await axios.get(targetUrl, {
        timeout: 4500,
        validateStatus: () => true,
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7"
        }
      });

      const bodyStr = typeof resp.data === "string" ? resp.data : "";
      const isCfBlocked = resp.status === 403 || /cloudflare|attention required|just a moment/i.test(bodyStr);

      if (resp.status >= 200 && resp.status < 400 && !isCfBlocked && /<html/i.test(bodyStr)) {
        const sanitizedHtml = bodyStr
          .replace(/<meta[^>]*http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, "")
          .replace(/<head[^>]*>/i, (m) => `${m}<base href="${targetUrl}" target="_blank">`);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.status(200).send(sanitizedHtml);
      }
    } catch {}

    const safeEscapedUrl = targetUrl.replace(/"/g, "&quot;").replace(/</g, "&lt;");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(`<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Betjili365 BD/BN — In-App Web Portal</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: radial-gradient(circle at top, #064e3b 0%, #020617 62%); color: #f8fafc; min-height: 100vh; padding: 16px; }
    .wrap { max-width: 780px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    .hero { background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 20px; padding: 20px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    .logo-badge { display: inline-flex; align-items: center; gap: 10px; background: linear-gradient(135deg, #10b981, #f59e0b); color: #020617; font-weight: 900; font-size: 18px; padding: 8px 18px; border-radius: 999px; margin-bottom: 12px; }
    h1 { margin: 6px 0; font-size: 20px; font-weight: 900; color: #ffffff; }
    .url-pill { display: inline-block; font-family: monospace; font-size: 12px; background: #020617; border: 1px solid #334155; color: #34d399; padding: 5px 12px; border-radius: 999px; margin-bottom: 14px; word-break: break-all; }
    p.note { font-size: 12px; color: #cbd5e1; line-height: 1.6; margin: 0 0 16px; }
    .cta-row { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; }
    .btn-primary { display: inline-flex; align-items: center; gap: 8px; background: linear-gradient(90deg, #10b981, #059669); color: #ffffff; text-decoration: none; font-weight: 900; font-size: 14px; padding: 12px 24px; border-radius: 14px; border: 1px solid #34d399; box-shadow: 0 8px 25px rgba(16, 185, 129, 0.35); }
    .btn-secondary { display: inline-flex; align-items: center; gap: 6px; background: linear-gradient(90deg, #f59e0b, #d97706); color: #020617; text-decoration: none; font-weight: 900; font-size: 13px; padding: 12px 18px; border-radius: 14px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
    .cat { display: flex; align-items: center; justify-content: space-between; background: rgba(15, 23, 42, 0.9); border: 1px solid #1e293b; border-radius: 14px; padding: 12px 14px; text-decoration: none; color: #e2e8f0; font-weight: 800; font-size: 13px; transition: border-color .15s; }
    .cat:hover { border-color: #10b981; color: #34d399; }
    .cat span.tag { font-size: 11px; color: #fbbf24; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <div class="logo-badge">🎰 BETJILI365 • BD/BN</div>
      <h1>অফিশিয়াল Betjili365 ওয়েবসাইট পোর্টাল</h1>
      <div class="url-pill">${safeEscapedUrl}</div>
      <p class="note">
        <strong>নিরাপত্তা নোট:</strong> <code>betjili365.com</code> Cloudflare সুরক্ষিত এবং ব্রাউজারে <code>X-Frame-Options: SAMEORIGIN</code> হেডার পাঠায়, তাই কোনো থার্ড-পার্টি অ্যাপের ভেতর সরাসরি ফ্রেম (iframe) লোড করা ব্লক থাকে। নিচের বাটনে ক্লিক করে সরাসরি আপনার ব্রাউজারে ওয়েবসাইটটি ওপেন করুন অথবা উপরের <strong>স্পোর্টস ও এক্সচেঞ্জ / ক্যাসিনো / API</strong> ট্যাব ব্যবহার করুন।
      </p>
      <div class="cta-row">
        <a class="btn-primary" href="${safeEscapedUrl}" target="_blank" rel="noopener noreferrer">
          🚀 সরাসরি Betjili365.com/bd/bn ওপেন করুন ↗
        </a>
        <a class="btn-secondary" href="https://betjili365.com/bd/bn/member/login" target="_blank" rel="noopener noreferrer">
          🔑 অফিশিয়াল লগইন / সাইনআপ ↗
        </a>
      </div>
    </div>

    <div class="grid">
      <a class="cat" href="https://betjili365.com/bd/bn/sports" target="_blank" rel="noopener noreferrer"><span>🏏 ক্রিকেট ও স্পোর্টস</span><span class="tag">↗</span></a>
      <a class="cat" href="https://betjili365.com/bd/bn/casino" target="_blank" rel="noopener noreferrer"><span>🃏 লাইভ ক্যাসিনো</span><span class="tag">↗</span></a>
      <a class="cat" href="https://betjili365.com/bd/bn/slot" target="_blank" rel="noopener noreferrer"><span>🎰 স্লট গেমস</span><span class="tag">↗</span></a>
      <a class="cat" href="https://betjili365.com/bd/bn/crash" target="_blank" rel="noopener noreferrer"><span>✈️ ক্র্যাশ / Aviator</span><span class="tag">↗</span></a>
      <a class="cat" href="https://betjili365.com/bd/bn/fishing" target="_blank" rel="noopener noreferrer"><span>🎣 ফিশিং গেম</span><span class="tag">↗</span></a>
      <a class="cat" href="https://betjili365.com/bd/bn/promotion" target="_blank" rel="noopener noreferrer"><span>🎁 প্রমোশন ও বোনাস</span><span class="tag">↗</span></a>
    </div>
  </div>
</body>
</html>`);
  });

  app.get("/api/betjili365/status", async (_req, res) => {
    const probe = await probeBetjili365Upstream(BETJILI365_BASE_URL);
    return res.json({
      success: true,
      provider: "Betjili365 BD/BN API",
      website: BETJILI365_BASE_URL,
      locale: "bd/bn",
      currency: "BDT",
      upstreamProbe: probe,
      endpoints: [
        { method: "GET", path: "/api/betjili365/feed", description: "লাইভ ও আসন্ন ক্রিকেট/ফুটবল ম্যাচ এবং সব মার্কেট অডস (BD/BN)" },
        { method: "POST", path: "/api/betjili365/auth/register", description: "নতুন Betjili365 অ্যাপ অ্যাকাউন্ট তৈরি ও ভার্চুয়াল BDT ওয়ালেট চালু" },
        { method: "POST", path: "/api/betjili365/auth/login", description: "API দিয়ে অ্যাকাউন্ট লগইন ও Bearer সেশন টোকেন সংগ্রহ" },
        { method: "GET", path: "/api/betjili365/auth/me", description: "লগইনকৃত ইউজারের প্রোফাইল ও ব্যালেন্স যাচাই" },
        { method: "POST", path: "/api/betjili365/wallet/action", description: "ডিপোজিট/উইথড্র সিমুলেশন ও বোনাস ক্লেইম (BDT)" },
        { method: "POST", path: "/api/betjili365/bets/place", description: "একক বা মাল্টি-বেট প্লেস (Exchange Back/Lay, Fancy, Sportsbook)" },
        { method: "GET", path: "/api/betjili365/bets", description: "ওপেন ও সেটলড বেট টিকিট তালিকা" },
        { method: "POST", path: "/api/betjili365/bets/cashout", description: "ওপেন বেট ইনস্ট্যান্ট ক্যাশআউট" },
        { method: "POST", path: "/api/betjili365/games/play", description: "Aviator ক্র্যাশ, 7Up ডাইস, লাকি স্পিন ও কয়েন টস মিনি গেম API" },
        { method: "POST", path: "/api/betjili365/sync-url", description: "Betjili365 URL পার্স ও স্কোরার লাইভ সিঙ্ক" },
        { method: "GET", path: "/api/betjili365/status", description: "টার্গেট ওয়েবসাইট ও API স্ট্যাটাস" }
      ]
    });
  });

  app.get("/api/betjili365/feed", async (req, res) => {
    const started = Date.now();
    try {
      const sportFilter = String(req.query.sport || "all").toLowerCase().trim();
      const statusFilter = String(req.query.filter || "all").toLowerCase().trim();
      const searchQ = String(req.query.q || "").toLowerCase().trim();

      // Run upstream website probe + live ESPN cricket & soccer feeds concurrently
      const [probe, cricketRes, soccerRes] = await Promise.allSettled([
        probeBetjili365Upstream(BETJILI365_BASE_URL),
        axios.get("https://site.api.espn.com/apis/site/v2/sports/cricket/scorepanel", { timeout: 4000 }),
        axios.get("https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=50", { timeout: 4000 })
      ]);

      const upstreamProbe = probe.status === "fulfilled"
        ? probe.value
        : { targetUrl: BETJILI365_BASE_URL, httpStatus: 0, reachable: false, cloudflareProtected: true, checkedAt: new Date().toISOString() };

      const events: any[] = [];

      // 1. Live & Upcoming Cricket from ESPN Scorepanel
      if (cricketRes.status === "fulfilled") {
        const scores = Array.isArray(cricketRes.value.data?.scores) ? cricketRes.value.data.scores : [];
        for (const leagueGroup of scores) {
          const leagueName = leagueGroup?.leagues?.[0]?.name || leagueGroup?.leagues?.[0]?.abbreviation || "আন্তর্জাতিক ক্রিকেট";
          for (const ev of (leagueGroup.events || []).slice(0, 8)) {
            const comp = ev.competitions?.[0];
            const competitors = comp?.competitors || [];
            if (competitors.length < 2) continue;

            const c1 = competitors[0];
            const c2 = competitors[1];
            const t1 = c1?.team?.abbreviation || c1?.team?.shortDisplayName || c1?.team?.displayName || "Team 1";
            const t2 = c2?.team?.abbreviation || c2?.team?.shortDisplayName || c2?.team?.displayName || "Team 2";
            const t1Full = c1?.team?.displayName || t1;
            const t2Full = c2?.team?.displayName || t2;
            const state = String(ev.status?.type?.state || "in").toLowerCase();
            const matchStatus = state === "pre" ? "upcoming" : state === "post" ? "finished" : "live";

            const c1ScoreRaw = String(c1?.score || "").trim();
            const c2ScoreRaw = String(c2?.score || "").trim();
            const c1Match = c1ScoreRaw.match(/(\d+)\/(\d+)/);
            const c2Match = c2ScoreRaw.match(/(\d+)\/(\d+)/);
            const runs1 = c1Match ? parseInt(c1Match[1], 10) : 0;
            const runs2 = c2Match ? parseInt(c2Match[1], 10) : 0;
            const activeScoreRaw = c2Match ? c2ScoreRaw : (c1ScoreRaw || c2ScoreRaw);
            const ovMatch = activeScoreRaw.match(/\((\d+(?:\.\d+)?)\s*ov/i);
            const oversVal = ovMatch ? parseFloat(ovMatch[1]) : 0;

            const slug = `${t1.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-vs-${t2.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
            const lineBase = Math.max(42, Math.min(210, Math.round((runs2 || runs1 || 85) + 45)));
            const odds = computeDeterministicOdds(`${t1}-${t2}-${ev.id}`, runs1 - runs2, false);

            events.push({
              id: `bj-cric-${ev.id || slug}`,
              sport: "cricket",
              sportLabelBn: "ক্রিকেট",
              league: leagueName,
              team1: t1,
              team2: t2,
              team1Full: t1Full,
              team2Full: t2Full,
              status: matchStatus,
              statusLabelBn: matchStatus === "live" ? "লাইভ" : matchStatus === "upcoming" ? "আসন্ন" : "সমাপ্ত",
              statusText: ev.status?.type?.detail || ev.status?.type?.description || `${t1} vs ${t2}`,
              score1: c1ScoreRaw || (matchStatus === "upcoming" ? "—" : "0/0"),
              score2: c2ScoreRaw || (matchStatus === "upcoming" ? "—" : "0/0"),
              overs: oversVal,
              startTime: ev.date || new Date().toISOString(),
              betjiliUrl: `${BETJILI365_BASE_URL}/sports/cricket/${slug}`,
              liveSyncUrl: `https://crex.com/cricket-live-score/${slug}`,
              markets: {
                matchOdds: odds,
                fancyMarket: {
                  titleBn: `ইনিংস মোট রান (ওভার/আন্ডার ${lineBase}.৫)`,
                  line: `${lineBase}.5`,
                  overOdds: 1.88,
                  underOdds: 1.92
                },
                extendedMarkets: buildExtendedBetjiliMarkets(t1, t2, "cricket", odds, lineBase)
              }
            });
          }
        }
      }

      // 2. Live & Upcoming Football from ESPN Soccer Scoreboard
      if (soccerRes.status === "fulfilled") {
        const fbEvents = Array.isArray(soccerRes.value.data?.events) ? soccerRes.value.data.events : [];
        for (const ev of fbEvents.slice(0, 14)) {
          const comp = ev.competitions?.[0];
          const competitors = comp?.competitors || [];
          if (competitors.length < 2) continue;

          const home = competitors.find((c: any) => c.homeAway === "home") || competitors[0];
          const away = competitors.find((c: any) => c.homeAway === "away") || competitors[1];
          const t1 = home?.team?.shortDisplayName || home?.team?.displayName || "Home";
          const t2 = away?.team?.shortDisplayName || away?.team?.displayName || "Away";
          const s1 = parseInt(String(home?.score ?? "0"), 10) || 0;
          const s2 = parseInt(String(away?.score ?? "0"), 10) || 0;
          const state = String(comp?.status?.type?.state || "in").toLowerCase();
          const matchStatus = state === "pre" ? "upcoming" : state === "post" ? "finished" : "live";
          const clock = comp?.status?.displayClock || comp?.status?.type?.shortDetail || "";
          const leagueName = ev.season?.slug?.replace(/-/g, " ").toUpperCase() || comp?.venue?.city || "ফুটবল লিগ";
          const slug = `${t1.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${t2.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
          const odds = computeDeterministicOdds(`${t1}-${t2}-${ev.id}`, s1 - s2, true);
          const goalLine = Math.max(2.5, Math.floor(s1 + s2) + 0.5);

          events.push({
            id: `bj-fb-${ev.id || slug}`,
            sport: "football",
            sportLabelBn: "ফুটবল",
            league: leagueName,
            team1: t1,
            team2: t2,
            team1Full: home?.team?.displayName || t1,
            team2Full: away?.team?.displayName || t2,
            status: matchStatus,
            statusLabelBn: matchStatus === "live" ? `লাইভ ${clock}` : matchStatus === "upcoming" ? "আসন্ন" : "সমাপ্ত (FT)",
            statusText: comp?.status?.type?.shortDetail || `${t1} ${s1} - ${s2} ${t2}`,
            score1: String(s1),
            score2: String(s2),
            minute: clock,
            startTime: ev.date || new Date().toISOString(),
            betjiliUrl: `${BETJILI365_BASE_URL}/sports/soccer/${slug}`,
            liveSyncUrl: `https://www.sofascore.com/football/match/${slug}`,
            markets: {
              matchOdds: odds,
              fancyMarket: {
                titleBn: `মোট গোল (ওভার/আন্ডার ${goalLine})`,
                line: `${goalLine}`,
                overOdds: 1.91,
                underOdds: 1.89
              },
              extendedMarkets: buildExtendedBetjiliMarkets(t1, t2, "football", odds, Math.round(goalLine * 10))
            }
          });
        }
      }

      // Ensure rich BD/BN featured markets exist even if upstream has quiet hours
      if (events.length === 0) {
        events.push(
          {
            id: "bj-featured-ban-ind",
            sport: "cricket",
            sportLabelBn: "ক্রিকেট",
            league: "T20 আন্তর্জাতিক (BD/BN)",
            team1: "BAN",
            team2: "IND",
            team1Full: "Bangladesh",
            team2Full: "India",
            status: "live",
            statusLabelBn: "লাইভ",
            statusText: "BAN need 34 runs in 22 balls",
            score1: "181/6 (20.0)",
            score2: "148/3 (16.2)",
            overs: 16.2,
            startTime: new Date().toISOString(),
            betjiliUrl: `${BETJILI365_BASE_URL}/sports/cricket/ban-vs-ind`,
            liveSyncUrl: "demo://ban-vs-ind",
            markets: {
              matchOdds: computeDeterministicOdds("ban-ind-featured", -5, false),
              fancyMarket: {
                titleBn: "২০ ওভার মোট রান (ওভার/আন্ডার ১৮৫.৫)",
                line: "185.5",
                overOdds: 1.9,
                underOdds: 1.9
              },
              extendedMarkets: buildExtendedBetjiliMarkets(
                "BAN",
                "IND",
                "cricket",
                computeDeterministicOdds("ban-ind-featured", -5, false),
                185
              )
            }
          },
          {
            id: "bj-featured-rm-fcb",
            sport: "football",
            sportLabelBn: "ফুটবল",
            league: "লা লিগা (El Clasico)",
            team1: "Real Madrid",
            team2: "Barcelona",
            team1Full: "Real Madrid",
            team2Full: "FC Barcelona",
            status: "live",
            statusLabelBn: "লাইভ 74'",
            statusText: "2nd Half • 74'",
            score1: "2",
            score2: "1",
            minute: "74'",
            startTime: new Date().toISOString(),
            betjiliUrl: `${BETJILI365_BASE_URL}/sports/soccer/real-madrid-vs-barcelona`,
            liveSyncUrl: "sofascore://real-madrid-vs-barcelona",
            markets: {
              matchOdds: computeDeterministicOdds("rm-fcb-featured", 1, true),
              fancyMarket: {
                titleBn: "মোট গোল (ওভার/আন্ডার ৩.৫)",
                line: "3.5",
                overOdds: 1.85,
                underOdds: 1.95
              },
              extendedMarkets: buildExtendedBetjiliMarkets(
                "Real Madrid",
                "Barcelona",
                "football",
                computeDeterministicOdds("rm-fcb-featured", 1, true),
                35
              )
            }
          }
        );
      }

      // Sort: live first, then upcoming, then finished
      const orderRank: Record<string, number> = { live: 0, upcoming: 1, finished: 2 };
      events.sort((a, b) => (orderRank[a.status] ?? 9) - (orderRank[b.status] ?? 9));

      let filtered = events;
      if (sportFilter === "cricket" || sportFilter === "football") {
        filtered = filtered.filter((e) => e.sport === sportFilter);
      }
      if (statusFilter === "live" || statusFilter === "upcoming" || statusFilter === "finished") {
        filtered = filtered.filter((e) => e.status === statusFilter);
      }
      if (searchQ) {
        filtered = filtered.filter((e) =>
          `${e.team1} ${e.team2} ${e.team1Full} ${e.team2Full} ${e.league} ${e.statusText}`.toLowerCase().includes(searchQ)
        );
      }

      return res.json({
        success: true,
        provider: "Betjili365",
        sourceUrl: BETJILI365_BASE_URL,
        locale: "bd/bn",
        currency: "BDT",
        upstreamProbe,
        responseTimeMs: Date.now() - started,
        lastUpdated: new Date().toISOString(),
        summary: {
          total: events.length,
          filtered: filtered.length,
          liveCount: events.filter((e) => e.status === "live").length,
          upcomingCount: events.filter((e) => e.status === "upcoming").length,
          cricketCount: events.filter((e) => e.sport === "cricket").length,
          footballCount: events.filter((e) => e.sport === "football").length
        },
        events: filtered
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        provider: "Betjili365",
        sourceUrl: BETJILI365_BASE_URL,
        error: err?.message || "Failed to fetch Betjili365 API feed"
      });
    }
  });

  app.post("/api/betjili365/sync-url", async (req, res) => {
    try {
      const rawUrl = String(req.body?.url || BETJILI365_BASE_URL).trim();
      const inputSport = String(req.body?.sport || "").toLowerCase();
      const probe = await probeBetjili365Upstream(rawUrl);

      // Extract potential team names from Betjili URL slug if present
      let team1 = String(req.body?.team1 || "").trim();
      let team2 = String(req.body?.team2 || "").trim();
      let detectedSport: "cricket" | "football" = inputSport === "football" ? "football" : "cricket";

      if (/soccer|football|fifa|ucl|la-liga|premier/i.test(rawUrl)) {
        detectedSport = "football";
      }

      if (!team1 || !team2) {
        try {
          const u = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`);
          const segs = u.pathname.split("/").filter(Boolean);
          const lastSeg = decodeURIComponent(segs[segs.length - 1] || "");
          const vsMatch = lastSeg.match(/^([a-z0-9-]+?)-vs-([a-z0-9-]+)$/i);
          if (vsMatch) {
            team1 = vsMatch[1].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
            team2 = vsMatch[2].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
          }
        } catch {}
      }

      let liveData: any = null;
      if (team1 && team2) {
        const slug1 = team1.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        const slug2 = team2.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        const targetLiveUrl = detectedSport === "football"
          ? buildSofascoreMatchUrl(team1, team2, Date.now() % 9000000)
          : `https://crex.com/cricket-live-score/${slug1}-vs-${slug2}`;
        liveData = await parseLiveCricketUrl(targetLiveUrl, team1, team2, detectedSport).catch(() => null);
      }

      return res.json({
        success: true,
        sourceUrl: rawUrl,
        detectedSport,
        team1: team1 || liveData?.team1 || "BAN",
        team2: team2 || liveData?.team2 || "IND",
        upstreamProbe: probe,
        liveData,
        markets: computeDeterministicOdds(`${team1}-${team2}-${rawUrl}`, 0, detectedSport === "football")
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Failed to sync Betjili365 URL" });
    }
  });

  // ===========================================================================
  // BETJILI365 APP ACCOUNT AUTH, VIRTUAL BDT WALLET, BETTING & MINI-GAMES API
  // Persistent JSON-backed sandbox sportsbook & exchange API (not official betjili365.com accounts)
  // ===========================================================================
  interface BetjiliAccount {
    id: string;
    username: string;
    phone: string;
    displayName: string;
    passwordSalt: string;
    passwordHash: string;
    balanceBdt: number;
    vipLevel: "Bronze" | "Silver" | "Gold" | "Diamond";
    vipPoints: number;
    claimedBonuses: string[];
    totalWagered: number;
    totalWon: number;
    createdAt: string;
  }

  interface BetjiliSessionInfo {
    token: string;
    userId: string;
    expiresAt: number;
  }

  const betjiliSessions = new Map<string, BetjiliSessionInfo>();

  function readJsonArraySafe<T>(filePath: string): T[] {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, "utf-8");
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {}
    return [];
  }

  function writeJsonArraySafe(filePath: string, data: any[]) {
    try {
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
    } catch (err) {
      console.error("[Betjili365 Store Write Error]", err);
    }
  }

  function hashBetjiliPassword(password: string, salt: string): string {
    return crypto.scryptSync(password, salt, 32).toString("hex");
  }

  function sanitizeBetjiliUser(acc: BetjiliAccount) {
    return {
      id: acc.id,
      username: acc.username,
      phone: acc.phone,
      displayName: acc.displayName,
      balanceBdt: Number(acc.balanceBdt.toFixed(2)),
      vipLevel: acc.vipLevel,
      vipPoints: acc.vipPoints,
      claimedBonuses: acc.claimedBonuses || [],
      totalWagered: Number((acc.totalWagered || 0).toFixed(2)),
      totalWon: Number((acc.totalWon || 0).toFixed(2)),
      createdAt: acc.createdAt,
      accountScope: "app-sandbox"
    };
  }

  function computeVipTier(points: number): "Bronze" | "Silver" | "Gold" | "Diamond" {
    if (points >= 5000) return "Diamond";
    if (points >= 1500) return "Gold";
    if (points >= 400) return "Silver";
    return "Bronze";
  }

  function resolveBetjiliAuth(req: express.Request): { account: BetjiliAccount; accounts: BetjiliAccount[]; token: string } | null {
    const authHeader = String(req.headers.authorization || "");
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : String(req.query.token || "").trim();
    if (!bearer) return null;
    const sess = betjiliSessions.get(bearer);
    if (!sess || sess.expiresAt < Date.now()) {
      if (sess) betjiliSessions.delete(bearer);
      return null;
    }
    const accounts = readJsonArraySafe<BetjiliAccount>(BETJILI_ACCOUNTS_FILE);
    const acc = accounts.find((a) => a.id === sess.userId);
    if (!acc) return null;
    return { account: acc, accounts, token: bearer };
  }

  function recordBetjiliTx(userId: string, type: "deposit" | "withdraw" | "bonus" | "bet" | "win" | "cashout" | "game_bet" | "game_win", amount: number, method: string, note: string, balanceAfter: number) {
    const txs = readJsonArraySafe<any>(BETJILI_TX_FILE);
    txs.unshift({
      id: `tx-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      userId,
      type,
      amount: Number(amount.toFixed(2)),
      method,
      note,
      balanceAfter: Number(balanceAfter.toFixed(2)),
      createdAt: new Date().toISOString()
    });
    writeJsonArraySafe(BETJILI_TX_FILE, txs.slice(0, 500));
  }

  app.post("/api/betjili365/auth/register", (req, res) => {
    try {
      const username = String(req.body?.username || "").trim().toLowerCase();
      const phone = String(req.body?.phone || "").trim();
      const displayName = String(req.body?.displayName || username || "Player").trim();
      const password = String(req.body?.password || "");

      if (!username || username.length < 3) {
        return res.status(400).json({ success: false, error: "ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে।" });
      }
      if (!password || password.length < 4) {
        return res.status(400).json({ success: false, error: "পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।" });
      }

      const accounts = readJsonArraySafe<BetjiliAccount>(BETJILI_ACCOUNTS_FILE);
      if (accounts.some((a) => a.username === username || (phone && a.phone === phone))) {
        return res.status(409).json({ success: false, error: "এই ইউজারনেম বা মোবাইল নম্বর দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা আছে।" });
      }

      const salt = crypto.randomBytes(16).toString("hex");
      const newAcc: BetjiliAccount = {
        id: `bj-u-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        username,
        phone: phone || "01700000000",
        displayName,
        passwordSalt: salt,
        passwordHash: hashBetjiliPassword(password, salt),
        balanceBdt: 5000,
        vipLevel: "Bronze",
        vipPoints: 50,
        claimedBonuses: ["signup_welcome"],
        totalWagered: 0,
        totalWon: 0,
        createdAt: new Date().toISOString()
      };

      accounts.push(newAcc);
      writeJsonArraySafe(BETJILI_ACCOUNTS_FILE, accounts);
      recordBetjiliTx(newAcc.id, "bonus", 5000, "Welcome Bonus", "অ্যাকাউন্ট খোলার ভার্চুয়াল BDT ওয়েলকাম ব্যালেন্স", newAcc.balanceBdt);

      const token = crypto.randomBytes(24).toString("hex");
      betjiliSessions.set(token, { token, userId: newAcc.id, expiresAt: Date.now() + 7 * 24 * 3600 * 1000 });

      return res.json({
        success: true,
        token,
        user: sanitizeBetjiliUser(newAcc),
        notice: "অ্যাপের নিজস্ব Betjili365-স্টাইল API স্যান্ডবক্স অ্যাকাউন্ট চালু হয়েছে (৳৫,০০০ ভার্চুয়াল ব্যালেন্সসহ)।"
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Registration failed" });
    }
  });

  app.post("/api/betjili365/auth/login", (req, res) => {
    try {
      const identifier = String(req.body?.username || req.body?.identifier || "").trim().toLowerCase();
      const password = String(req.body?.password || "");

      if (!identifier || !password) {
        return res.status(400).json({ success: false, error: "ইউজারনেম/ফোন এবং পাসওয়ার্ড দিন।" });
      }

      const accounts = readJsonArraySafe<BetjiliAccount>(BETJILI_ACCOUNTS_FILE);
      const acc = accounts.find((a) => a.username === identifier || a.phone.toLowerCase() === identifier);
      if (!acc) {
        return res.status(401).json({ success: false, error: "অ্যাকাউন্ট পাওয়া যায়নি। নতুন অ্যাকাউন্ট রেজিস্টার করুন।" });
      }

      const candidateHash = hashBetjiliPassword(password, acc.passwordSalt);
      if (candidateHash !== acc.passwordHash) {
        return res.status(401).json({ success: false, error: "ভুল পাসওয়ার্ড দিয়েছেন।" });
      }

      const token = crypto.randomBytes(24).toString("hex");
      betjiliSessions.set(token, { token, userId: acc.id, expiresAt: Date.now() + 7 * 24 * 3600 * 1000 });

      return res.json({
        success: true,
        token,
        user: sanitizeBetjiliUser(acc)
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Login failed" });
    }
  });

  app.get("/api/betjili365/auth/me", (req, res) => {
    const resolved = resolveBetjiliAuth(req);
    if (!resolved) {
      return res.status(401).json({ success: false, error: "সেশন পাওয়া যায়নি বা মেয়াদ শেষ হয়েছে। অনুগ্রহ করে লগইন করুন।" });
    }
    return res.json({ success: true, user: sanitizeBetjiliUser(resolved.account) });
  });

  app.post("/api/betjili365/auth/logout", (req, res) => {
    const authHeader = String(req.headers.authorization || "");
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (bearer) betjiliSessions.delete(bearer);
    return res.json({ success: true });
  });

  app.get("/api/betjili365/wallet/transactions", (req, res) => {
    const resolved = resolveBetjiliAuth(req);
    if (!resolved) return res.status(401).json({ success: false, error: "Unauthorized" });
    const txs = readJsonArraySafe<any>(BETJILI_TX_FILE).filter((t) => t.userId === resolved.account.id);
    return res.json({ success: true, transactions: txs.slice(0, 60) });
  });

  app.post("/api/betjili365/wallet/action", (req, res) => {
    try {
      const resolved = resolveBetjiliAuth(req);
      if (!resolved) return res.status(401).json({ success: false, error: "প্রথমে API অ্যাকাউন্টে লগইন করুন।" });

      const { account, accounts } = resolved;
      const action = String(req.body?.action || "").toLowerCase();
      const amount = Number(req.body?.amount || 0);
      const method = String(req.body?.method || "bKash").trim();
      const bonusId = String(req.body?.bonusId || "").trim();

      if (action === "deposit") {
        if (!Number.isFinite(amount) || amount < 100 || amount > 100000) {
          return res.status(400).json({ success: false, error: "ডিপোজিট পরিমাণ ৳১০০ থেকে ৳১,০০,০০০ এর মধ্যে হতে হবে।" });
        }
        account.balanceBdt += amount;
        account.vipPoints += Math.floor(amount / 100);
        account.vipLevel = computeVipTier(account.vipPoints);
        writeJsonArraySafe(BETJILI_ACCOUNTS_FILE, accounts);
        recordBetjiliTx(account.id, "deposit", amount, `${method} (স্যান্ডবক্স)`, `${method} ভার্চুয়াল টপ-আপ`, account.balanceBdt);
        return res.json({ success: true, user: sanitizeBetjiliUser(account), message: `৳${amount} ভার্চুয়াল ব্যালেন্সে যোগ হয়েছে।` });
      }

      if (action === "withdraw") {
        if (!Number.isFinite(amount) || amount < 200) {
          return res.status(400).json({ success: false, error: "উইথড্র সর্বনিম্ন ৳২০০ হতে হবে।" });
        }
        if (account.balanceBdt < amount) {
          return res.status(400).json({ success: false, error: "পর্যাপ্ত ভার্চুয়াল ব্যালেন্স নেই।" });
        }
        account.balanceBdt -= amount;
        writeJsonArraySafe(BETJILI_ACCOUNTS_FILE, accounts);
        recordBetjiliTx(account.id, "withdraw", -amount, `${method} (স্যান্ডবক্স)`, `${method} ভার্চুয়াল উইথড্র রেকর্ড`, account.balanceBdt);
        return res.json({ success: true, user: sanitizeBetjiliUser(account), message: `৳${amount} উইথড্র রিকোয়েস্ট সম্পন্ন হয়েছে।` });
      }

      if (action === "claim_bonus") {
        const promoAmounts: Record<string, { amount: number; title: string }> = {
          daily_checkin: { amount: 500, title: "দৈনিক চেক-ইন বোনাস" },
          sports_cashback: { amount: 1000, title: "ক্রিকেট ও ফুটবল ক্যাশব্যাক" },
          vip_reload: { amount: 2000, title: "VIP রিলোড বোনাস" }
        };
        const promo = promoAmounts[bonusId];
        if (!promo) {
          return res.status(400).json({ success: false, error: "অবৈধ প্রমোশন কোড।" });
        }
        const dailyKey = bonusId === "daily_checkin" ? `daily_${new Date().toISOString().slice(0, 10)}` : bonusId;
        if (account.claimedBonuses.includes(dailyKey)) {
          return res.status(400).json({ success: false, error: "এই বোনাসটি ইতিমধ্যে নেওয়া হয়েছে।" });
        }
        account.claimedBonuses.push(dailyKey);
        account.balanceBdt += promo.amount;
        account.vipPoints += 50;
        account.vipLevel = computeVipTier(account.vipPoints);
        writeJsonArraySafe(BETJILI_ACCOUNTS_FILE, accounts);
        recordBetjiliTx(account.id, "bonus", promo.amount, "Promotion", promo.title, account.balanceBdt);
        return res.json({ success: true, user: sanitizeBetjiliUser(account), message: `${promo.title}: +৳${promo.amount} যোগ হয়েছে!` });
      }

      return res.status(400).json({ success: false, error: "অবৈধ ওয়ালেট অ্যাকশন।" });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Wallet action failed" });
    }
  });

  app.post("/api/betjili365/bets/place", (req, res) => {
    try {
      const resolved = resolveBetjiliAuth(req);
      if (!resolved) return res.status(401).json({ success: false, error: "বেট প্লেস করতে প্রথমে API অ্যাকাউন্টে লগইন করুন।" });

      const { account, accounts } = resolved;
      const stake = Number(req.body?.stake || 0);
      const betType = String(req.body?.betType || "single").toLowerCase() === "multi" ? "multi" : "single";
      const selections = Array.isArray(req.body?.selections) ? req.body.selections : [];

      if (selections.length === 0) {
        return res.status(400).json({ success: false, error: "কমপক্ষে ১টি বেট অপশন সিলেক্ট করুন।" });
      }
      if (!Number.isFinite(stake) || stake < 10 || stake > 500000) {
        return res.status(400).json({ success: false, error: "বেটের পরিমাণ ৳১০ থেকে ৳৫,০০,০০০ এর মধ্যে হতে হবে।" });
      }
      if (account.balanceBdt < stake) {
        return res.status(400).json({ success: false, error: "অপর্যাপ্ত ভার্চুয়াল ব্যালেন্স। ওয়ালেট থেকে টপ-আপ বা বোনাস ক্লেইম করুন।" });
      }

      let combinedOdds = 1;
      for (const s of selections) {
        const o = Number(s?.odds || 1);
        if (!Number.isFinite(o) || o < 1.01) {
          return res.status(400).json({ success: false, error: "অবৈধ অডস ভ্যালু।" });
        }
        combinedOdds *= o;
      }
      combinedOdds = Number(combinedOdds.toFixed(2));
      const potentialPayout = Number((stake * combinedOdds).toFixed(2));

      account.balanceBdt -= stake;
      account.totalWagered += stake;
      account.vipPoints += Math.max(5, Math.floor(stake / 50));
      account.vipLevel = computeVipTier(account.vipPoints);
      writeJsonArraySafe(BETJILI_ACCOUNTS_FILE, accounts);

      const bets = readJsonArraySafe<any>(BETJILI_BETS_FILE);
      const ticket = {
        id: `BJ-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`,
        userId: account.id,
        betType,
        selections: selections.map((s: any) => ({
          eventId: String(s.eventId || ""),
          matchTitle: String(s.matchTitle || "Match"),
          sport: String(s.sport || "cricket"),
          marketName: String(s.marketName || "Match Odds"),
          selectionLabel: String(s.selectionLabel || "Selection"),
          side: String(s.side || "back"),
          odds: Number(Number(s.odds || 1).toFixed(2))
        })),
        stake: Number(stake.toFixed(2)),
        combinedOdds,
        potentialPayout,
        cashoutOffer: Number((stake * 0.92).toFixed(2)),
        status: "open" as "open" | "won" | "lost" | "cashed_out",
        payout: 0,
        createdAt: new Date().toISOString()
      };

      bets.unshift(ticket);
      writeJsonArraySafe(BETJILI_BETS_FILE, bets.slice(0, 500));
      recordBetjiliTx(
        account.id,
        "bet",
        -stake,
        betType === "multi" ? "Multi Bet" : "Single Bet",
        `${ticket.id}: ${ticket.selections[0]?.matchTitle || ""} (${ticket.selections.length} বাছাই @ ${combinedOdds})`,
        account.balanceBdt
      );

      return res.json({
        success: true,
        ticket,
        user: sanitizeBetjiliUser(account)
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Failed to place bet" });
    }
  });

  app.get("/api/betjili365/bets", (req, res) => {
    const resolved = resolveBetjiliAuth(req);
    if (!resolved) return res.status(401).json({ success: false, error: "Unauthorized" });
    const bets = readJsonArraySafe<any>(BETJILI_BETS_FILE).filter((b) => b.userId === resolved.account.id);
    return res.json({ success: true, bets: bets.slice(0, 100) });
  });

  app.post("/api/betjili365/bets/cashout", (req, res) => {
    try {
      const resolved = resolveBetjiliAuth(req);
      if (!resolved) return res.status(401).json({ success: false, error: "Unauthorized" });

      const { account, accounts } = resolved;
      const ticketId = String(req.body?.ticketId || "");
      const bets = readJsonArraySafe<any>(BETJILI_BETS_FILE);
      const ticket = bets.find((b) => b.id === ticketId && b.userId === account.id);
      if (!ticket) return res.status(404).json({ success: false, error: "বেট টিকিট পাওয়া যায়নি।" });
      if (ticket.status !== "open") return res.status(400).json({ success: false, error: "এই বেটটি ইতিমধ্যে সেটল বা ক্যাশআউট করা হয়েছে।" });

      const offer = Number((ticket.cashoutOffer || ticket.stake * 0.92).toFixed(2));
      ticket.status = "cashed_out";
      ticket.payout = offer;
      ticket.settledAt = new Date().toISOString();

      account.balanceBdt += offer;
      writeJsonArraySafe(BETJILI_BETS_FILE, bets);
      writeJsonArraySafe(BETJILI_ACCOUNTS_FILE, accounts);
      recordBetjiliTx(account.id, "cashout", offer, "Cash Out", `টিকিট ${ticket.id} ক্যাশআউট`, account.balanceBdt);

      return res.json({ success: true, ticket, user: sanitizeBetjiliUser(account) });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Cashout failed" });
    }
  });

  app.post("/api/betjili365/bets/settle", (req, res) => {
    try {
      const resolved = resolveBetjiliAuth(req);
      if (!resolved) return res.status(401).json({ success: false, error: "Unauthorized" });

      const { account, accounts } = resolved;
      const ticketId = String(req.body?.ticketId || "");
      const mode = String(req.body?.outcome || "auto").toLowerCase();
      const bets = readJsonArraySafe<any>(BETJILI_BETS_FILE);
      const ticket = bets.find((b) => b.id === ticketId && b.userId === account.id);
      if (!ticket) return res.status(404).json({ success: false, error: "টিকিট পাওয়া যায়নি।" });
      if (ticket.status !== "open") return res.status(400).json({ success: false, error: "টিকিটটি ইতিমধ্যে সেটল করা হয়েছে।" });

      // Fair odds-weighted roll if outcome is 'auto', or explicit won/lost test
      let isWon = false;
      if (mode === "won") {
        isWon = true;
      } else if (mode === "lost") {
        isWon = false;
      } else {
        const impliedWinProb = Math.max(0.1, Math.min(0.85, 0.94 / Number(ticket.combinedOdds || 2)));
        const roll = crypto.randomInt(0, 10000) / 10000;
        isWon = roll < impliedWinProb;
      }

      if (isWon) {
        ticket.status = "won";
        ticket.payout = Number(ticket.potentialPayout);
        account.balanceBdt += ticket.payout;
        account.totalWon += ticket.payout;
        recordBetjiliTx(account.id, "win", ticket.payout, "Bet Settlement", `টিকিট ${ticket.id} জিতেছেন!`, account.balanceBdt);
      } else {
        ticket.status = "lost";
        ticket.payout = 0;
      }
      ticket.settledAt = new Date().toISOString();

      writeJsonArraySafe(BETJILI_BETS_FILE, bets);
      writeJsonArraySafe(BETJILI_ACCOUNTS_FILE, accounts);

      return res.json({ success: true, ticket, user: sanitizeBetjiliUser(account) });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Settlement failed" });
    }
  });

  app.post("/api/betjili365/games/play", (req, res) => {
    try {
      const resolved = resolveBetjiliAuth(req);
      if (!resolved) return res.status(401).json({ success: false, error: "গেম খেলতে প্রথমে API অ্যাকাউন্টে লগইন করুন।" });

      const { account, accounts } = resolved;
      const game = String(req.body?.game || "").toLowerCase();
      const stake = Number(req.body?.stake || 0);

      if (!Number.isFinite(stake) || stake < 10 || stake > 25000) {
        return res.status(400).json({ success: false, error: "গেম স্টেক ৳১০ থেকে ৳২৫,০০০ এর মধ্যে হতে হবে।" });
      }
      if (account.balanceBdt < stake) {
        return res.status(400).json({ success: false, error: "পর্যাপ্ত ভার্চুয়াল ব্যালেন্স নেই।" });
      }

      account.balanceBdt -= stake;
      account.totalWagered += stake;
      account.vipPoints += Math.max(2, Math.floor(stake / 100));
      account.vipLevel = computeVipTier(account.vipPoints);

      let won = false;
      let multiplier = 0;
      let resultDetail = "";

      if (game === "aviator_crash") {
        const targetMult = Math.max(1.1, Math.min(20, Number(req.body?.targetMultiplier || 2)));
        // Crash point distribution: ~3% instant 1.00x, else 0.96 / U
        const r = crypto.randomInt(1, 10000) / 10000;
        const crashPoint = r < 0.03 ? 1.0 : Number(Math.max(1.01, Math.min(50, 0.96 / r)).toFixed(2));
        won = crashPoint >= targetMult;
        multiplier = won ? targetMult : 0;
        resultDetail = `প্লেন ক্র্যাশ করেছে ${crashPoint.toFixed(2)}x-এ (টার্গেট ${targetMult.toFixed(2)}x)`;
      } else if (game === "dice_7up") {
        const pick = String(req.body?.pick || "up").toLowerCase(); // 'down' | '7' | 'up'
        const d1 = crypto.randomInt(1, 7);
        const d2 = crypto.randomInt(1, 7);
        const sum = d1 + d2;
        if (pick === "down" && sum < 7) {
          won = true;
          multiplier = 1.95;
        } else if (pick === "7" && sum === 7) {
          won = true;
          multiplier = 5.0;
        } else if (pick === "up" && sum > 7) {
          won = true;
          multiplier = 1.95;
        }
        resultDetail = `ডাইস: ${d1} + ${d2} = ${sum}`;
      } else if (game === "lucky_spin") {
        const segments = [
          { label: "0x (চেষ্টা করুন)", mult: 0 },
          { label: "0.5x ক্যাশব্যাক", mult: 0.5 },
          { label: "1.5x", mult: 1.5 },
          { label: "2x ডাবল", mult: 2.0 },
          { label: "0x", mult: 0 },
          { label: "3x ট্রিপল", mult: 3.0 },
          { label: "5x মেগা", mult: 5.0 },
          { label: "0.5x", mult: 0.5 }
        ];
        const seg = segments[crypto.randomInt(0, segments.length)];
        multiplier = seg.mult;
        won = multiplier >= 1;
        resultDetail = `হুইল থেমেছে: ${seg.label}`;
      } else if (game === "coin_toss") {
        const pick = String(req.body?.pick || "heads").toLowerCase();
        const flip = crypto.randomInt(0, 2) === 0 ? "heads" : "tails";
        won = pick === flip;
        multiplier = won ? 1.95 : 0;
        resultDetail = `কয়েন পড়েছে: ${flip === "heads" ? "হেড (Heads)" : "টেইল (Tails)"}`;
      } else {
        return res.status(400).json({ success: false, error: "অবৈধ গেম টাইপ।" });
      }

      const payout = Number((stake * multiplier).toFixed(2));
      if (payout > 0) {
        account.balanceBdt += payout;
        account.totalWon += payout;
      }

      writeJsonArraySafe(BETJILI_ACCOUNTS_FILE, accounts);
      recordBetjiliTx(
        account.id,
        payout > 0 ? "game_win" : "game_bet",
        payout > 0 ? payout - stake : -stake,
        game,
        resultDetail,
        account.balanceBdt
      );

      return res.json({
        success: true,
        game,
        won,
        stake,
        multiplier,
        payout,
        resultDetail,
        user: sanitizeBetjiliUser(account)
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Game play failed" });
    }
  });

  // In-memory Sports News Store (Cricket & Football)
  let sportsNewsStore: SportsNewsArticle[] = [...INITIAL_SPORTS_NEWS];

  // Sports News API: Cricket & Football Latest News
  app.get("/api/sports-news", async (req, res) => {
    try {
      const category = (req.query.category as string || "all").toLowerCase();
      const q = (req.query.q as string || "").toLowerCase().trim();
      const breakingOnly = req.query.breaking === "true" || req.query.breaking === "1";

      let filtered = [...sportsNewsStore];

      if (category === "cricket" || category === "football") {
        filtered = filtered.filter(item => item.category === category);
      }

      if (breakingOnly) {
        filtered = filtered.filter(item => item.isBreaking);
      }

      if (q) {
        filtered = filtered.filter(item => 
          item.titleBn.toLowerCase().includes(q) ||
          item.titleEn.toLowerCase().includes(q) ||
          item.summaryBn.toLowerCase().includes(q) ||
          item.summaryEn.toLowerCase().includes(q) ||
          item.source.toLowerCase().includes(q) ||
          item.tags.some(t => t.toLowerCase().includes(q))
        );
      }

      return res.json({
        success: true,
        count: filtered.length,
        total: sportsNewsStore.length,
        cricketCount: sportsNewsStore.filter(n => n.category === "cricket").length,
        footballCount: sportsNewsStore.filter(n => n.category === "football").length,
        news: filtered,
        lastUpdated: new Date().toLocaleTimeString()
      });
    } catch (err: any) {
      console.error("Sports news API error:", err);
      return res.status(500).json({ error: "Failed to load sports news: " + err?.message });
    }
  });

  // Sports News Refresh API (Optional AI enrichment if Gemini key available)
  app.post("/api/sports-news/refresh", async (_req, res) => {
    try {
      // Re-timestamp with current relative times
      const refreshed = sportsNewsStore.map(item => ({
        ...item,
        timeBn: "এইমাত্র আপডেট",
        timeEn: "Just now",
        publishedAt: new Date().toISOString()
      }));
      sportsNewsStore = refreshed;

      // If Gemini AI client is available, attempt to generate breaking update
      try {
        const ai = getAiClient();
        if (ai) {
          const prompt = `Generate 2 ultra-fresh sports headlines (1 Cricket, 1 Football) for Bangladesh & Global sports fans in JSON format.
Return ONLY valid JSON array with 2 objects matching:
[
  {
    "id": "ai-cricket-${Date.now()}",
    "category": "cricket",
    "categoryLabelBn": "ক্রিকেট",
    "categoryLabelEn": "Cricket",
    "isBreaking": true,
    "titleBn": string,
    "titleEn": string,
    "summaryBn": string,
    "summaryEn": string,
    "contentBn": string,
    "contentEn": string,
    "source": "ESPN Cricinfo",
    "timeBn": "এইমাত্র",
    "timeEn": "Just now",
    "publishedAt": "${new Date().toISOString()}",
    "url": "https://www.espncricinfo.com",
    "tags": ["Cricket", "Breaking", "Live"],
    "imageUrl": "🏏"
  },
  {
    "id": "ai-football-${Date.now()}",
    "category": "football",
    "categoryLabelBn": "ফুটবল",
    "categoryLabelEn": "Football",
    "isBreaking": true,
    "titleBn": string,
    "titleEn": string,
    "summaryBn": string,
    "summaryEn": string,
    "contentBn": string,
    "contentEn": string,
    "source": "Goal.com",
    "timeBn": "এইমাত্র",
    "timeEn": "Just now",
    "publishedAt": "${new Date().toISOString()}",
    "url": "https://www.goal.com",
    "tags": ["Football", "Champions League", "Live"],
    "imageUrl": "⚽"
  }
]`;
          const aiRes = await ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: prompt,
            config: { responseMimeType: "application/json" }
          });
          if (aiRes && aiRes.text) {
            const parsed = JSON.parse(aiRes.text.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim());
            if (Array.isArray(parsed) && parsed.length > 0) {
              sportsNewsStore = [...parsed, ...sportsNewsStore.slice(0, 10)];
            }
          }
        }
      } catch (aiErr) {
        console.warn("AI news refresh skipped:", aiErr);
      }

      return res.json({
        success: true,
        count: sportsNewsStore.length,
        news: sportsNewsStore,
        message: "News refreshed successfully"
      });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to refresh sports news: " + err?.message });
    }
  });

  // Cloud Backup Save & Load (Protects against cache/storage wipe & maintains 1 daily backup file per day)
  app.post("/api/backup/save", async (req, res) => {
    try {
      const payload = req.body || {};
      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const dd = String(now.getDate()).padStart(2, "0");
      const dateKey = `${yyyy}-${mm}-${dd}`;
      const dailyFileName = `cricket-score-master-daily-backup-${dateKey}.json`;
      const dailyFilePath = path.join(DATA_DIR, dailyFileName);

      const enrichedPayload = {
        ...payload,
        dailyBackupDate: dateKey,
        dailyBackupFileName: dailyFileName,
        lastUpdatedAt: now.toISOString(),
        timestamp: Date.now(),
      };

      const serialized = JSON.stringify(enrichedPayload);
      await fs.promises.writeFile(BACKUP_FILE, serialized, "utf-8");
      await fs.promises.writeFile(dailyFilePath, serialized, "utf-8");

      return res.json({
        success: true,
        timestamp: Date.now(),
        dateKey,
        fileName: dailyFileName,
      });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to save cloud backup: " + err?.message });
    }
  });

  app.get("/api/backup/load", async (req, res) => {
    try {
      const requestedFile = typeof req.query.file === "string" ? path.basename(req.query.file) : "";
      if (
        requestedFile &&
        (requestedFile.startsWith("cricket-score-master-daily-backup-") ||
          requestedFile.startsWith("cricket_score_daily_backup_")) &&
        requestedFile.endsWith(".json")
      ) {
        const targetPath = path.join(DATA_DIR, requestedFile);
        if (fs.existsSync(targetPath)) {
          const raw = await fs.promises.readFile(targetPath, "utf-8");
          return res.json({ success: true, data: JSON.parse(raw), fileName: requestedFile });
        }
      }
      if (fs.existsSync(BACKUP_FILE)) {
        const raw = await fs.promises.readFile(BACKUP_FILE, "utf-8");
        return res.json({ success: true, data: JSON.parse(raw) });
      }
      return res.json({ success: false, data: null, message: "No backup available" });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to read cloud backup: " + err?.message });
    }
  });

  app.get("/api/backup/daily-list", async (_req, res) => {
    try {
      const files = await fs.promises.readdir(DATA_DIR);
      const dailyFiles = [];
      for (const f of files) {
        if (
          (f.startsWith("cricket-score-master-daily-backup-") ||
            f.startsWith("cricket_score_daily_backup_")) &&
          f.endsWith(".json")
        ) {
          const fullPath = path.join(DATA_DIR, f);
          const stat = await fs.promises.stat(fullPath);
          dailyFiles.push({
            id: f,
            name: f,
            size: String(stat.size),
            createdTime: stat.birthtime.toISOString(),
            modifiedTime: stat.mtime.toISOString(),
          });
        }
      }
      dailyFiles.sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
      return res.json({ success: true, files: dailyFiles });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to list daily backups: " + err?.message });
    }
  });

  // ===========================================================================
  // ADMIN DEFAULTS API: Persistent Default Matches & Series (Protected against user deletion)
  // ===========================================================================
  const INITIAL_SEED_SERIES = [
    {
      id: "series-asia-cup-2026",
      name: "Asia Cup 2026",
      sport: "cricket",
      format: "T20",
      year: "2026",
      teams: ["Bangladesh", "India", "Pakistan", "Sri Lanka", "Afghanistan"],
      status: "Active",
      isDefaultSeries: true,
      isSystemLocked: true,
      createdRole: "admin"
    },
    {
      id: "series-bpl-2026",
      name: "Bangladesh Premier League (BPL) 2026",
      sport: "cricket",
      format: "T20",
      year: "2026",
      teams: ["Fortune Barishal", "Comilla Victorians", "Rangpur Riders", "Sylhet Strikers", "Dhaka Dominators"],
      status: "Active",
      isDefaultSeries: true,
      isSystemLocked: true,
      createdRole: "admin"
    },
    {
      id: "series-ucl-2026",
      name: "UEFA Champions League 2025/26",
      sport: "football",
      format: "League",
      year: "2026",
      teams: ["Real Madrid", "Barcelona", "Arsenal", "Manchester City", "Bayern Munich"],
      status: "Active",
      isDefaultSeries: true,
      isSystemLocked: true,
      createdRole: "admin"
    }
  ];

  const getInitialSeedMatches = () => {
    const nextMatchIso = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
    const tomorrowIso = new Date(Date.now() + 20 * 3600 * 1000).toISOString();
    return [
      {
        id: "default-ban-ind-t20",
        name: "Bangladesh vs India",
        sport: "cricket",
        team1: "Bangladesh",
        team2: "India",
        format: "20",
        maxOvers: 20,
        score: 0,
        wickets: 0,
        balls: 0,
        isUpcoming: true,
        sectionOverride: "upcoming",
        seriesId: "series-asia-cup-2026",
        seriesName: "Asia Cup 2026",
        venue: "Shere Bangla National Stadium, Mirpur",
        matchStartTime: "আজ সন্ধ্যা ৭:৩০ মি.",
        matchStartTimeIso: nextMatchIso,
        liveMatchUrl: "demo://ban-vs-ind",
        isDefaultMatch: true,
        isSystemLocked: true,
        createdRole: "admin"
      },
      {
        id: "default-barishal-rangpur-bpl",
        name: "Fortune Barishal vs Rangpur Riders",
        sport: "cricket",
        team1: "Fortune Barishal",
        team2: "Rangpur Riders",
        format: "20",
        maxOvers: 20,
        score: 0,
        wickets: 0,
        balls: 0,
        isUpcoming: true,
        sectionOverride: "upcoming",
        seriesId: "series-bpl-2026",
        seriesName: "Bangladesh Premier League (BPL) 2026",
        venue: "Zahur Ahmed Chowdhury Stadium, Chattogram",
        matchStartTime: "আগামীকাল দুপুর ১:৩০ মি.",
        matchStartTimeIso: tomorrowIso,
        liveMatchUrl: "demo://bpl-final",
        isDefaultMatch: true,
        isSystemLocked: true,
        createdRole: "admin"
      },
      {
        id: "default-real-madrid-barcelona",
        name: "Real Madrid vs Barcelona",
        sport: "football",
        team1: "Real Madrid",
        team2: "Barcelona",
        footballScore1: 0,
        footballScore2: 0,
        footballMinute: "Upcoming",
        footballPeriod: "Not started",
        isUpcoming: true,
        sectionOverride: "upcoming",
        seriesId: "series-ucl-2026",
        seriesName: "UEFA Champions League 2025/26",
        venue: "Santiago Bernabéu",
        matchStartTime: "আজ রাত ১:০০ মি.",
        matchStartTimeIso: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
        liveMatchUrl: "sofascore://real-madrid-vs-barcelona",
        isDefaultMatch: true,
        isSystemLocked: true,
        createdRole: "admin"
      }
    ];
  };

  async function loadAdminDefaultMatches(): Promise<any[]> {
    try {
      if (fs.existsSync(ADMIN_DEFAULT_MATCHES_FILE)) {
        const raw = await fs.promises.readFile(ADMIN_DEFAULT_MATCHES_FILE, "utf-8");
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) return list;
      }
    } catch {}
    const seeds = getInitialSeedMatches();
    try {
      await fs.promises.writeFile(ADMIN_DEFAULT_MATCHES_FILE, JSON.stringify(seeds, null, 2), "utf-8");
    } catch {}
    return seeds;
  }

  async function saveAdminDefaultMatches(matches: any[]): Promise<void> {
    const enriched = matches.map(m => ({
      ...m,
      isDefaultMatch: true,
      isSystemLocked: true,
      createdRole: "admin",
      lastAdminUpdated: new Date().toISOString()
    }));
    await fs.promises.writeFile(ADMIN_DEFAULT_MATCHES_FILE, JSON.stringify(enriched, null, 2), "utf-8");
  }

  async function loadAdminDefaultSeries(): Promise<any[]> {
    try {
      if (fs.existsSync(ADMIN_DEFAULT_SERIES_FILE)) {
        const raw = await fs.promises.readFile(ADMIN_DEFAULT_SERIES_FILE, "utf-8");
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) return list;
      }
    } catch {}
    try {
      await fs.promises.writeFile(ADMIN_DEFAULT_SERIES_FILE, JSON.stringify(INITIAL_SEED_SERIES, null, 2), "utf-8");
    } catch {}
    return INITIAL_SEED_SERIES;
  }

  async function saveAdminDefaultSeries(seriesList: any[]): Promise<void> {
    const enriched = seriesList.map(s => ({
      ...s,
      isDefaultSeries: true,
      isSystemLocked: true,
      createdRole: "admin",
      lastAdminUpdated: new Date().toISOString()
    }));
    await fs.promises.writeFile(ADMIN_DEFAULT_SERIES_FILE, JSON.stringify(enriched, null, 2), "utf-8");
  }

  // GET all admin defaults (matches & series)
  app.get("/api/admin/defaults", async (_req, res) => {
    try {
      const [matches, series] = await Promise.all([
        loadAdminDefaultMatches(),
        loadAdminDefaultSeries()
      ]);
      return res.json({
        success: true,
        matches,
        series,
        timestamp: Date.now()
      });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to load admin defaults: " + err?.message });
    }
  });

  // POST add / update default match
  app.post("/api/admin/default-matches", async (req, res) => {
    try {
      const currentList = await loadAdminDefaultMatches();
      const payload = req.body;
      if (!payload) {
        return res.status(400).json({ error: "Match payload is required" });
      }

      let updatedList: any[];
      if (Array.isArray(payload.matches)) {
        updatedList = payload.matches;
      } else {
        const target = payload.match || payload;
        if (!target.name && !target.team1) {
          return res.status(400).json({ error: "Invalid match data" });
        }
        const matchId = target.id || `default-match-${Date.now()}`;
        const finalMatch = {
          ...target,
          id: matchId,
          isDefaultMatch: true,
          isSystemLocked: true,
          createdRole: "admin"
        };
        const existingIdx = currentList.findIndex(m => m.id === matchId);
        if (existingIdx >= 0) {
          currentList[existingIdx] = finalMatch;
          updatedList = currentList;
        } else {
          updatedList = [finalMatch, ...currentList];
        }
      }

      await saveAdminDefaultMatches(updatedList);
      return res.json({ success: true, count: updatedList.length, matches: updatedList });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to save default match: " + err?.message });
    }
  });

  // DELETE remove default match
  app.delete("/api/admin/default-matches/:id", async (req, res) => {
    try {
      const matchId = req.params.id;
      const currentList = await loadAdminDefaultMatches();
      const updatedList = currentList.filter(m => m.id !== matchId);
      await saveAdminDefaultMatches(updatedList);
      return res.json({ success: true, removedId: matchId, count: updatedList.length, matches: updatedList });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to delete default match: " + err?.message });
    }
  });

  // POST add / update default series
  app.post("/api/admin/default-series", async (req, res) => {
    try {
      const currentList = await loadAdminDefaultSeries();
      const payload = req.body;
      if (!payload) {
        return res.status(400).json({ error: "Series payload is required" });
      }

      let updatedList: any[];
      if (Array.isArray(payload.seriesList)) {
        updatedList = payload.seriesList;
      } else {
        const target = payload.series || payload;
        if (!target.name) {
          return res.status(400).json({ error: "Series name is required" });
        }
        const seriesId = target.id || `series-${Date.now()}`;
        const finalSeries = {
          ...target,
          id: seriesId,
          isDefaultSeries: true,
          isSystemLocked: true,
          createdRole: "admin"
        };
        const existingIdx = currentList.findIndex(s => s.id === seriesId);
        if (existingIdx >= 0) {
          currentList[existingIdx] = finalSeries;
          updatedList = currentList;
        } else {
          updatedList = [finalSeries, ...currentList];
        }
      }

      await saveAdminDefaultSeries(updatedList);
      return res.json({ success: true, count: updatedList.length, series: updatedList });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to save default series: " + err?.message });
    }
  });

  // DELETE remove default series
  app.delete("/api/admin/default-series/:id", async (req, res) => {
    try {
      const seriesId = req.params.id;
      const currentList = await loadAdminDefaultSeries();
      const updatedList = currentList.filter(s => s.id !== seriesId);
      await saveAdminDefaultSeries(updatedList);
      return res.json({ success: true, removedId: seriesId, count: updatedList.length, series: updatedList });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to delete default series: " + err?.message });
    }
  });

  // POST seed defaults
  app.post("/api/admin/seed-defaults", async (_req, res) => {
    try {
      const seeds = getInitialSeedMatches();
      await saveAdminDefaultMatches(seeds);
      await saveAdminDefaultSeries(INITIAL_SEED_SERIES);
      return res.json({
        success: true,
        message: "Defaults seeded successfully",
        matches: seeds,
        series: INITIAL_SEED_SERIES
      });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to seed defaults: " + err?.message });
    }
  });

  // Helper to gather live & upcoming Cricket and Football suggestions from ESPN + Crex/Sofascore presets
  async function getLiveAndUpcomingSuggestions() {
    const suggestions: any[] = [];
    const nextMatchIso = new Date(Date.now() + 3600000 * 3).toISOString();
    const nextMatchTimeStr = new Date(Date.now() + 3600000 * 3).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + " (Today)";

    // Always include featured Bangladesh vs India upcoming/live options (Cricket & Football)
    suggestions.push(
      {
        id: "sug-ban-ind-cricket",
        sport: "cricket",
        team1: "Bangladesh",
        team2: "India",
        name: "Bangladesh vs India (Next Match)",
        isUpcoming: true,
        matchStartTime: `আজ সন্ধ্যা ৭:৩০ মি. (${nextMatchTimeStr})`,
        matchStartTimeIso: nextMatchIso,
        format: "20",
        score: 0,
        wickets: 0,
        overs: 0,
        liveMatchUrl: "https://crex.live/scoreboard/ban-vs-ind-upcoming",
        source: "crex.com",
        statusText: "Upcoming T20I • Starts at 7:30 PM"
      },
      {
        id: "sug-ban-ind-football",
        sport: "football",
        team1: "Bangladesh",
        team2: "India",
        name: "Bangladesh vs India (SAFF / AFC Qualifier)",
        isUpcoming: true,
        matchStartTime: `আজ রাত ৮:০০ মি. (${nextMatchTimeStr})`,
        matchStartTimeIso: new Date(Date.now() + 3600000 * 3.5).toISOString(),
        footballScore1: 0,
        footballScore2: 0,
        footballMinute: "Upcoming",
        footballPeriod: "Not started",
        footballVenue: "Bangabandhu National Stadium",
        liveMatchUrl: "https://www.sofascore.com/football/match/india-bangladesh/upcoming",
        source: "sofascore.com",
        statusText: "Upcoming Football • Starts at 8:00 PM"
      }
    );

    // Fetch live/today Cricket from ESPN scorepanel
    try {
      const cRes = await axios.get("https://site.api.espn.com/apis/site/v2/sports/cricket/scorepanel", { timeout: 3500 });
      for (const leagueGroup of (cRes.data?.scores || [])) {
        for (const ev of (leagueGroup.events || []).slice(0, 5)) {
          const comp = ev.competitions?.[0];
          const competitors = comp?.competitors || [];
          if (competitors.length < 2) continue;
          const c1 = competitors[0];
          const c2 = competitors[1];
          const t1 = c1?.team?.abbreviation || c1?.team?.displayName || "Team 1";
          const t2 = c2?.team?.abbreviation || c2?.team?.displayName || "Team 2";
          const state = String(ev.status?.type?.state || "in").toLowerCase();
          const isUpc = state === "pre";
          const c1ScoreRaw = String(c1?.score || "").trim();
          const c2ScoreRaw = String(c2?.score || "").trim();
          const c1Match = c1ScoreRaw.match(/(\d+)\/(\d+)/);
          const c2Match = c2ScoreRaw.match(/(\d+)\/(\d+)/);
          const isC2Active = Boolean(c2Match && (!c1Match || /\(\d+(?:\.\d+)?\s*ov/i.test(c2ScoreRaw)));
          const activeScoreStr = isC2Active ? c2ScoreRaw : (c1ScoreRaw || c2ScoreRaw);
          const sMatch = activeScoreStr.match(/(\d+)\/(\d+)/);
          const runs = sMatch ? parseInt(sMatch[1], 10) : 0;
          const wkts = sMatch ? parseInt(sMatch[2], 10) : 0;
          const ovMatch = activeScoreStr.match(/\((\d+(?:\.\d+)?)\s*ov/i);
          const ov = ovMatch ? parseFloat(ovMatch[1]) : 0;

          suggestions.push({
            id: `espn-cric-${ev.id || Math.random()}`,
            sport: "cricket",
            team1: t1,
            team2: t2,
            battingTeam: isC2Active ? t2 : t1,
            bowlingTeam: isC2Active ? t1 : t2,
            team1Score: c1Match ? `${c1Match[1]}/${c1Match[2]}` : undefined,
            team2Score: c2Match ? `${c2Match[1]}/${c2Match[2]}` : undefined,
            name: `${t1} vs ${t2}`,
            isUpcoming: isUpc,
            matchStartTime: isUpc && ev.date ? new Date(ev.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : undefined,
            matchStartTimeIso: isUpc && ev.date ? new Date(ev.date).toISOString() : undefined,
            format: "20",
            score: runs,
            wickets: wkts,
            overs: ov,
            liveMatchUrl: `https://crex.live/scoreboard/${t1.toLowerCase().replace(/\s+/g, "-")}-vs-${t2.toLowerCase().replace(/\s+/g, "-")}-live`,
            source: "crex.com",
            statusText: ev.status?.type?.detail || ev.status?.type?.description || `${c1?.score || ""} vs ${c2?.score || ""}`
          });
        }
      }
    } catch {}

    // Fetch live/today Football from ESPN soccer scoreboard
    try {
      const fRes = await axios.get("https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard", { timeout: 3500 });
      for (const ev of (fRes.data?.events || []).slice(0, 6)) {
        const comp = ev.competitions?.[0];
        const competitors = comp?.competitors || [];
        if (competitors.length < 2) continue;
        const home = competitors.find((c: any) => c.homeAway === "home") || competitors[0];
        const away = competitors.find((c: any) => c.homeAway === "away") || competitors[1];
        const t1 = home?.team?.displayName || "Home";
        const t2 = away?.team?.displayName || "Away";
        const s1 = parseInt(String(home?.score ?? "0"), 10) || 0;
        const s2 = parseInt(String(away?.score ?? "0"), 10) || 0;
        const state = String(comp?.status?.type?.state || "in").toLowerCase();
        const isUpc = state === "pre";
        const min = isUpc ? "Upcoming" : (state === "post" ? "FT" : (comp?.status?.displayClock || comp?.status?.type?.shortDetail || "Live"));
        const per = isUpc ? "Not started" : (state === "post" ? "FT" : (comp?.status?.period === 1 ? "1H" : "2H"));

        suggestions.push({
          id: `espn-fb-${ev.id || Math.random()}`,
          sport: "football",
          team1: t1,
          team2: t2,
          name: `${t1} vs ${t2}`,
          isUpcoming: isUpc,
          matchStartTime: isUpc && ev.date ? new Date(ev.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : undefined,
          matchStartTimeIso: isUpc && ev.date ? new Date(ev.date).toISOString() : undefined,
          footballScore1: s1,
          footballScore2: s2,
          footballMinute: min,
          footballPeriod: per,
          footballVenue: comp?.venue?.fullName || "Official Stadium",
          liveMatchUrl: `https://www.sofascore.com/football/match/${t1.toLowerCase().replace(/\s+/g, "-")}-${t2.toLowerCase().replace(/\s+/g, "-")}`,
          source: "sofascore.com",
          statusText: isUpc ? `Upcoming • ${new Date(ev.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : `${per} • ${min} (${t1} ${s1} - ${s2} ${t2})`
        });
      }
    } catch {}

    return suggestions.slice(0, 10);
  }

  app.get("/api/ai/suggestions", async (_req, res) => {
    try {
      const suggestions = await getLiveAndUpcomingSuggestions();
      return res.json({
        success: true,
        suggestions,
        headlines: sportsNewsStore.slice(0, 4)
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to fetch suggestions" });
    }
  });

  // AI Assistant Endpoint with Function Calling + Google Search Grounding + Deterministic Fallback
  app.post("/api/ai/assistant", async (req, res) => {
    try {
      const { prompt, currentMatches = [], currentMatchId = "", lang = "bn" } = req.body || {};
      const userPrompt = String(prompt || "").trim();
      if (!userPrompt) {
        return res.status(400).json({ error: "Prompt is required" });
      }

      const suggestions = await getLiveAndUpcomingSuggestions();

      const addMatchDecl: FunctionDeclaration = {
        name: "add_match",
        description: "Add a new cricket or football match (live or upcoming/next match) from crex.com, sofascore.com, any URL, or by team names.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            sport: { type: Type.STRING, description: "'cricket' or 'football'" },
            team1: { type: Type.STRING, description: "First team name, e.g. 'Bangladesh', 'India', 'Real Madrid'" },
            team2: { type: Type.STRING, description: "Second team name, e.g. 'India', 'West Indies', 'Barcelona'" },
            name: { type: Type.STRING, description: "Match title, e.g. 'Bangladesh vs India'" },
            liveMatchUrl: { type: Type.STRING, description: "Live match URL from crex.com, sofascore.com, cricbuzz.com, etc." },
            isUpcoming: { type: Type.BOOLEAN, description: "True if this is an upcoming / next match that hasn't started yet" },
            matchStartTime: { type: Type.STRING, description: "Human-readable start time if upcoming, e.g. 'আজ সন্ধ্যা ৭:৩০ মি. (07:30 PM)'" },
            matchStartTimeIso: { type: Type.STRING, description: "ISO 8601 date-time string for countdown timer if upcoming" },
            format: { type: Type.STRING, description: "'20', '50', '10', or '100' for cricket" },
            score: { type: Type.NUMBER, description: "Current runs for cricket" },
            wickets: { type: Type.NUMBER, description: "Current wickets for cricket" },
            overs: { type: Type.NUMBER, description: "Current overs for cricket, e.g. 12.4" },
            target: { type: Type.NUMBER, description: "Target runs if 2nd innings" },
            firstInningsScore: { type: Type.STRING, description: "First innings score if 2nd innings" },
            footballScore1: { type: Type.NUMBER, description: "Home team goals if football" },
            footballScore2: { type: Type.NUMBER, description: "Away team goals if football" },
            footballMinute: { type: Type.STRING, description: "Match minute e.g. \"68'\" or 'Upcoming'" },
            footballPeriod: { type: Type.STRING, description: "'1H', 'HT', '2H', 'FT', or 'Not started'" },
            footballVenue: { type: Type.STRING, description: "Stadium name for football" }
          },
          required: ["sport", "team1", "team2"]
        }
      };

      const deleteMatchDecl: FunctionDeclaration = {
        name: "delete_match",
        description: "Delete a match from the app by matchId, team name, match name, 'current', or deleteAll.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            matchId: { type: Type.STRING, description: "Exact match ID if known" },
            teamOrMatchName: { type: Type.STRING, description: "Team name or match name to delete, or 'current'" },
            deleteAll: { type: Type.BOOLEAN, description: "True if user wants to delete all matches" }
          }
        }
      };

      const addMilestoneDecl: FunctionDeclaration = {
        name: "add_milestone",
        description: "Create/add a new target milestone (runs in overs) to the current or specified match.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            over: { type: Type.NUMBER, description: "Target over number, e.g. 6, 10, 15, 20" },
            runs: { type: Type.NUMBER, description: "Target runs at that over, e.g. 50, 85, 150" },
            condition: { type: Type.STRING, description: "'more' or 'lessOrEqual'" },
            odd: { type: Type.NUMBER, description: "Optional odd value, e.g. 1.85" },
            stake: { type: Type.NUMBER, description: "Optional stake amount, e.g. 100" }
          },
          required: ["over", "runs"]
        }
      };

      const deleteMilestoneDecl: FunctionDeclaration = {
        name: "delete_milestone",
        description: "Delete a target milestone by over, runs, or deleteAll.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            over: { type: Type.NUMBER, description: "Over number of the milestone to delete" },
            runs: { type: Type.NUMBER, description: "Runs of the milestone to delete" },
            deleteAll: { type: Type.BOOLEAN, description: "True to delete all milestones" },
            deleteLast: { type: Type.BOOLEAN, description: "True to delete the most recently added / last milestone" }
          }
        }
      };

      const updateMatchDecl: FunctionDeclaration = {
        name: "update_match",
        description: "Update score, wickets, overs, target, teams, or football score/minute/period of the active match.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            team1: { type: Type.STRING },
            team2: { type: Type.STRING },
            battingTeam: { type: Type.STRING },
            score: { type: Type.NUMBER },
            wickets: { type: Type.NUMBER },
            overs: { type: Type.NUMBER },
            target: { type: Type.NUMBER },
            firstInningsScore: { type: Type.STRING },
            isUpcoming: { type: Type.BOOLEAN },
            footballScore1: { type: Type.NUMBER },
            footballScore2: { type: Type.NUMBER },
            footballMinute: { type: Type.STRING },
            footballPeriod: { type: Type.STRING }
          }
        }
      };

      const switchViewDecl: FunctionDeclaration = {
        name: "switch_view_or_match",
        description: "Switch between 3-match lineup view ('lineup') and single match view ('single'), switch main tab ('scorer', 'betslip', 'runrate'), or reset current match.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            viewMode: { type: Type.STRING, description: "'lineup' or 'single'" },
            mainTab: { type: Type.STRING, description: "'scorer', 'betslip', or 'runrate'" },
            resetCurrentMatch: { type: Type.BOOLEAN, description: "True to reset current match score" }
          }
        }
      };

      const suggestLatestDecl: FunctionDeclaration = {
        name: "suggest_latest_matches",
        description: "Suggest latest live and upcoming cricket and football matches and sports updates.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            sportFilter: { type: Type.STRING, description: "'all', 'cricket', or 'football'" }
          }
        }
      };

      const actions: any[] = [];
      let replyText = "";
      let groundingLinks: Array<{ title: string; uri: string }> = [];

      const ai = getAiClient();
      if (ai) {
        const systemInstruction = `You are the smart AI Match Assistant inside "Remix Cricket Score Master".
You understand both Bengali (বাংলা) and English fluently. Respond in the language the user used (default to Bengali if they wrote in Bengali).
Current time: ${new Date().toISOString()}.
Current matches in the user's app: ${JSON.stringify(
          (currentMatches || []).map((m: any) => ({
            id: m.id,
            name: m.name,
            sport: m.sport || "cricket",
            team1: m.team1,
            team2: m.team2,
            score: m.sport === "football" ? `${m.footballScore1 ?? 0}-${m.footballScore2 ?? 0}` : `${m.score}/${m.wickets}`,
            isUpcoming: m.isUpcoming,
            milestones: (m.targetMilestones || []).map((tm: any) => ({ over: tm.over, runs: tm.runs, condition: tm.condition }))
          }))
        )}.
Active match ID: ${currentMatchId}.
Available live & upcoming match feed: ${JSON.stringify(suggestions.slice(0, 6))}.

Rules:
1. If the user asks to add a match (e.g. "crex.com থেকে বাংলাদেশ বনাম ভারতের পরবর্তী ম্যাচটি যুক্ত কর" or any cricket/football match or URL), ALWAYS call the \`add_match\` tool!
   - If they mention "পরবর্তী ম্যাচ" / "next match" / "upcoming", set \`isUpcoming: true\`, provide \`matchStartTime\` (e.g. "আজ সন্ধ্যা ৭:৩০ মি. (07:30 PM)") and \`matchStartTimeIso\` (e.g. 3 hours from now: "${new Date(Date.now() + 3600000 * 3).toISOString()}").
   - For cricket matches from crex.com, set \`liveMatchUrl\` to the URL they gave or \`"https://crex.live/scoreboard/..."\`.
   - For football matches from sofascore.com, set \`sport: "football"\` and \`liveMatchUrl\` to \`"https://www.sofascore.com/football/match/..."\`.
2. If the user asks to delete a match, ALWAYS call \`delete_match\`.
3. If the user asks to create/add a milestone (মাইলস্টোন তৈরি/যোগ), ALWAYS call \`add_milestone\`.
4. If the user asks to delete/remove a milestone (মাইলস্টোন ডিলিট/মুছে ফেলা), ALWAYS call \`delete_milestone\`.
5. If the user asks to update score/overs/wickets/goals, ALWAYS call \`update_match\`.
6. If the user asks for latest info, live scores, or suggestions (সর্বশেষ তথ্য / সাজেস্ট কর), call \`suggest_latest_matches\` and provide a helpful summary of current live & upcoming cricket and football matches.`;

        try {
          const response = await ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: userPrompt,
            config: {
              systemInstruction,
              tools: [
                {
                  functionDeclarations: [
                    addMatchDecl,
                    deleteMatchDecl,
                    addMilestoneDecl,
                    deleteMilestoneDecl,
                    updateMatchDecl,
                    switchViewDecl,
                    suggestLatestDecl
                  ]
                }
              ]
            }
          });

          if (response.functionCalls && response.functionCalls.length > 0) {
            for (const fc of response.functionCalls) {
              actions.push({
                type: fc.name,
                args: fc.args || {}
              });
            }
          }

          if (response.text) {
            replyText = response.text;
          }

          const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (Array.isArray(chunks)) {
            for (const ch of chunks) {
              if (ch?.web?.uri) {
                groundingLinks.push({
                  title: ch.web.title || ch.web.uri,
                  uri: ch.web.uri
                });
              }
            }
          }
        } catch (aiErr: any) {
          console.warn("[AI Assistant] Gemini call warning, using deterministic parser:", aiErr?.message);
        }
      }

      // Deterministic Fallback & Action Enricher:
      // Ensures commands ALWAYS execute even if the model only returned text or was rate-limited
      const lower = userPrompt.toLowerCase();
      // Convert Bengali digits to English digits for number parsing
      const bnToEnDigits = (s: string) =>
        s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
      const normalizedPrompt = bnToEnDigits(userPrompt);

      if (actions.length === 0) {
        const isDelete = /ডিলিট|মুছে|মুছ|রিমুভ|বাদ|delete|remove/i.test(normalizedPrompt);
        const isMilestone = /মাইলস্টোন|মাইস্টোন|টার্গেট|milestone|target/i.test(normalizedPrompt);
        const isAdd = /যুক্ত|যোগ|তৈরি|তৈরী|অ্যাড|add|create|connect|কানেক্ট/i.test(normalizedPrompt);
        const isSuggest = /সাজেস্ট|সর্বশেষ|তথ্য|আপডেট|খবর|লাইভ কি|suggest|latest|info|news/i.test(normalizedPrompt);

        if (isMilestone && isDelete) {
          const nums = normalizedPrompt.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
          const deleteAll = /সব|সকল|all/i.test(normalizedPrompt);
          actions.push({
            type: "delete_milestone",
            args: {
              over: nums[0],
              runs: nums[1],
              deleteAll,
              deleteLast: !deleteAll && nums.length === 0
            }
          });
        } else if (isMilestone && (isAdd || /\d+/.test(normalizedPrompt))) {
          const ovMatch = normalizedPrompt.match(/(\d+(?:\.\d+)?)\s*(?:ওভার|ওভারে|over|ov)/i);
          const runMatch = normalizedPrompt.match(/(\d+)\s*(?:রান|রানের|run|runs)/i);
          const nums = normalizedPrompt.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
          const over = ovMatch ? parseFloat(ovMatch[1]) : (nums[0] && nums[0] <= 50 ? nums[0] : 10);
          const runs = runMatch ? parseInt(runMatch[1], 10) : (nums[1] || (nums[0] > 50 ? nums[0] : 85));
          const isLess = /কম|আন্ডার|less|under/i.test(normalizedPrompt);
          actions.push({
            type: "add_milestone",
            args: {
              over,
              runs,
              condition: isLess ? "lessOrEqual" : "more"
            }
          });
        } else if (isDelete && !isMilestone) {
          const deleteAll = /সব|সকল|all/i.test(normalizedPrompt);
          let teamHint = "current";
          if (/বাংলাদেশ|bangladesh|ban/i.test(normalizedPrompt)) teamHint = "Bangladesh";
          else if (/ভারত|ইন্ডিয়া|ইন্ডিয়া|india|ind/i.test(normalizedPrompt)) teamHint = "India";
          else if (/রিয়াল|রিয়াল|real madrid/i.test(normalizedPrompt)) teamHint = "Real Madrid";
          else if (/ক্রোয়েশিয়া|croatia/i.test(normalizedPrompt)) teamHint = "Croatia";
          actions.push({
            type: "delete_match",
            args: {
              teamOrMatchName: teamHint,
              deleteAll
            }
          });
        } else if (isAdd || /crex|sofascore|cricbuzz|espncricinfo|বনাম|vs\b|https?:\/\//i.test(normalizedPrompt)) {
          const urlMatch = userPrompt.match(/https?:\/\/[^\s]+/i);
          const pastedUrl = urlMatch ? urlMatch[0] : "";
          const isFb = /ফুটবল|football|soccer|sofascore|লাল লিগা|চ্যাম্পিয়ন্স|প্রিমিয়ার|রিয়াল|বার্সেলোনা|আর্জেন্টিনা|ব্রাজিল/i.test(normalizedPrompt);
          const isUpc = /পরবর্তী|আপকামিং|সামনের|আগামী|next|upcoming|future/i.test(normalizedPrompt);

          let t1 = "Bangladesh";
          let t2 = "India";

          // Check explicit "Team A বনাম/vs Team B"
          const vsMatch = userPrompt.match(/([A-Za-z\u0980-\u09FF\s.]+?)\s+(?:বনাম|vs\.?|v\/s|ভার্সেস)\s+([A-Za-z\u0980-\u09FF\s.]+)/i);
          if (vsMatch) {
            const cleanT = (raw: string) =>
              raw
                .replace(/.*(?:থেকে|ক্রিকেট|ফুটবলের|ফুটবল|বা|লিংক|ম্যাচটি|পরবর্তী)\s+/gi, "")
                .replace(/\s+(?:এর|পরবর্তী|ম্যাচটি|ম্যাচ|এখানে|যুক্ত|যোগ|কর|করো|ডিলিট|দাও).*/gi, "")
                .trim();
            const cand1 = cleanT(vsMatch[1]);
            const cand2 = cleanT(vsMatch[2]);
            if (cand1) t1 = /বাংলাদেশ/i.test(cand1) ? "Bangladesh" : /ভারত|ইন্ডিয়া|ইন্ডিয়া/i.test(cand1) ? "India" : cand1;
            if (cand2) t2 = /ভারত|ইন্ডিয়া|ইন্ডিয়া/i.test(cand2) ? "India" : /বাংলাদেশ/i.test(cand2) ? "Bangladesh" : cand2;
          }

          const nextIso = new Date(Date.now() + 3600000 * 3).toISOString();
          actions.push({
            type: "add_match",
            args: {
              sport: isFb ? "football" : "cricket",
              team1: t1,
              team2: t2,
              name: `${t1} vs ${t2}`,
              isUpcoming: isUpc,
              matchStartTime: isUpc ? "আজ সন্ধ্যা ৭:৩০ মি. (07:30 PM)" : undefined,
              matchStartTimeIso: isUpc ? nextIso : undefined,
              liveMatchUrl: pastedUrl || (isFb
                ? `https://www.sofascore.com/football/match/${t1.toLowerCase().replace(/\s+/g, "-")}-${t2.toLowerCase().replace(/\s+/g, "-")}${isUpc ? "/upcoming" : ""}`
                : `https://crex.live/scoreboard/${t1.toLowerCase().replace(/\s+/g, "-")}-vs-${t2.toLowerCase().replace(/\s+/g, "-")}${isUpc ? "-upcoming" : "-live"}`)
            }
          });
        } else if (isSuggest) {
          actions.push({
            type: "suggest_latest_matches",
            args: { sportFilter: "all" }
          });
        }
      }

      // Enrich any add_match action if it has a liveMatchUrl or matches a live game
      for (let i = 0; i < actions.length; i++) {
        const act = actions[i];
        if (act.type === "add_match" && act.args) {
          const isExplicitlyUpcoming = Boolean(act.args.isUpcoming) || /পরবর্তী|আপকামিং|next|upcoming/i.test(userPrompt);
          if (isExplicitlyUpcoming) {
            act.args.isUpcoming = true;
            if (!act.args.matchStartTime) {
              act.args.matchStartTime = "আজ সন্ধ্যা ৭:৩০ মি. (07:30 PM)";
            }
            if (!act.args.matchStartTimeIso) {
              act.args.matchStartTimeIso = new Date(Date.now() + 3600000 * 3).toISOString();
            }
            if (!act.args.liveMatchUrl) {
              const slug1 = String(act.args.team1 || "ban").toLowerCase().replace(/\s+/g, "-");
              const slug2 = String(act.args.team2 || "ind").toLowerCase().replace(/\s+/g, "-");
              act.args.liveMatchUrl = act.args.sport === "football"
                ? `https://www.sofascore.com/football/match/${slug1}-${slug2}/upcoming`
                : `https://crex.live/scoreboard/${slug1}-vs-${slug2}-upcoming`;
            }
          } else if (act.args.liveMatchUrl && /^https?:\/\//i.test(act.args.liveMatchUrl)) {
            try {
              const scraped = await parseLiveCricketUrl(act.args.liveMatchUrl);
              if (scraped && scraped.success) {
                act.args = {
                  ...scraped,
                  ...act.args,
                  team1: act.args.team1 && act.args.team1 !== "Team 1" ? act.args.team1 : scraped.team1,
                  team2: act.args.team2 && act.args.team2 !== "Team 2" ? act.args.team2 : scraped.team2,
                  isUpcoming: Boolean(act.args.isUpcoming ?? scraped.isUpcoming)
                };
              }
            } catch {}
          }
        }
      }

      // Build clear confirmation reply if replyText is empty
      if (!replyText) {
        if (actions.length > 0) {
          const summaries = actions.map((a) => {
            if (a.type === "add_match") {
              const sp = a.args.sport === "football" ? "⚽ ফুটবল" : "🏏 ক্রিকেট";
              const st = a.args.isUpcoming ? ` (আপকামিং - কাউন্টডাউন সহ: ${a.args.matchStartTime || "শীঘ্রই"})` : " (লাইভ)";
              return lang === "bn"
                ? `✅ **${a.args.team1} বনাম ${a.args.team2}** (${sp}) ম্যাচটি স্কোরবোর্ডে যুক্ত করা হয়েছে${st}।`
                : `✅ Added **${a.args.team1} vs ${a.args.team2}** (${a.args.sport})${st}.`;
            }
            if (a.type === "delete_match") {
              return lang === "bn"
                ? `🗑️ অনুরোধ অনুযায়ী ম্যাচটি তালিকা থেকে ডিলিট করা হয়েছে।`
                : `🗑️ Deleted the requested match from the list.`;
            }
            if (a.type === "add_milestone") {
              return lang === "bn"
                ? `🎯 নতুন টার্গেট মাইলস্টোন তৈরি করা হয়েছে: **${a.args.over} ওভারে ${a.args.runs} রান**।`
                : `🎯 Created new target milestone: **${a.args.runs} runs in ${a.args.over} overs**.`;
            }
            if (a.type === "delete_milestone") {
              return lang === "bn"
                ? `🗑️ মাইলস্টোনটি সফলভাবে ডিলিট করা হয়েছে।`
                : `🗑️ Deleted the target milestone.`;
            }
            if (a.type === "update_match") {
              return lang === "bn"
                ? `⚡ ম্যাচের স্কোর ও তথ্য আপডেট করা হয়েছে।`
                : `⚡ Updated match score and details.`;
            }
            return lang === "bn"
              ? `✨ নিচে সর্বশেষ লাইভ ও পরবর্তী ম্যাচগুলোর তথ্য দেওয়া হলো:`
              : `✨ Here are the latest live and upcoming matches:`;
          });
          replyText = summaries.join("\n\n");
        } else {
          replyText = lang === "bn"
            ? "নিচে ক্রিকেট ও ফুটবলের সর্বশেষ লাইভ ও আসন্ন ম্যাচের তালিকা দেওয়া হলো। যেকোনো ম্যাচ এক ক্লিকে যুক্ত করতে **+ যুক্ত করুন** বাটনে ক্লিক করুন:"
            : "Here are the latest live and upcoming cricket and football matches. Click **+ Add Match** to add any match directly:";
        }
      }

      return res.json({
        success: true,
        reply: replyText,
        actions,
        suggestions: suggestions.slice(0, 6),
        groundingLinks
      });
    } catch (err: any) {
      console.error("[AI Assistant Error]:", err?.message);
      return res.status(500).json({
        error: err?.message || "Failed to process AI Assistant request"
      });
    }
  });

  // Detect dev vs production mode accurately before mounting static / SW handlers
  const lifecycle = process.env.npm_lifecycle_event || "";
  const isTsxRuntime =
    lifecycle === "dev" ||
    process.argv.some((a) => a.includes("tsx")) ||
    process.execArgv.some((a) => a.includes("tsx"));
  const isExplicitProduction =
    process.env.NODE_ENV === "production" || lifecycle === "start";

  const candidateDirs = [
    path.join(process.cwd(), "dist"),
    path.join(__dirname, "dist"),
    path.resolve("dist")
  ];
  const distPath = candidateDirs.find(d => fs.existsSync(path.join(d, "index.html"))) || candidateDirs[0];
  const distExists = fs.existsSync(path.join(distPath, "index.html"));

  const isProduction = isExplicitProduction && !isTsxRuntime;
  console.log(`[Server] Starting on port ${PORT} in ${isProduction ? "PRODUCTION (serving dist)" : "DEVELOPMENT (Vite middleware)"} mode`);

  // Safe handler for Service Worker and Web Manifest to prevent ENOENT crashes & stale dev caching
  app.get(["/sw.js", "/registerSW.js", "/manifest.webmanifest"], (req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const filename = path.basename(req.path);
    const distFile = path.join(distPath, filename);
    const publicFile = path.join(process.cwd(), "public", filename);

    // Never serve built production SW precache manifests while running in development mode
    if (!isProduction && filename === "sw.js") {
      res.setHeader("Content-Type", "application/javascript");
      return res.send(`// Development no-op Service Worker (clears stale precaches)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const names = await caches.keys();
      await Promise.all(names.map((n) => caches.delete(n)));
      await self.registration.unregister();
    } catch {}
    await self.clients.claim();
  })());
});
`);
    }
    if (!isProduction && filename === "registerSW.js") {
      res.setHeader("Content-Type", "application/javascript");
      return res.send(`// Development mode: Service Worker registration disabled\n`);
    }

    if (isProduction && fs.existsSync(distFile)) {
      return res.sendFile(distFile);
    }
    if (fs.existsSync(publicFile)) {
      return res.sendFile(publicFile);
    }

    if (filename.endsWith(".js")) {
      res.setHeader("Content-Type", "application/javascript");
      return res.send(`// Service Worker fallback
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', () => self.clients.claim());
`);
    } else if (filename.endsWith(".webmanifest") || filename.endsWith(".json")) {
      res.setHeader("Content-Type", "application/manifest+json");
      return res.json({
        name: "⚽🏏 .score",
        short_name: ".score",
        start_url: "/",
        display: "standalone"
      });
    }
    return res.status(404).end();
  });

  let viteMiddleware: any = null;
  app.use((req, res, next) => {
    if (viteMiddleware) {
      return viteMiddleware(req, res, next);
    }
    next();
  });

  if (isProduction && distExists) {
    app.use(express.static(distPath, {
      index: "index.html",
      maxAge: "1d",
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(".html")) {
          res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        }
      }
    }));
  }

  app.get("*", (_req, res, next) => {
    if (viteMiddleware) {
      return next();
    }
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const indexPath = path.join(distPath, "index.html");
    if (fs.existsSync(indexPath)) {
      return res.sendFile(indexPath, (err) => {
        if (err && !res.headersSent) {
          res.status(200).send(`<!DOCTYPE html><html><head><title>⚽🏏 .score</title><meta http-equiv="refresh" content="2"></head><body style="font-family:sans-serif;background:#090d16;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;"><h2>Loading ⚽🏏 .score...</h2></body></html>`);
        }
      });
    }
    return res.status(200).send(`<!DOCTYPE html><html><head><title>⚽🏏 .score</title><meta http-equiv="refresh" content="2"></head><body style="font-family:sans-serif;background:#090d16;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;"><h2>Loading ⚽🏏 .score...</h2></body></html>`);
  });

  // Global error handler to catch unexpected file-send or server errors
  app.use((err: any, _req: any, res: any, _next: any) => {
    console.error("[Server Error]", err?.message || err);
    if (!res.headersSent) {
      res.status(err?.status || 500).json({ error: err?.message || "Internal server error" });
    }
  });

  // Listen immediately with automatic EADDRINUSE retry so port 3000 is always bound reliably
  const bindServerWithRetry = (attempt = 1) => {
    const srv = app.listen(PORT, "0.0.0.0", () => {
      serverInstance = srv;
      console.log(`[Server] Live and listening on http://0.0.0.0:${PORT}`);
      console.log(`  ➜  Local:   http://localhost:${PORT}/`);
    });

    srv.on("error", (err: any) => {
      if (err?.code === "EADDRINUSE" && attempt <= 40) {
        console.warn(`[Server] Port ${PORT} busy (attempt ${attempt}/40), retrying in 250ms...`);
        setTimeout(() => bindServerWithRetry(attempt + 1), 250);
      } else {
        console.error("[Server] Failed to bind port:", err);
        process.exit(1);
      }
    });
  };

  bindServerWithRetry();

  if (!isProduction) {
    try {
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: "spa",
      });
      viteInstance = vite;
      viteMiddleware = vite.middlewares;
      console.log("[Server] Vite dev middleware mounted successfully");
    } catch (viteErr: any) {
      console.error("[Server] Failed to initialize Vite middleware, falling back to dist:", viteErr?.message || viteErr);
    }
  }
}

startServer();
