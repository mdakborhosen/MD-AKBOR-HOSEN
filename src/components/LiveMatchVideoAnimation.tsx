import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Film,
  Play,
  Pause,
  RotateCcw,
  Maximize2,
  Minimize2,
  X,
  Sparkles
} from 'lucide-react';
import { MatchState, getShortTeamName } from '../types';
import { toBengaliDigits } from './MatchCountdown';
import { cn } from '@/lib/utils';
import type { CelebrationState } from './CricketCelebrationOverlay';

export type CricketSceneKind =
  | 'four'
  | 'six'
  | 'wicket'
  | 'hat_trick'
  | 'milestone'
  | 'dot'
  | 'run'
  | 'extra'
  | 'idle';

export type FootballSceneKind =
  | 'goal_home'
  | 'goal_away'
  | 'attack_home'
  | 'attack_away'
  | 'yellow_card'
  | 'red_card'
  | 'halftime'
  | 'fulltime'
  | 'live_play';

interface LiveMatchVideoAnimationProps {
  match: MatchState;
  lang: 'en' | 'bn';
  defaultExpanded?: boolean;
  onTriggerFullscreenCelebration?: (state: CelebrationState) => void;
  onClose?: () => void;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
  color: string;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function parseCricketBallTokenToScene(
  token: string | undefined,
  liveBallEvent?: string,
  liveStatusText?: string
): { scene: CricketSceneKind; labelEn: string; labelBn: string; runs: number } {
  const raw = String(token || liveBallEvent || '').trim();
  const low = raw.toLowerCase();
  const statusLow = String(liveStatusText || '').toLowerCase();

  if (
    low === 'w' ||
    low.includes('out') ||
    low === 'c' ||
    low === 'b' ||
    low === 'lbw' ||
    low === 'st' ||
    low === 'hw' ||
    low === 'ro' ||
    low.includes('+w') ||
    statusLow.includes('wicket') ||
    statusLow.includes('out!')
  ) {
    return { scene: 'wicket', labelEn: 'WICKET!', labelBn: 'উইকেট!', runs: 0 };
  }
  if (low === '6' || low === 'nb+6' || statusLow.includes('six')) {
    return { scene: 'six', labelEn: 'MAXIMUM SIX!', labelBn: 'বিশাল ছক্কা!', runs: 6 };
  }
  if (low === '4' || low === 'nb+4' || statusLow.includes('four')) {
    return { scene: 'four', labelEn: 'CRACKING FOUR!', labelBn: 'চমৎকার চার!', runs: 4 };
  }
  if (low.startsWith('wd') || low.startsWith('nb') || low.includes('wide') || low.includes('no ball')) {
    return { scene: 'extra', labelEn: raw.toUpperCase() || 'EXTRA', labelBn: `অতিরিক্ত (${raw.toUpperCase()})`, runs: 1 };
  }
  if (low === '1' || low === '2' || low === '3' || low === '5' || /^(?:b|lb)\+?[1-3]$/i.test(low)) {
    const numMatch = low.match(/(\d+)/);
    const r = numMatch ? parseInt(numMatch[1], 10) : 1;
    return {
      scene: 'run',
      labelEn: `${r} ${r === 1 ? 'RUN' : 'RUNS'}`,
      labelBn: `${toBengaliDigits(r)} রান`,
      runs: r
    };
  }
  if (low === '0' || low === '.' || low === 'dot') {
    return { scene: 'dot', labelEn: 'DOT BALL', labelBn: 'ডট বল', runs: 0 };
  }
  return { scene: 'idle', labelEn: 'LIVE STADIUM CAM', labelBn: 'লাইভ স্টেডিয়াম ক্যামেরা', runs: 0 };
}

function deriveFootballScene(match: MatchState): {
  scene: FootballSceneKind;
  labelEn: string;
  labelBn: string;
  scorer?: string;
} {
  const minRaw = String(match.footballMinute || '').trim();
  const perRaw = String(match.footballPeriod || '').trim().toUpperCase();
  const statusLow = String(match.liveStatusText || '').toLowerCase();
  const goals = Array.isArray(match.footballGoals) ? match.footballGoals : [];
  const cards = Array.isArray(match.footballCards) ? match.footballCards : [];

  if (match.isFinished || perRaw === 'FT' || minRaw.toUpperCase() === 'FT') {
    return { scene: 'fulltime', labelEn: 'FULL TIME', labelBn: 'পূর্ণ সময় (FT)' };
  }
  if (perRaw === 'HT' || minRaw.toUpperCase() === 'HT') {
    return { scene: 'halftime', labelEn: 'HALF TIME', labelBn: 'বিরতি (HT)' };
  }
  if (statusLow.includes('goal') || goals.length > 0) {
    const lastGoal = goals[goals.length - 1];
    if (lastGoal) {
      return {
        scene: lastGoal.team === 'team2' ? 'goal_away' : 'goal_home',
        labelEn: `GOAL! ${lastGoal.player} (${lastGoal.minute})`,
        labelBn: `গোল! ${lastGoal.player} (${lastGoal.minute})`,
        scorer: lastGoal.player
      };
    }
    return { scene: 'goal_home', labelEn: 'GOAL!', labelBn: 'গোল!' };
  }
  if (cards.length > 0 && statusLow.includes('card')) {
    const lastCard = cards[cards.length - 1];
    return {
      scene: lastCard.type === 'red' ? 'red_card' : 'yellow_card',
      labelEn: `${lastCard.type === 'red' ? 'RED' : 'YELLOW'} CARD · ${lastCard.player}`,
      labelBn: `${lastCard.type === 'red' ? 'লাল' : 'হলুদ'} কার্ড · ${lastCard.player}`
    };
  }
  const poss = match.footballStats?.possession || [50, 50];
  if ((poss[1] ?? 50) > (poss[0] ?? 50) + 4) {
    return { scene: 'attack_away', labelEn: `${getShortTeamName(match.team2, 'T2')} ATTACK`, labelBn: `${getShortTeamName(match.team2, 'T2')} আক্রমণ` };
  }
  if ((poss[0] ?? 50) > (poss[1] ?? 50) + 4) {
    return { scene: 'attack_home', labelEn: `${getShortTeamName(match.team1, 'T1')} ATTACK`, labelBn: `${getShortTeamName(match.team1, 'T1')} আক্রমণ` };
  }
  return { scene: 'live_play', labelEn: 'LIVE PITCH TRACKER', labelBn: 'লাইভ পিচ ট্র্যাকার' };
}

export const LiveMatchVideoAnimation: React.FC<LiveMatchVideoAnimationProps> = ({
  match,
  lang,
  defaultExpanded = false,
  onTriggerFullscreenCelebration,
  onClose
}) => {
  const isFootball = match.sport === 'football';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isCinemaExpanded, setIsCinemaExpanded] = useState(defaultExpanded);
  const [replayNonce, setReplayNonce] = useState(0);
  const [overrideCricketScene, setOverrideCricketScene] = useState<CricketSceneKind | null>(null);
  const [overrideFootballScene, setOverrideFootballScene] = useState<FootballSceneKind | null>(null);

