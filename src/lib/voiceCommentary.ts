// Web Audio + Web Speech Commentary + Browser Notification utilities for .score

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playMatchChime(kind: 'four' | 'six' | 'wicket' | 'goal' | 'milestone' | 'run'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const playNote = (freq: number, startOffset: number, duration: number, type: OscillatorType = 'triangle', gainPeak = 0.08) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'six' || kind === 'goal') {
      playNote(523.25, 0, 0.14, 'triangle', 0.09);
      playNote(659.25, 0.09, 0.14, 'triangle', 0.09);
      playNote(783.99, 0.18, 0.22, 'triangle', 0.1);
      playNote(1046.5, 0.28, 0.3, 'sine', 0.09);
    } else if (kind === 'four' || kind === 'milestone') {
      playNote(587.33, 0, 0.12, 'triangle', 0.08);
      playNote(880.0, 0.1, 0.22, 'sine', 0.08);
    } else if (kind === 'wicket') {
      playNote(392.0, 0, 0.14, 'sawtooth', 0.06);
      playNote(293.66, 0.13, 0.24, 'sawtooth', 0.05);
    } else {
      playNote(660, 0, 0.07, 'sine', 0.03);
    }
  } catch {
    // Audio playback ignored when blocked by browser autoplay policy
  }
}

export function speakCommentary(text: string, lang: 'bn' | 'en' = 'en'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices();
    if (lang === 'bn') {
      const bnVoice = voices.find((v) => v.lang.toLowerCase().startsWith('bn'));
      if (bnVoice) {
        utter.voice = bnVoice;
        utter.lang = bnVoice.lang;
      } else {
        utter.lang = 'en-US';
      }
    } else {
      const enVoice = voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      if (enVoice) utter.voice = enVoice;
      utter.lang = enVoice?.lang || 'en-US';
    }
    utter.rate = 1.05;
    utter.pitch = 1.0;
    utter.volume = 0.9;
    synth.speak(utter);
  } catch {
    // Ignore speech synthesis errors
  }
}

export async function requestMatchNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'default';
  }
}

export function sendMatchNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, silent: true });
  } catch {
    // Ignore notification restrictions
  }
}

export function announceCricketBallEvent(opts: {
  runs: number;
  isWicket: boolean;
  wicketType?: string;
  isExtra?: boolean;
  extraLabel?: string;
  score: number;
  wickets: number;
  battingTeam: string;
  lang: 'bn' | 'en';
  voiceEnabled: boolean;
  soundEnabled: boolean;
  notificationsEnabled: boolean;
}): void {
  const {
    runs,
    isWicket,
    wicketType,
    isExtra,
    extraLabel,
    score,
    wickets,
    battingTeam,
    lang,
    voiceEnabled,
    soundEnabled,
    notificationsEnabled
  } = opts;

  const isFour = !isWicket && !isExtra && runs === 4;
  const isSix = !isWicket && !isExtra && runs === 6;

  if (soundEnabled) {
    if (isWicket) playMatchChime('wicket');
    else if (isSix) playMatchChime('six');
    else if (isFour) playMatchChime('four');
    else if (runs > 0) playMatchChime('run');
  }

  let commentaryText = '';
  if (lang === 'bn') {
    if (isWicket) {
      commentaryText = `আউট! ${wicketType || 'উইকেট'}। স্কোর ${score} রান, ${wickets} উইকেট।`;
    } else if (isSix) {
      commentaryText = `বিশাল ছক্কা! ৬ রান। ${battingTeam} ${score} রানে ${wickets} উইকেট।`;
    } else if (isFour) {
      commentaryText = `দারুণ চার! ৪ রান। স্কোর ${score}।`;
    } else if (isExtra) {
      commentaryText = `${extraLabel || 'অতিরিক্ত'} ${runs} রান।`;
    } else if (runs === 0) {
      commentaryText = `ডট বল।`;
    } else {
      commentaryText = `${runs} রান।`;
    }
  } else {
    if (isWicket) {
      commentaryText = `Wicket! ${wicketType || 'Out'}. ${battingTeam} moves to ${score} for ${wickets}.`;
    } else if (isSix) {
      commentaryText = `Maximum! Six runs! ${battingTeam} ${score} for ${wickets}.`;
    } else if (isFour) {
      commentaryText = `Four runs! Crisp boundary. Score ${score} for ${wickets}.`;
    } else if (isExtra) {
      commentaryText = `${extraLabel || 'Extra'}, ${runs} runs.`;
    } else if (runs === 0) {
      commentaryText = `Dot ball.`;
    } else {
      commentaryText = `${runs} ${runs === 1 ? 'run' : 'runs'}.`;
    }
  }

  if (voiceEnabled && commentaryText) {
    speakCommentary(commentaryText, lang);
  }

  if (notificationsEnabled && (isWicket || isSix || isFour)) {
    sendMatchNotification(
      `${battingTeam} ${score}/${wickets}`,
      commentaryText
    );
  }
}
