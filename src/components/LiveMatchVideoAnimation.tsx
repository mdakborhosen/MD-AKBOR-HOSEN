import React, { useEffect, useMemo, useRef } from 'react';
import { MatchState, getShortTeamName, getFootballDisplayTeamName } from '../types';
import { cn } from '@/lib/utils';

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
  centerTitle: string;
  subText?: string;
  isWicketCallout?: boolean;
  isFireCallout?: boolean;
  isUpcoming?: boolean;
  scoreFlicker?: boolean;
  onClick?: () => void;
  titleAttr?: string;
  children?: React.ReactNode;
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
  liveStatusText?: string,
  isWicketCallout?: boolean
): CricketSceneKind {
  if (isWicketCallout) return 'wicket';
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
    return 'wicket';
  }
  if (low === '6' || low === 'nb+6' || statusLow.includes('six')) {
    return 'six';
  }
  if (low === '4' || low === 'nb+4' || statusLow.includes('four')) {
    return 'four';
  }
  if (low.startsWith('wd') || low.startsWith('nb') || low.includes('wide') || low.includes('no ball') || statusLow.includes('wide') || statusLow.includes('free hit')) {
    return 'extra';
  }
  if (low === '1' || low === '2' || low === '3' || low === '5' || /^(?:b|lb)\+?[1-3]$/i.test(low)) {
    return 'run';
  }
  if (low === '0' || low === '.' || low === 'dot') {
    return 'dot';
  }
  return 'idle';
}

function deriveFootballScene(match: MatchState): FootballSceneKind {
  const minRaw = String(match.footballMinute || '').trim();
  const perRaw = String(match.footballPeriod || '').trim().toUpperCase();
  const statusLow = String(match.liveStatusText || '').toLowerCase();
  const goals = Array.isArray(match.footballGoals) ? match.footballGoals : [];
  const cards = Array.isArray(match.footballCards) ? match.footballCards : [];

  if (match.isFinished || perRaw === 'FT' || minRaw.toUpperCase() === 'FT') {
    return 'fulltime';
  }
  if (perRaw === 'HT' || minRaw.toUpperCase() === 'HT') {
    return 'halftime';
  }
  if (statusLow.includes('goal') || (goals.length > 0 && ((match.footballScore1 ?? 0) > 0 || (match.footballScore2 ?? 0) > 0))) {
    const lastGoal = goals[goals.length - 1];
    if (lastGoal) {
      return lastGoal.team === 'team2' ? 'goal_away' : 'goal_home';
    }
    return (match.footballScore2 ?? 0) > (match.footballScore1 ?? 0) ? 'goal_away' : 'goal_home';
  }
  if (cards.length > 0 && statusLow.includes('card')) {
    const lastCard = cards[cards.length - 1];
    return lastCard?.type === 'red' ? 'red_card' : 'yellow_card';
  }
  const poss = match.footballStats?.possession || [50, 50];
  if ((poss[1] ?? 50) > (poss[0] ?? 50) + 4) {
    return 'attack_away';
  }
  if ((poss[0] ?? 50) > (poss[1] ?? 50) + 4) {
    return 'attack_home';
  }
  return 'live_play';
}

/**
 * Always-on, fixed-size horizontal broadcast animation pill banner
 * supporting both Cricket and Football matches. Never hides, expands, or shrinks.
 */