  const lastBallToken = useMemo(() => {
    const rec = match.liveRecentBalls || [];
    if (rec.length > 0) return rec[rec.length - 1];
    const h0 = match.history?.[0];
    if (h0) {
      if (h0.isWicket) return 'W';
      if (h0.isWide) return `WD+${h0.runs}`;
      if (h0.isNoBall) return `NB+${h0.runsOnly ?? h0.runs}`;
      return String(h0.runs ?? 0);
    }
    return undefined;
  }, [match.liveRecentBalls, match.history]);

  const autoCricketScene = useMemo(
    () => parseCricketBallTokenToScene(lastBallToken, match.liveBallEvent, match.liveStatusText),
    [lastBallToken, match.liveBallEvent, match.liveStatusText]
  );
  const activeCricketScene: CricketSceneKind = overrideCricketScene || autoCricketScene.scene;

  const autoFootballScene = useMemo(() => deriveFootballScene(match), [match]);
  const activeFootballScene: FootballSceneKind = overrideFootballScene || autoFootballScene.scene;

  // Reset manual override whenever live score / balls / goals change so live stream stays responsive
  useEffect(() => {
    setOverrideCricketScene(null);
    setReplayNonce(n => n + 1);
  }, [match.id, match.score, match.wickets, match.balls, lastBallToken]);

  useEffect(() => {
    if (!isFootball) return;
    setOverrideFootballScene(null);
    setReplayNonce(n => n + 1);
  }, [isFootball, match.id, match.footballScore1, match.footballScore2, match.footballGoals?.length, match.footballCards?.length]);

