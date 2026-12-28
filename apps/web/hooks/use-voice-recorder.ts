'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_VOICE_DURATION_MS } from '@/lib/chat-media';

export type VoiceRecorderStatus = 'idle' | 'recording' | 'preview' | 'error';

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported?.(mime)) return mime;
  }
  return 'audio/webm';
}

function extensionForMime(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4') return 'm4a';
  if (base === 'audio/ogg') return 'ogg';
  if (base === 'audio/wav') return 'wav';
  return 'webm';
}

export function useVoiceRecorder() {
  const [status, setStatus] = useState<VoiceRecorderStatus>('idle');
  const [durationMs, setDurationMs] = useState(0);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('audio/webm');
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startTimeRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const waveformSamplesRef = useRef<number[]>([]);
  const cancelledRef = useRef(false);

  const cleanupStream = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  const reset = useCallback(() => {
    cancelledRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    cleanupStream();
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }
    chunksRef.current = [];
    waveformSamplesRef.current = [];
    setAudioBlob(null);
    setAudioUrl(null);
    setDurationMs(0);
    setWaveform([]);
    setError(null);
    setStatus('idle');
  }, [audioUrl, cleanupStream]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  const startRecording = useCallback(async () => {
    setError(null);
    cancelledRef.current = false;
    chunksRef.current = [];
    waveformSamplesRef.current = [];
    setWaveform([]);
    setDurationMs(0);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Microphone recording is not supported in this browser.');
      setStatus('error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const chosenMime = pickSupportedAudioMime();
      setMimeType(chosenMime);

      const recorder = new MediaRecorder(stream, { mimeType: chosenMime });
      mediaRecorderRef.current = recorder;

      // Best-effort live waveform sampling
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
        }
      } catch {
        // Fallback waveform if AudioContext blocked
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const elapsed = Date.now() - startTimeRef.current;
        cleanupStream();
        if (cancelledRef.current) {
          return;
        }
        const blob = new Blob(chunksRef.current, { type: chosenMime.split(';')[0] });
        if (blob.size === 0) {
          setError('Recording was empty. Please try again.');
          setStatus('error');
          return;
        }
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setAudioUrl(url);
        setDurationMs(Math.max(500, elapsed));

        // Downsample waveform to ~28 bars
        const raw = waveformSamplesRef.current;
        const bars = 28;
        const normalized: number[] = [];
        if (raw.length > 0) {
          for (let i = 0; i < bars; i++) {
            const start = Math.floor((i * raw.length) / bars);
            const end = Math.max(start + 1, Math.floor(((i + 1) * raw.length) / bars));
            let sum = 0;
            for (let j = start; j < end && j < raw.length; j++) sum += raw[j];
            normalized.push(Number(Math.min(1, Math.max(0.12, sum / (end - start))).toFixed(2)));
          }
        } else {
          for (let i = 0; i < bars; i++) {
            normalized.push(Number((0.2 + Math.abs(Math.sin(i * 0.7)) * 0.65).toFixed(2)));
          }
        }
        setWaveform(normalized);
        setStatus('preview');
      };

      startTimeRef.current = Date.now();
      recorder.start(250);
      setStatus('recording');

      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startTimeRef.current;
        setDurationMs(elapsed);

        if (analyserRef.current) {
          const data = new Uint8Array(analyserRef.current.frequencyBinCount);
          analyserRef.current.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / Math.max(data.length, 1);
          const amp = Math.min(1, Math.max(0.1, avg / 160));
          waveformSamplesRef.current.push(amp);
          setWaveform((prev) => [...prev.slice(-27), amp]);
        } else {
          const amp = Number((0.2 + Math.random() * 0.55).toFixed(2));
          waveformSamplesRef.current.push(amp);
          setWaveform((prev) => [...prev.slice(-27), amp]);
        }

        if (elapsed >= MAX_VOICE_DURATION_MS) {
          recorder.stop();
        }
      }, 160);
    } catch (err: any) {
      cleanupStream();
      setError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission denied. Please allow microphone access.'
          : err?.message || 'Unable to start recording.',
      );
      setStatus('error');
    }
  }, [cleanupStream]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      cleanupStream();
    };
  }, [cleanupStream]);

  const fileName = `voice-message-${Date.now()}.${extensionForMime(mimeType)}`;

  return {
    status,
    durationMs,
    waveform,
    audioBlob,
    audioUrl,
    mimeType: mimeType.split(';')[0],
    fileName,
    error,
    startRecording,
    stopRecording,
    cancelRecording: reset,
    reset,
  };
}
