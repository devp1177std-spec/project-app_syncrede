'use client';

import { useEffect, useRef } from 'react';

type RingtoneMode = 'none' | 'incoming' | 'outgoing';

/**
 * Lightweight Web Audio API ringtone synthesizer with graceful autoplay handling.
 * Avoids external audio file dependencies and cleans up cleanly on unmount.
 */
export function useCallRingtone(mode: RingtoneMode) {
  const ctxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const stop = () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(0);
        } catch {
          // ignore
        }
      }
    };

    if (mode === 'none' || typeof window === 'undefined') {
      stop();
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtx) {
      return;
    }

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
      ctxRef.current = ctx;
    } catch {
      return;
    }

    const playTone = (freqA: number, freqB: number, durationSec: number, gainPeak: number) => {
      if (!ctx || ctx.state === 'closed') return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const gain = ctx.createGain();

      oscA.type = 'sine';
      oscB.type = 'sine';
      oscA.frequency.setValueAtTime(freqA, now);
      oscB.frequency.setValueAtTime(freqB, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.04);
      gain.gain.setValueAtTime(gainPeak, now + Math.max(0.08, durationSec - 0.08));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(ctx.destination);

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + durationSec + 0.02);
      oscB.stop(now + durationSec + 0.02);
    };

    if (mode === 'incoming') {
      const triggerIncoming = () => {
        playTone(440, 554.37, 0.55, 0.06);
        setTimeout(() => playTone(523.25, 659.25, 0.55, 0.05), 620);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate([250, 150, 250]);
          } catch {
            // ignore
          }
        }
      };
      triggerIncoming();
      timerRef.current = setInterval(triggerIncoming, 2800);
    } else if (mode === 'outgoing') {
      const triggerOutgoing = () => {
        playTone(440, 480, 1.1, 0.035);
      };
      triggerOutgoing();
      timerRef.current = setInterval(triggerOutgoing, 3200);
    }

    return stop;
  }, [mode]);
}