export const LiveMatchVideoAnimation: React.FC<LiveMatchVideoAnimationProps> = ({
  match,
  lang,
  centerTitle,
  subText,
  isWicketCallout = false,
  isFireCallout = false,
  isUpcoming = false,
  scoreFlicker = false,
  onClick,
  titleAttr,
  children
}) => {
  const isFootball = match.sport === 'football';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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

  const activeCricketScene = useMemo(
    () => parseCricketBallTokenToScene(lastBallToken, match.liveBallEvent, match.liveStatusText, isWicketCallout),
    [lastBallToken, match.liveBallEvent, match.liveStatusText, isWicketCallout]
  );

  const activeFootballScene = useMemo(() => deriveFootballScene(match), [match]);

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
    let burst1 = false;
    let burst2 = false;

    const spawnParticles = (cx: number, cy: number, count: number, palette: string[], speedMax = 3.2) => {
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.4;
        const speed = 0.8 + Math.random() * speedMax;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.5,
          size: 1.2 + Math.random() * 1.8,
          alpha: 1,
          decay: 0.02 + Math.random() * 0.015,
          color: palette[i % palette.length]
        });
      }
    };

    const drawWideCricketScene = (w: number, h: number, elapsed: number, p: number) => {
      // Wide dark stadium turf gradient background matching reference pill darkness
      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      if (activeCricketScene === 'wicket' || activeCricketScene === 'hat_trick') {
        bgGrad.addColorStop(0, '#1e0810');
        bgGrad.addColorStop(0.5, '#070b18');
        bgGrad.addColorStop(1, '#1e0810');
      } else if (activeCricketScene === 'six') {
        bgGrad.addColorStop(0, '#130b2e');
        bgGrad.addColorStop(0.5, '#050814');
        bgGrad.addColorStop(1, '#130b2e');
      } else {
        bgGrad.addColorStop(0, '#041418');
        bgGrad.addColorStop(0.5, '#040814');
        bgGrad.addColorStop(1, '#041812');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle stadium floodlight sweep beams across ends
      for (let b = 0; b < 3; b++) {
        const beamX = w * (0.14 + b * 0.36) + Math.sin(elapsed * 1.15 + b * 1.9) * 22;
        if (!Number.isFinite(beamX)) continue;
        const beamGrad = ctx.createLinearGradient(beamX, 0, w * 0.5, h);
        beamGrad.addColorStop(0, 'rgba(52,211,153,0.09)');
        beamGrad.addColorStop(1, 'rgba(52,211,153,0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(beamX - 18, 0);
        ctx.lineTo(beamX + 18, 0);
        ctx.lineTo(w * 0.5 + 40, h);
        ctx.lineTo(w * 0.5 - 40, h);
        ctx.closePath();
        ctx.fill();
      }

      // Bottom horizontal pitch line & subtle turf grass rings
      ctx.strokeStyle = 'rgba(16,185,129,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.06, h * 0.82);
      ctx.lineTo(w * 0.94, h * 0.82);
      ctx.stroke();

      // Left Bowler Stumps (small silhouette on far left)
      const leftX = w * 0.09;
      const groundY = h * 0.82;
      [-3, 0, 3].forEach(dx => {
        ctx.fillStyle = 'rgba(253, 230, 138, 0.45)';
        ctx.fillRect(leftX + dx - 0.8, groundY - 14, 1.6, 14);
      });

      // Right Striker Stumps (shatter on wicket!)
      const rightX = w * 0.91;
      const isWkt = activeCricketScene === 'wicket' || activeCricketScene === 'hat_trick';
      const wktImpact = isWkt ? clamp01((p - 0.48) / 0.35) : 0;
      [-4, 0, 4].forEach((dx, idx) => {
        ctx.save();
        const rot = idx === 0 ? -0.55 * wktImpact : idx === 2 ? 0.65 * wktImpact : 0.15 * wktImpact;
        const flyY = idx === 1 ? -6 * wktImpact : -2 * wktImpact;
        ctx.translate(rightX + dx + dx * wktImpact * 0.9, groundY + flyY);
        ctx.rotate(rot);
        ctx.fillStyle = wktImpact > 0.08 ? '#ef4444' : 'rgba(253, 230, 138, 0.65)';
        ctx.fillRect(-1.1, -18, 2.2, 18);
        ctx.restore();
      });

      // Bails flying on wicket
      if (wktImpact > 0.08) {
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.translate(rightX - 4 - wktImpact * 18, groundY - 20 - wktImpact * 14);
        ctx.rotate(-wktImpact * 4);
        ctx.fillRect(-3, -1, 6, 2);
        ctx.restore();

        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.translate(rightX + 4 + wktImpact * 18, groundY - 20 - wktImpact * 16);
        ctx.rotate(wktImpact * 4);
        ctx.fillRect(-3, -1, 6, 2);
        ctx.restore();
      }

      // Right Boundary LED Glow Bar (for Four / Six)
      if (activeCricketScene === 'four' || activeCricketScene === 'six') {
        ctx.strokeStyle = activeCricketScene === 'six' ? 'rgba(168,85,247,0.55)' : 'rgba(52,211,153,0.65)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(w * 0.96, h * 0.16);
        ctx.lineTo(w * 0.96, h * 0.86);
        ctx.stroke();
      }

      // Animated Cricket Ball Flight Across Wide Banner
      const deliveryProg = clamp01(p / 0.82);
      if (activeCricketScene === 'six') {
        const sx = w * 0.09;
        const sy = h * 0.72;
        const cx = w * 0.5;
        const cy = -h * 0.1;
        const ex = w * 0.95;
        const ey = h * 0.24;
        const bx = (1 - deliveryProg) * (1 - deliveryProg) * sx + 2 * (1 - deliveryProg) * deliveryProg * cx + deliveryProg * deliveryProg * ex;
        const by = (1 - deliveryProg) * (1 - deliveryProg) * sy + 2 * (1 - deliveryProg) * deliveryProg * cy + deliveryProg * deliveryProg * ey;

        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(245,158,11,0.45)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(cx, cy, ex, ey);
        ctx.stroke();
        ctx.restore();

        if (Number.isFinite(bx) && Number.isFinite(by)) {
          ctx.fillStyle = '#fef08a';
          ctx.shadowColor = '#f59e0b';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(bx, by, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
        }
        if (deliveryProg >= 0.88 && !burst1) {
          burst1 = true;
          spawnParticles(ex, ey, 22, ['#f59e0b', '#e879f9', '#ffffff'], 3.2);
        }
      } else if (activeCricketScene === 'four') {
        const sx = w * 0.1;
        const sy = h * 0.74;
        const ex = w * 0.95;
        const ey = h * 0.68;
        const bx = sx + (ex - sx) * Math.pow(deliveryProg, 0.85);
        const by = sy + (ey - sy) * deliveryProg + Math.sin(deliveryProg * Math.PI * 3) * (1 - deliveryProg) * 5;
        if (Number.isFinite(bx) && Number.isFinite(by) && deliveryProg > 0.02) {
          const grad = ctx.createLinearGradient(sx, sy, bx, by);
          grad.addColorStop(0, 'rgba(16,185,129,0)');
          grad.addColorStop(1, 'rgba(52,211,153,0.9)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(bx, by);
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bx, by, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
        if (deliveryProg >= 0.88 && !burst1) {
          burst1 = true;
          spawnParticles(ex, ey, 20, ['#34d399', '#6ee7b7', '#ffffff'], 3);
        }
      } else if (isWkt) {
        const dp = clamp01(p / 0.5);
        const sx = w * 0.1;
        const sy = h * 0.45;
        const bx = sx + (rightX - sx) * dp;
        const by = sy + (groundY - 10 - sy) * dp;
        if (Number.isFinite(bx) && Number.isFinite(by) && dp > 0.02 && p <= 0.58) {
          const grad = ctx.createLinearGradient(sx, sy, bx, by);
          grad.addColorStop(0, 'rgba(239,68,68,0)');
          grad.addColorStop(1, 'rgba(239,68,68,0.9)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(bx, by);
          ctx.stroke();

          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(bx, by, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        if (p >= 0.48 && !burst1) {
          burst1 = true;
          spawnParticles(rightX, groundY - 12, 22, ['#ef4444', '#fbbf24', '#ffffff'], 3.2);
        }
      } else {
        // Gentle live stadium ball pulse along pitch horizon (for Ball / Dot / Run / Extra)
        const sx = leftX + 6;
        const sy = groundY - 8;
        const ex = rightX - 6;
        const ey = groundY - 8;
        const bx = sx + (ex - sx) * deliveryProg;
        const bounce = -Math.abs(Math.sin(deliveryProg * Math.PI * 2)) * 11;
        const by = sy + bounce;
        const trailColor =
          activeCricketScene === 'extra'
            ? 'rgba(251,191,36,0.7)'
            : activeCricketScene === 'run'
              ? 'rgba(56,189,248,0.75)'
              : 'rgba(16,185,129,0.5)';

        if (Number.isFinite(bx) && Number.isFinite(by) && deliveryProg > 0.02) {
          const grad = ctx.createLinearGradient(Math.max(sx, bx - 48), sy, bx, by);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, trailColor);
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(Math.max(sx, bx - 48), sy);
          ctx.lineTo(bx, by);
          ctx.stroke();

          ctx.fillStyle = activeCricketScene === 'extra' ? '#fbbf24' : '#e2e8f0';
          ctx.beginPath();
          ctx.arc(bx, by, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const drawWideFootballScene = (w: number, h: number, elapsed: number, p: number) => {
      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      bgGrad.addColorStop(0, '#040b1c');
      bgGrad.addColorStop(0.5, '#051518');
      bgGrad.addColorStop(1, '#040b1c');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      const padX = w * 0.05;
      const padY = h * 0.12;
      const pitchW = w - padX * 2;
      const pitchH = h - padY * 2;

      // Subtle striped turf horizon across banner
      const stripes = 10;
      const stripeW = pitchW / stripes;
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(6, 95, 70, 0.28)' : 'rgba(4, 120, 87, 0.2)';
        ctx.fillRect(padX + i * stripeW, padY, stripeW + 0.5, pitchH);
      }

      // Pitch outlines & halfway line
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(padX, padY, pitchW, pitchH);
      ctx.beginPath();
      ctx.moveTo(w * 0.5, padY);
      ctx.lineTo(w * 0.5, padY + pitchH);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.5, Math.min(pitchW, pitchH) * 0.24, 0, Math.PI * 2);
      ctx.stroke();

      // Left & Right goal frames
      const goalH = pitchH * 0.45;
      const goalY = padY + (pitchH - goalH) * 0.5;
      ctx.strokeStyle = 'rgba(226,232,240,0.55)';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(padX - 4, goalY, 4, goalH);
      ctx.strokeRect(padX + pitchW, goalY, 4, goalH);

      // Moving Home (Blue) and Away (Teal) player markers near edges
      for (let i = 0; i < 4; i++) {
        const hx = padX + pitchW * (0.12 + i * 0.08) + Math.sin(elapsed * 1.8 + i) * 5;
        const hy = padY + pitchH * (0.2 + i * 0.2) + Math.cos(elapsed * 1.5 + i) * 3;
        ctx.fillStyle = 'rgba(96, 165, 250, 0.75)';
        ctx.beginPath();
        ctx.arc(hx, hy, 2.5, 0, Math.PI * 2);
        ctx.fill();

        const ax = padX + pitchW * (0.88 - i * 0.08) + Math.cos(elapsed * 1.9 + i) * 5;
        const ay = padY + pitchH * (0.8 - i * 0.2) + Math.sin(elapsed * 1.4 + i) * 3;
        ctx.fillStyle = 'rgba(45, 212, 191, 0.75)';
        ctx.beginPath();
        ctx.arc(ax, ay, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      const isGoal = activeFootballScene === 'goal_home' || activeFootballScene === 'goal_away';
      const isHomeSide = activeFootballScene === 'goal_home' || activeFootballScene === 'attack_home';

      if (isGoal) {
        const tp = clamp01(p / 0.72);
        const startX = isHomeSide ? padX + pitchW * 0.62 : padX + pitchW * 0.38;
        const targetX = isHomeSide ? padX + pitchW + 1 : padX - 1;
        const bx = startX + (targetX - startX) * tp;
        const by = h * 0.5 - Math.sin(tp * Math.PI) * 14;
        if (Number.isFinite(bx) && Number.isFinite(by) && tp > 0.02) {
          const grad = ctx.createLinearGradient(startX, h * 0.5, bx, by);
          grad.addColorStop(0, 'rgba(96,165,250,0)');
          grad.addColorStop(1, '#fbbf24');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(startX, h * 0.5);
          ctx.lineTo(bx, by);
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bx, by, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
        if (tp >= 0.88 && !burst1) {
          burst1 = true;
          spawnParticles(targetX, h * 0.5, 22, ['#fbbf24', '#60a5fa', '#34d399', '#ffffff'], 3.2);
        }
      } else if (activeFootballScene === 'yellow_card' || activeFootballScene === 'red_card') {
        const cardColor = activeFootballScene === 'red_card' ? '#ef4444' : '#facc15';
        const bx = w * 0.14;
        ctx.save();
        ctx.translate(bx, h * 0.5);
        ctx.rotate(-0.1 + Math.sin(elapsed * 4) * 0.06);
        ctx.fillStyle = cardColor;
        ctx.fillRect(-6, -9, 12, 18);
        ctx.restore();
      } else {
        // Smooth live ball shuttle across pitch
        const bx = w * 0.5 + Math.sin(elapsed * 2.1) * (pitchW * 0.32);
        const by = h * 0.5 + Math.cos(elapsed * 2.6) * (pitchH * 0.25);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      if (p < 0.1 && !burst2) {
        burst2 = true;
      }
    };

    const loopDur = 2.6;
    const renderFrame = (now: number) => {
      const safeNow = Number.isFinite(now) ? now : performance.now();
      const elapsed = prefersReducedMotion ? 0.5 : Math.max(0, (safeNow - startTime) / 1000);
      const p = prefersReducedMotion ? 0.6 : (elapsed % loopDur) / loopDur;
      if (p < 0.12) {
        burst1 = false;
        burst2 = false;
      }

      const rect = canvas.getBoundingClientRect();
      const rawDpr =
        typeof window.devicePixelRatio === 'number' &&
        Number.isFinite(window.devicePixelRatio) &&
        window.devicePixelRatio > 0
          ? window.devicePixelRatio
          : 1;
      const dpr = Math.min(rawDpr, 2);
      const w = Math.max(260, Number.isFinite(rect.width) && rect.width > 0 ? rect.width : 340);
      const h = Math.max(72, Number.isFinite(rect.height) && rect.height > 0 ? rect.height : 88);

      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      if (isFootball) {
        drawWideFootballScene(w, h, elapsed, p);
      } else {
        drawWideCricketScene(w, h, elapsed, p);
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.05;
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
  }, [isFootball, activeCricketScene, activeFootballScene]);

  const fallbackCallout = isFootball
    ? `${getFootballDisplayTeamName(match.team1, 'Home')} ${match.footballScore1 ?? 0} - ${match.footballScore2 ?? 0} ${getFootballDisplayTeamName(match.team2, 'Away')}`
    : lang === 'bn'
      ? 'Ball'
      : 'Ball';

  return (
    <div
      onClick={onClick}
      title={titleAttr}
      className={cn(
        'relative z-10 w-full h-[84px] sm:h-[90px] rounded-2xl bg-slate-950/95 border overflow-hidden shadow-inner flex flex-col items-center justify-center text-center px-4 select-none shrink-0',
        onClick ? 'cursor-pointer' : 'cursor-default',
        isWicketCallout
          ? 'border-red-500/40 shadow-[0_0_15px_rgba(239,68,68,0.18)]'
          : isFootball
            ? 'border-blue-500/35'
            : 'border-emerald-500/30',
        scoreFlicker && 'brightness-125 transition-all duration-200'
      )}
    >
      {/* Always-on 60fps Video Animation Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      />

      {/* Measured Readability Scrim Behind Centered Event Callout */}
      <div
        className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_center,rgba(2,6,23,0.72)_0%,rgba(2,6,23,0.35)_68%,rgba(2,6,23,0.2)_100%)]"
        aria-hidden="true"
      />

      {/* Centered Callout Text & Subtext (Fixed layout matching screenshot) */}
      <div className="relative z-10 flex flex-col items-center justify-center max-w-full">
        <div
          className={cn(
            'font-black tracking-wide leading-tight truncate max-w-full',
            isWicketCallout
              ? 'text-lg sm:text-xl text-red-400 drop-shadow-[0_0_10px_rgba(239,68,68,0.65)]'
              : isFireCallout
                ? 'text-lg sm:text-xl text-orange-300 drop-shadow-[0_0_8px_rgba(249,115,22,0.5)]'
                : isFootball
                  ? 'text-base sm:text-lg text-sky-300'
                  : 'text-lg sm:text-xl text-emerald-300'
          )}
        >
          {centerTitle || fallbackCallout}
        </div>

        {children ? (
          <div className="mt-1">{children}</div>
        ) : subText && !isUpcoming ? (
          <div
            className={cn(
              'mt-0.5 truncate max-w-full',
              isWicketCallout
                ? 'text-[11px] sm:text-xs font-bold text-emerald-300'
                : 'text-[11px] sm:text-xs font-semibold text-emerald-200/95'
            )}
          >
            {subText}
          </div>
        ) : null}
      </div>
    </div>
  );
};