  const currentSceneBanner = useMemo(() => {
    if (isFootball) {
      if (overrideFootballScene) {
        const map: Record<FootballSceneKind, { en: string; bn: string }> = {
          goal_home: { en: `GOAL! ${getShortTeamName(match.team1, 'T1')}`, bn: `গোল! ${getShortTeamName(match.team1, 'T1')}` },
          goal_away: { en: `GOAL! ${getShortTeamName(match.team2, 'T2')}`, bn: `গোল! ${getShortTeamName(match.team2, 'T2')}` },
          attack_home: { en: `${getShortTeamName(match.team1, 'T1')} DANGEROUS ATTACK`, bn: `${getShortTeamName(match.team1, 'T1')} বিপজ্জনক আক্রমণ` },
          attack_away: { en: `${getShortTeamName(match.team2, 'T2')} DANGEROUS ATTACK`, bn: `${getShortTeamName(match.team2, 'T2')} বিপজ্জনক আক্রমণ` },
          yellow_card: { en: 'YELLOW CARD', bn: 'হলুদ কার্ড' },
          red_card: { en: 'RED CARD!', bn: 'লাল কার্ড!' },
          halftime: { en: 'HALF TIME BREAK', bn: 'হাফ-টাইম বিরতি' },
          fulltime: { en: 'FULL TIME WHISTLE', bn: 'পূর্ণ সময়' },
          live_play: { en: 'LIVE MATCH FLOW', bn: 'লাইভ ম্যাচ অ্যাকশন' }
        };
        return lang === 'bn' ? map[overrideFootballScene].bn : map[overrideFootballScene].en;
      }
      return lang === 'bn' ? autoFootballScene.labelBn : autoFootballScene.labelEn;
    }

    if (overrideCricketScene) {
      const map: Record<CricketSceneKind, { en: string; bn: string }> = {
        four: { en: 'BOUNDARY FOUR!', bn: 'বাউন্ডারি চার (৪)!' },
        six: { en: 'MAXIMUM SIX!', bn: 'বিশাল ছক্কা (৬)!' },
        wicket: { en: 'WICKET SHATTER!', bn: 'উইকেট পতন!' },
        hat_trick: { en: 'TRIPLE STRIKE HAT-TRICK!', bn: 'হ্যাটট্রিক উদযাপন!' },
        milestone: { en: 'MILESTONE FIREWORKS!', bn: 'মাইলস্টোন আতশবাজি!' },
        dot: { en: 'DOT BALL · SOLID DEFENSE', bn: 'ডট বল · রক্ষণাত্মক শট' },
        run: { en: 'QUICK RUNNING BETWEEN WICKETS', bn: 'দ্রুত দৌড়ে রান সংগ্রহ' },
        extra: { en: 'EXTRA DELIVERY', bn: 'অতিরিক্ত বল (ওয়াইড/নো)' },
        idle: { en: 'STADIUM BROADCAST VIEW', bn: 'স্টেডিয়াম ব্রডকাস্ট ভিউ' }
      };
      return lang === 'bn' ? map[overrideCricketScene].bn : map[overrideCricketScene].en;
    }
    return lang === 'bn' ? autoCricketScene.labelBn : autoCricketScene.labelEn;
  }, [
    isFootball,
    overrideFootballScene,
    autoFootballScene,
    overrideCricketScene,
    autoCricketScene,
    lang,
    match.team1,
    match.team2
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const particles: BurstParticle[] = [];
    const startTime = performance.now();
    let lastFrameAt = startTime;
    let pausedElapsed = 0;
    let burst1 = false;
    let burst2 = false;
    let burst3 = false;

    const spawnParticles = (cx: number, cy: number, count: number, palette: string[], speedMax = 4.4) => {
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.35;
        const speed = 1 + Math.random() * speedMax;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.7,
          size: 1.4 + Math.random() * 2.4,
          alpha: 1,
          decay: 0.015 + Math.random() * 0.014,
          color: palette[i % palette.length]
        });
      }
    };

    const drawCricketFrame = (w: number, h: number, elapsed: number, p: number) => {
      const cx = w * 0.5;
      const cy = h * 0.54;
      const bgRadius = Math.max(40, w * 0.75);
      const bgGrad = ctx.createRadialGradient(cx, h * 0.3, 8, cx, cy, bgRadius);

      if (activeCricketScene === 'six') {
        bgGrad.addColorStop(0, '#4c1d95');
        bgGrad.addColorStop(0.55, '#0f172a');
        bgGrad.addColorStop(1, '#020617');
      } else if (activeCricketScene === 'wicket' || activeCricketScene === 'hat_trick') {
        bgGrad.addColorStop(0, '#7f1d1d');
        bgGrad.addColorStop(0.55, '#111827');
        bgGrad.addColorStop(1, '#020617');
      } else if (activeCricketScene === 'milestone') {
        bgGrad.addColorStop(0, '#78350f');
        bgGrad.addColorStop(0.55, '#0f172a');
        bgGrad.addColorStop(1, '#020617');
      } else {
        bgGrad.addColorStop(0, '#065f46');
        bgGrad.addColorStop(0.6, '#052e25');
        bgGrad.addColorStop(1, '#020617');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Stadium floodlight sweep beams
      for (let i = 0; i < 4; i++) {
        const beamX = w * (0.12 + i * 0.25) + Math.sin(elapsed * 1.1 + i * 1.7) * 18;
        if (!Number.isFinite(beamX)) continue;
        const beamGrad = ctx.createLinearGradient(beamX, 0, cx, h);
        beamGrad.addColorStop(0, 'rgba(255,255,255,0.1)');
        beamGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(beamX - 16, 0);
        ctx.lineTo(beamX + 16, 0);
        ctx.lineTo(cx + 55, h);
        ctx.lineTo(cx - 55, h);
        ctx.closePath();
        ctx.fill();
      }

      // Outer 3D-perspective stadium turf ellipse
      const turfGrad = ctx.createRadialGradient(cx, cy + 8, 12, cx, cy + 8, w * 0.46);
      turfGrad.addColorStop(0, '#10b981');
      turfGrad.addColorStop(0.65, '#047857');
      turfGrad.addColorStop(1, '#022c22');
      ctx.fillStyle = turfGrad;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8, w * 0.44, h * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();

      // Boundary perimeter LED rope
      const ropeGlow =
        activeCricketScene === 'four' && p > 0.55
          ? '#34d399'
          : activeCricketScene === 'six' && p > 0.52
            ? '#f59e0b'
            : activeCricketScene === 'wicket'
              ? '#f43f5e'
              : 'rgba(255,255,255,0.35)';
      ctx.strokeStyle = ropeGlow;
      ctx.lineWidth = activeCricketScene === 'four' || activeCricketScene === 'six' ? 3 : 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8, w * 0.43, h * 0.345, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 30-yard inner fielding circle
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8, w * 0.25, h * 0.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Perspective Pitch Strip
      ctx.fillStyle = '#d6b48a';
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.045, cy - h * 0.14);
      ctx.lineTo(cx + w * 0.045, cy - h * 0.14);
      ctx.lineTo(cx + w * 0.075, cy + h * 0.22);
      ctx.lineTo(cx - w * 0.075, cy + h * 0.22);
      ctx.closePath();
      ctx.fill();

      // Batting & Bowling Crease Lines
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.058, cy - h * 0.09);
      ctx.lineTo(cx + w * 0.058, cy - h * 0.09);
      ctx.moveTo(cx - w * 0.085, cy + h * 0.16);
      ctx.lineTo(cx + w * 0.085, cy + h * 0.16);
      ctx.stroke();

      // Static Fielders around boundary/ring
      const fielderAngles = [0.4, 1.1, 2.0, 2.7, 3.6, 4.3, 5.1, 5.8];
      fielderAngles.forEach((ang, idx) => {
        const ringFactor = idx % 2 === 0 ? 0.35 : 0.21;
        const fx = cx + Math.cos(ang + Math.sin(elapsed * 0.8 + idx) * 0.03) * (w * ringFactor);
        const fy = cy + 8 + Math.sin(ang) * (h * (ringFactor * 0.8));
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      });

      // Far bowler-end stumps
      const farStumpY = cy - h * 0.125;
      [-4, 0, 4].forEach(dx => {
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(cx + dx - 1, farStumpY - 12, 2, 12);
      });

      // Near striker-end stumps
      const nearStumpX = cx;
      const nearStumpY = cy + h * 0.19;
      const isWicketHit = activeCricketScene === 'wicket' || activeCricketScene === 'hat_trick';
      const impactProg = isWicketHit ? clamp01((p - 0.38) / 0.35) : 0;

      [-7, 0, 7].forEach((dx, idx) => {
        ctx.save();
        const rot = idx === 0 ? -0.55 * impactProg : idx === 2 ? 0.6 * impactProg : 0.12 * impactProg;
        const flyY = idx === 1 ? -9 * impactProg : -3 * impactProg;
        ctx.translate(nearStumpX + dx + dx * impactProg * 0.9, nearStumpY + flyY);
        ctx.rotate(rot);
        ctx.fillStyle = impactProg > 0.08 ? '#fca5a5' : '#fde68a';
        ctx.fillRect(-1.6, -22, 3.2, 22);
        ctx.fillStyle = impactProg > 0.08 ? '#ef4444' : '#f59e0b';
        ctx.fillRect(-1.6, -22, 3.2, 4);
        ctx.restore();
      });

      // Flying bails on wicket
      if (impactProg > 0.05) {
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.translate(nearStumpX - 4 - impactProg * 26, nearStumpY - 24 - impactProg * 22);
        ctx.rotate(-impactProg * 4);
        ctx.fillRect(-4, -1.5, 8, 2.5);
        ctx.restore();

        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.translate(nearStumpX + 4 + impactProg * 28, nearStumpY - 24 - impactProg * 24);
        ctx.rotate(impactProg * 4.5);
        ctx.fillRect(-4, -1.5, 8, 2.5);
        ctx.restore();
      }

      // Batter & Bat Swing at near crease
      const batSwing = p > 0.28 && p < 0.5 ? Math.sin(((p - 0.28) / 0.22) * Math.PI) * 1.15 : 0;
      ctx.save();
      ctx.translate(nearStumpX - 16, nearStumpY - 8);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(0, -10, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate(-0.5 + batSwing);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-1.5, 0, 3, 16);
      ctx.restore();

      // Ball delivery + Shot Trajectory Animation
      const deliveryEnd = 0.36;
      const bowlX0 = cx + 8;
      const bowlY0 = farStumpY - 8;
      const hitX = nearStumpX - 4;
      const hitY = nearStumpY - 6;

      if (p <= deliveryEnd) {
        const dp = clamp01(p / deliveryEnd);
        const bx = bowlX0 + (hitX - bowlX0) * dp;
        const bounce = dp < 0.72 ? Math.abs(Math.sin(dp * Math.PI * 1.4)) * -9 : -Math.sin((1 - dp) * Math.PI * 3) * 4;
        const by = bowlY0 + (hitY - bowlY0) * dp + bounce;

        const pitchTrail = ctx.createLinearGradient(bowlX0, bowlY0, bx, by);
        pitchTrail.addColorStop(0, 'rgba(255,255,255,0)');
        pitchTrail.addColorStop(1, isWicketHit ? 'rgba(239,68,68,0.85)' : 'rgba(255,255,255,0.75)');
        ctx.strokeStyle = pitchTrail;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(bowlX0, bowlY0);
        ctx.lineTo(bx, by);
        ctx.stroke();

        ctx.fillStyle = isWicketHit ? '#ef4444' : '#ffffff';
        ctx.beginPath();
        ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const sp = clamp01((p - deliveryEnd) / 0.56);
        if (activeCricketScene === 'four') {
          const endX = cx + w * 0.4;
          const endY = cy - h * 0.14;
          const bx = hitX + (endX - hitX) * Math.pow(sp, 0.85);
          const by = hitY + (endY - hitY) * sp;

          const trail = ctx.createLinearGradient(hitX, hitY, bx, by);
          trail.addColorStop(0, 'rgba(16,185,129,0.1)');
          trail.addColorStop(1, 'rgba(52,211,153,0.95)');
          ctx.strokeStyle = trail;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(hitX, hitY);
          ctx.lineTo(bx, by);
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bx, by, 4.6, 0, Math.PI * 2);
          ctx.fill();

          if (sp >= 0.88 && !burst1) {
            burst1 = true;
            spawnParticles(endX, endY, 24, ['#34d399', '#6ee7b7', '#22d3ee', '#ffffff'], 4.2);
          }
        } else if (activeCricketScene === 'six') {
          const endX = cx + w * 0.43;
          const endY = h * 0.14;
          const ctrlX = cx + w * 0.22;
          const ctrlY = -h * 0.12;
          const bx = (1 - sp) * (1 - sp) * hitX + 2 * (1 - sp) * sp * ctrlX + sp * sp * endX;
          const by = (1 - sp) * (1 - sp) * hitY + 2 * (1 - sp) * sp * ctrlY + sp * sp * endY;

          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = 'rgba(245,158,11,0.55)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(hitX, hitY);
          ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
          ctx.stroke();
          ctx.restore();

          ctx.shadowColor = '#f59e0b';
          ctx.shadowBlur = 12;
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(bx, by, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;

          if (sp >= 0.88 && !burst1) {
            burst1 = true;
            spawnParticles(endX, endY, 32, ['#f59e0b', '#e879f9', '#a78bfa', '#ffffff'], 4.8);
          }
        } else if (isWicketHit) {
          if (impactProg > 0.05 && !burst1) {
            burst1 = true;
            spawnParticles(nearStumpX, nearStumpY - 14, 26, ['#ef4444', '#fbbf24', '#ffffff'], 4);
          }
          if (activeCricketScene === 'hat_trick') {
            if (p >= 0.55 && !burst2) {
              burst2 = true;
              spawnParticles(w * 0.25, h * 0.35, 22, ['#fbbf24', '#fb7185', '#ffffff'], 4.4);
            }
            if (p >= 0.78 && !burst3) {
              burst3 = true;
              spawnParticles(w * 0.75, h * 0.35, 24, ['#fbbf24', '#ef4444', '#ffffff'], 4.6);
            }
          }
        } else if (activeCricketScene === 'milestone') {
          if (p >= 0.4 && !burst1) {
            burst1 = true;
            spawnParticles(w * 0.28, h * 0.3, 28, ['#fbbf24', '#fde047', '#ffffff'], 4.5);
          }
          if (p >= 0.65 && !burst2) {
            burst2 = true;
            spawnParticles(w * 0.72, h * 0.28, 28, ['#34d399', '#fbbf24', '#ffffff'], 4.5);
          }
        } else if (activeCricketScene === 'run') {
          const endX = cx - w * 0.22;
          const endY = cy + h * 0.02;
          const bx = hitX + (endX - hitX) * sp;
          const by = hitY + (endY - hitY) * sp;
          ctx.strokeStyle = 'rgba(56,189,248,0.65)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(hitX, hitY);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bx, by, 4, 0, Math.PI * 2);
          ctx.fill();
        } else if (activeCricketScene === 'extra') {
          const bx = nearStumpX + 26 * sp;
          const by = nearStumpY + 14 * sp;
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Dot ball defensive tap
          ctx.fillStyle = '#cbd5e1';
          ctx.beginPath();
          ctx.arc(hitX + 8 * Math.sin(sp * Math.PI), hitY + 4, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const drawFootballFrame = (w: number, h: number, elapsed: number, p: number) => {
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, '#040b1a');
      bgGrad.addColorStop(1, '#071a14');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      const padX = w * 0.09;
      const padY = h * 0.16;
      const pitchW = w - padX * 2;
      const pitchH = h - padY * 2;

      // Striped emerald pitch
      const stripes = 8;
      const stripeW = pitchW / stripes;
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#065f46' : '#047857';
        ctx.fillRect(padX + i * stripeW, padY, stripeW + 0.5, pitchH);
      }

      // Pitch markings
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(padX, padY, pitchW, pitchH);
      // Center line & circle
      ctx.beginPath();
      ctx.moveTo(w * 0.5, padY);
      ctx.lineTo(w * 0.5, padY + pitchH);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w * 0.5, padY + pitchH * 0.5, Math.min(pitchW, pitchH) * 0.18, 0, Math.PI * 2);
      ctx.stroke();
      // Left & Right penalty boxes
      const penW = pitchW * 0.16;
      const penH = pitchH * 0.52;
      const penY = padY + (pitchH - penH) * 0.5;
      ctx.strokeRect(padX, penY, penW, penH);
      ctx.strokeRect(padX + pitchW - penW, penY, penW, penH);

      // Goal mouths
      const goalH = pitchH * 0.24;
      const goalY = padY + (pitchH - goalH) * 0.5;
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#e2e8f0';
      ctx.strokeRect(padX - 6, goalY, 6, goalH);
      ctx.strokeRect(padX + pitchW, goalY, 6, goalH);

      // Possession & Attack Heat Zone
      const isHomeAttack = activeFootballScene === 'goal_home' || activeFootballScene === 'attack_home';
      const isAwayAttack = activeFootballScene === 'goal_away' || activeFootballScene === 'attack_away';
      const isGoal = activeFootballScene === 'goal_home' || activeFootballScene === 'goal_away';

      if (isHomeAttack || isAwayAttack) {
        const zoneX = isHomeAttack ? padX + pitchW * 0.78 : padX + pitchW * 0.22;
        const zoneGrad = ctx.createRadialGradient(zoneX, h * 0.5, 4, zoneX, h * 0.5, pitchW * 0.28);
        zoneGrad.addColorStop(0, isHomeAttack ? 'rgba(59,130,246,0.45)' : 'rgba(20,184,166,0.45)');
        zoneGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = zoneGrad;
        ctx.fillRect(padX, padY, pitchW, pitchH);
      }

      // Dynamic players
      for (let i = 0; i < 5; i++) {
        const hx = padX + pitchW * (0.2 + i * 0.13) + Math.sin(elapsed * 2 + i) * 6;
        const hy = padY + pitchH * (0.2 + ((i * 37) % 60) / 100) + Math.cos(elapsed * 1.7 + i) * 5;
        ctx.fillStyle = '#60a5fa';
        ctx.beginPath();
        ctx.arc(hx, hy, 4, 0, Math.PI * 2);
        ctx.fill();

        const ax = padX + pitchW * (0.8 - i * 0.13) + Math.cos(elapsed * 2.1 + i) * 6;
        const ay = padY + pitchH * (0.75 - ((i * 29) % 55) / 100) + Math.sin(elapsed * 1.6 + i) * 5;
        ctx.fillStyle = '#2dd4bf';
        ctx.beginPath();
        ctx.arc(ax, ay, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Football Ball Trajectory
      let ballX = w * 0.5 + Math.sin(elapsed * 2.2) * (pitchW * 0.22);
      let ballY = h * 0.5 + Math.cos(elapsed * 2.7) * (pitchH * 0.24);

      if (isGoal) {
        const tp = clamp01(p / 0.65);
        const startX = isHomeAttack ? padX + pitchW * 0.64 : padX + pitchW * 0.36;
        const startY = h * 0.5 + pitchH * 0.12;
        const targetX = isHomeAttack ? padX + pitchW + 3 : padX - 3;
        const targetY = h * 0.5;
        ballX = startX + (targetX - startX) * tp;
        ballY = startY + (targetY - startY) * tp - Math.sin(tp * Math.PI) * 14;

        const shotGrad = ctx.createLinearGradient(startX, startY, ballX, ballY);
        shotGrad.addColorStop(0, 'rgba(255,255,255,0)');
        shotGrad.addColorStop(1, '#fbbf24');
        ctx.strokeStyle = shotGrad;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(ballX, ballY);
        ctx.stroke();

        if (tp >= 0.88 && !burst1) {
          burst1 = true;
          spawnParticles(targetX, targetY, 30, ['#fbbf24', '#34d399', '#60a5fa', '#ffffff'], 4.8);
        }
      } else if (activeFootballScene === 'yellow_card' || activeFootballScene === 'red_card') {
        const cardColor = activeFootballScene === 'red_card' ? '#ef4444' : '#facc15';
        const cardScale = 0.85 + Math.sin(elapsed * 6) * 0.08;
        ctx.save();
        ctx.translate(w * 0.5, h * 0.48);
        ctx.scale(cardScale, cardScale);
        ctx.rotate(-0.08);
        ctx.fillStyle = cardColor;
        ctx.shadowColor = cardColor;
        ctx.shadowBlur = 18;
        ctx.fillRect(-14, -20, 28, 40);
        ctx.restore();
      } else if (isHomeAttack || isAwayAttack) {
        const tp = clamp01(p / 0.85);
        const startX = w * 0.5;
        const targetX = isHomeAttack ? padX + pitchW * 0.86 : padX + pitchW * 0.14;
        ballX = startX + (targetX - startX) * tp;
        ballY = h * 0.5 + Math.sin(tp * Math.PI * 2) * (pitchH * 0.18);
      }

      // Ball sphere
      if (activeFootballScene !== 'yellow_card' && activeFootballScene !== 'red_card') {
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(255,255,255,0.75)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(ballX, ballY, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    };

    const loopDur = activeCricketScene === 'hat_trick' || activeCricketScene === 'milestone' ? 3.4 : 2.6;

    const renderFrame = (now: number) => {
      const safeNow = Number.isFinite(now) ? now : performance.now();
      const dt = Math.max(0, (safeNow - lastFrameAt) / 1000);
      lastFrameAt = safeNow;
      if (isPlaying && !prefersReducedMotion) {
        pausedElapsed += dt;
      }

      const elapsed = pausedElapsed;
      const p = prefersReducedMotion ? 0.65 : (elapsed % loopDur) / loopDur;
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${clamp01(p)})`;
      }
      if (p < 0.12) {
        burst1 = false;
        burst2 = false;
        burst3 = false;
      }

      const rect = canvas.getBoundingClientRect();
      const rawDpr =
        typeof window.devicePixelRatio === 'number' &&
        Number.isFinite(window.devicePixelRatio) &&
        window.devicePixelRatio > 0
          ? window.devicePixelRatio
          : 1;
      const dpr = Math.min(rawDpr, 2);
      const w = Math.max(280, Number.isFinite(rect.width) && rect.width > 0 ? rect.width : 360);
      const h = Math.max(160, Number.isFinite(rect.height) && rect.height > 0 ? rect.height : 200);

      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      if (isFootball) {
        drawFootballFrame(w, h, elapsed, p);
      } else {
        drawCricketFrame(w, h, elapsed, p);
      }

      // Physics particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.06;
        pt.alpha -= pt.decay;
        if (pt.alpha <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = clamp01(pt.alpha);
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
  }, [isFootball, activeCricketScene, activeFootballScene, isPlaying, replayNonce]);

  const handleReplay = () => {
    setIsPlaying(true);
    setReplayNonce(n => n + 1);
  };

  const handlePreviewCricket = (scene: CricketSceneKind) => {
    setOverrideCricketScene(scene);
    setIsPlaying(true);
    setReplayNonce(n => n + 1);
  };

  const handlePreviewFootball = (scene: FootballSceneKind) => {
    setOverrideFootballScene(scene);
    setIsPlaying(true);
    setReplayNonce(n => n + 1);
  };

  const triggerTheaterCelebration = () => {
    if (!onTriggerFullscreenCelebration) return;
    if (isFootball) {
      const f1 = match.footballScore1 ?? 0;
      const f2 = match.footballScore2 ?? 0;
      const teamLabel = activeFootballScene === 'goal_away' || activeFootballScene === 'attack_away' ? match.team2 : match.team1;
      onTriggerFullscreenCelebration({
        type: 'goal',
        visible: true,
        showAnimation: true,
        teamName: teamLabel || 'Team',
        totalScore: `${match.team1 || 'T1'} ${f1} - ${f2} ${match.team2 || 'T2'}`,
        subLabel: `${teamLabel || match.team1} · ${f1}-${f2}`,
        eventKey: `manual-goal-video-${Date.now()}`
      });
      return;
    }

    const mappedType =
      activeCricketScene === 'four'
        ? 'four'
        : activeCricketScene === 'six'
          ? 'six'
          : activeCricketScene === 'wicket'
            ? 'wicket'
            : activeCricketScene === 'hat_trick'
              ? 'hat_trick'
              : activeCricketScene === 'milestone'
                ? 'milestone_runs'
                : 'six';

    const bpo = match.format === '100' ? 5 : 6;
    const scoreSummary = `${match.score || 0}/${match.wickets || 0} (${Math.floor((match.balls || 0) / bpo)}.${(match.balls || 0) % bpo})`;
    onTriggerFullscreenCelebration({
      type: mappedType,
      visible: true,
      showAnimation: true,
      milestoneRuns: mappedType === 'milestone_runs' ? Math.max(50, Math.floor((match.score || 50) / 50) * 50) : undefined,
      milestoneScope: 'team',
      teamName: match.battingTeam || match.team1,
      bowlerName: match.liveBowlerStats?.name || match.liveBowler,
      totalScore: scoreSummary,
      subLabel: `${match.battingTeam || match.team1} • ${scoreSummary}`,
      eventKey: `manual-video-${Date.now()}`
    });
  };

  const scoreHeaderText = isFootball
    ? `${getShortTeamName(match.team1, 'T1')} ${match.footballScore1 ?? 0} - ${match.footballScore2 ?? 0} ${getShortTeamName(match.team2, 'T2')}`
    : `${getShortTeamName(match.battingTeam || match.team1, 'T1')} ${match.score || 0}/${match.wickets || 0}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22 }}
      className={cn(
        'w-full rounded-2xl bg-slate-950/95 border border-emerald-500/35 overflow-hidden shadow-2xl',
        isFootball && 'border-blue-500/35',
        isCinemaExpanded && 'fixed inset-3 sm:inset-6 z-[115] flex flex-col justify-between bg-slate-950'
      )}
    >
      {/* Video Top Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 bg-slate-900/90">
        <div className="flex items-center gap-2 min-w-0">
          <Film size={14} className={isFootball ? 'text-blue-400 shrink-0' : 'text-emerald-400 shrink-0'} />
          <span className="text-xs font-bold text-white truncate">
            {lang === 'bn' ? 'ম্যাচ ভিডিও এনিমেশন' : 'Match Video Animation'}
          </span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span className="text-[11px] font-mono tabular-nums text-slate-300 truncate">
            {scoreHeaderText}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onTriggerFullscreenCelebration && (
            <button
              type="button"
              onClick={triggerTheaterCelebration}
              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
              title={lang === 'bn' ? 'সেলিব্রেশন ভিডিও পপআপ' : 'Fullscreen Celebration Video'}
            >
              <Sparkles size={12} />
              <span className="hidden sm:inline">{lang === 'bn' ? 'সেলিব্রেশন' : 'Showcase'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsPlaying(prev => !prev)}
            className="min-h-[32px] min-w-[32px] rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            title={isPlaying ? (lang === 'bn' ? 'বিরতি' : 'Pause') : (lang === 'bn' ? 'চালান' : 'Play')}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button
            type="button"
            onClick={handleReplay}
            className="min-h-[32px] min-w-[32px] rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            title={lang === 'bn' ? 'পুনরায় দেখুন' : 'Replay'}
          >
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            onClick={() => setIsCinemaExpanded(prev => !prev)}
            className="min-h-[32px] min-w-[32px] rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            title={isCinemaExpanded ? (lang === 'bn' ? 'ছোট করুন' : 'Minimize') : (lang === 'bn' ? 'বড় স্ক্রিনে দেখুন' : 'Expand')}
          >
            {isCinemaExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[32px] min-w-[32px] rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
              title={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* 16:9 Broadcast Stadium Video Canvas */}
      <div className={cn('relative w-full bg-slate-950 overflow-hidden', isCinemaExpanded ? 'flex-1 min-h-[260px]' : 'aspect-[16/9] max-h-[270px]')}>
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full object-cover"
        />

        {/* Lower-Third Scrim Overlay */}
        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none" />

        {/* Event Banner Inside Video Frame */}
        <AnimatePresence mode="wait">
          <motion.div
            key={`${currentSceneBanner}-${replayNonce}`}
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2 pointer-events-none"
          >
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-slate-300 truncate">
                {match.team1} vs {match.team2}
              </div>
              <div className="text-sm sm:text-base font-black text-white tracking-tight truncate drop-shadow">
                {currentSceneBanner}
              </div>
            </div>
            <div className="text-right font-mono tabular-nums text-xs font-bold text-emerald-300 shrink-0">
              {isFootball
                ? `${match.footballMinute || 'LIVE'}`
                : `${match.score || 0}/${match.wickets || 0} (${Math.floor((match.balls || 0) / (match.format === '100' ? 5 : 6))}.${(match.balls || 0) % (match.format === '100' ? 5 : 6)})`}
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Playback Progress Sweep */}
        <div className="absolute bottom-0 inset-x-0 h-1 bg-white/10">
          <div
            ref={progressBarRef}
            className={cn('h-full w-full origin-left', isFootball ? 'bg-blue-400' : 'bg-emerald-400')}
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </div>

      {/* Interactive Scene Preview Strip */}
      <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-900/80 border-t border-white/10 overflow-x-auto no-scrollbar">
        <span className="text-[11px] font-semibold text-slate-400 shrink-0 mr-1">
          {lang === 'bn' ? 'দৃশ্য:' : 'Scene:'}
        </span>
        {isFootball ? (
          <>
            {(
              [
                ['live_play', lang === 'bn' ? 'লাইভ' : 'Live'],
                ['attack_home', `${getShortTeamName(match.team1, 'T1')} ↗`],
                ['attack_away', `${getShortTeamName(match.team2, 'T2')} ↗`],
                ['goal_home', lang === 'bn' ? '⚽ গোল ১' : '⚽ Goal 1'],
                ['goal_away', lang === 'bn' ? '⚽ গোল ২' : '⚽ Goal 2'],
                ['yellow_card', lang === 'bn' ? '🟨 কার্ড' : '🟨 Yellow'],
                ['red_card', lang === 'bn' ? '🟥 লাল কার্ড' : '🟥 Red']
              ] as Array<[FootballSceneKind, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => handlePreviewFootball(key)}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors border',
                  activeFootballScene === key
                    ? 'bg-blue-600 text-white border-blue-400'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/10'
                )}
              >
                {label}
              </button>
            ))}
          </>
        ) : (
          <>
            {(
              [
                ['four', lang === 'bn' ? '৪ চার' : '4 Four'],
                ['six', lang === 'bn' ? '৬ ছক্কা' : '6 Six'],
                ['wicket', lang === 'bn' ? 'W উইকেট' : 'W Wicket'],
                ['hat_trick', lang === 'bn' ? 'হ্যাটট্রিক' : 'Hat-Trick'],
                ['milestone', lang === 'bn' ? '৫০/১০০' : '50/100'],
                ['run', lang === 'bn' ? '১-৩ রান' : '1-3 Runs'],
                ['dot', lang === 'bn' ? 'ডট বল' : 'Dot Ball']
              ] as Array<[CricketSceneKind, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => handlePreviewCricket(key)}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors border',
                  activeCricketScene === key
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/10'
                )}
              >
                {label}
              </button>
            ))}
          </>
        )}
      </div>
    </motion.div>
  );
};
