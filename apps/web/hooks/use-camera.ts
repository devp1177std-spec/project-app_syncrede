'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

export type CameraFacingMode = 'user' | 'environment';
export type CameraStatus = 'idle' | 'requesting' | 'active' | 'denied' | 'error' | 'unsupported';

interface UseCameraOptions {
  autoStart?: boolean;
  initialFacingMode?: CameraFacingMode;
  maxVideoDurationMs?: number; // default 15000 (15s)
}

export interface CaptureMediaResult {
  blob: Blob;
  dataUrl: string;
  mediaType: 'image' | 'video';
  durationMs?: number;
  thumbnailUrl?: string;
}

export function useCamera({
  autoStart = true,
  initialFacingMode = 'user',
  maxVideoDurationMs = 15000,
}: UseCameraOptions = {}) {
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<CameraFacingMode>(initialFacingMode);
  const [isFlashOn, setIsFlashOn] = useState(false);
  const [isFlashSupported, setIsFlashSupported] = useState(false);
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [isScreenFlashing, setIsScreenFlashing] = useState(false);

  // Video recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const recordingStartTimeRef = useRef<number>(0);
  const resolveRecordingRef = useRef<((val: CaptureMediaResult | null) => void) | null>(null);

  // Stop all active media tracks
  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      audioStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  // Check hardware torch support
  const checkTorchSupport = (stream: MediaStream) => {
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      const capabilities = (videoTrack.getCapabilities?.() as any) || {};
      const hasTorch = Boolean(capabilities.torch);
      setIsFlashSupported(hasTorch);
      return hasTorch;
    }
    setIsFlashSupported(false);
    return false;
  };

  // Start / restart camera stream
  const startCamera = useCallback(
    async (targetFacingMode: CameraFacingMode = facingMode) => {
      if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('unsupported');
        setErrorMessage('Camera access is not supported by your browser.');
        return;
      }

      stopTracks();
      setStatus('requesting');
      setErrorMessage(null);

      try {
        const constraints: MediaStreamConstraints = {
          video: {
            facingMode: { ideal: targetFacingMode },
            width: { ideal: 1080 },
            height: { ideal: 1920 },
          },
          audio: false,
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch {
            // play may be aborted if component unmounts
          }
        }

        checkTorchSupport(stream);
        setStatus('active');
        setFacingMode(targetFacingMode);
      } catch (err: any) {
        console.warn('Camera stream request failed:', err);
        stopTracks();

        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          setStatus('denied');
          setErrorMessage('Camera permission was denied. Please allow camera access in your browser settings.');
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          setStatus('unsupported');
          setErrorMessage('No camera device was found on this system.');
        } else {
          setStatus('error');
          setErrorMessage(err.message || 'Unable to access camera.');
        }
      }
    },
    [facingMode, stopTracks],
  );

  // Toggle front vs rear camera
  const toggleFacingMode = useCallback(async () => {
    const nextMode: CameraFacingMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    await startCamera(nextMode);
  }, [facingMode, startCamera]);

  // Toggle flash
  const toggleFlash = useCallback(async () => {
    const nextState = !isFlashOn;
    setIsFlashOn(nextState);

    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (videoTrack && isFlashSupported) {
      try {
        await videoTrack.applyConstraints({
          advanced: [{ torch: nextState } as any],
        });
      } catch (e) {
        console.warn('Could not toggle hardware torch:', e);
      }
    }
  }, [isFlashOn, isFlashSupported]);

  // Toggle sound
  const toggleSound = useCallback(() => {
    setIsSoundEnabled((prev) => !prev);
  }, []);

  // Shutter click sound effect
  const playShutterSound = useCallback(() => {
    if (!isSoundEnabled || typeof window === 'undefined') return;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.08);

      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.09);
    } catch {
      // AudioContext autoplay policy
    }
  }, [isSoundEnabled]);

  // Capture still photo frame to Blob and DataURL
  const captureFrame = useCallback(async (): Promise<CaptureMediaResult | null> => {
    setIsScreenFlashing(true);
    setTimeout(() => setIsScreenFlashing(false), 200);

    playShutterSound();

    const video = videoRef.current;
    const canvas = document.createElement('canvas');

    if (video && status === 'active' && video.videoWidth > 0 && video.videoHeight > 0) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      if (facingMode === 'user') {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      return new Promise((resolve) => {
        canvas.toBlob(
          (blob) => {
            if (blob) {
              const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
              resolve({
                blob,
                dataUrl,
                mediaType: 'image',
              });
            } else {
              resolve(null);
            }
          },
          'image/jpeg',
          0.95,
        );
      });
    }

    // Fallback gradient frame
    return new Promise((resolve) => {
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);
      const gradient = ctx.createLinearGradient(0, 0, 0, 1920);
      gradient.addColorStop(0, '#1c1c1e');
      gradient.addColorStop(1, '#000000');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (blob) {
            const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
            resolve({
              blob,
              dataUrl,
              mediaType: 'image',
            });
          } else {
            resolve(null);
          }
        },
        'image/jpeg',
        0.95,
      );
    });
  }, [facingMode, playShutterSound, status]);

  // Video recording: Start recording
  const startRecording = useCallback(async (): Promise<boolean> => {
    if (!streamRef.current || status !== 'active' || isRecording) {
      return false;
    }

    try {
      // 1. Request microphone audio track
      let combinedStream = streamRef.current;
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioStreamRef.current = audioStream;
        combinedStream = new MediaStream([
          ...streamRef.current.getVideoTracks(),
          ...audioStream.getAudioTracks(),
        ]);
      } catch (audioErr) {
        console.warn('Microphone access denied or unavailable, recording video without sound:', audioErr);
      }

      // 2. Select supported MIME codec
      const mimeCandidates = [
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const selectedMime =
        mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) ||
        'video/webm';

      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(combinedStream, {
        mimeType: selectedMime,
        videoBitsPerSecond: 2500000, // 2.5 Mbps crisp mobile quality
      });

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200); // 200ms timeslices

      setIsRecording(true);
      setRecordingDurationMs(0);
      recordingStartTimeRef.current = Date.now();

      // Timer loop
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        const elapsed = Date.now() - recordingStartTimeRef.current;
        setRecordingDurationMs(elapsed);
        if (elapsed >= maxVideoDurationMs) {
          stopRecording();
        }
      }, 100);

      return true;
    } catch (err: any) {
      console.error('Failed to start MediaRecorder:', err);
      setIsRecording(false);
      return false;
    }
  }, [isRecording, maxVideoDurationMs, status]);

  // Video recording: Stop recording and compile Blob
  const stopRecording = useCallback((): Promise<CaptureMediaResult | null> => {
    return new Promise((resolve) => {
      if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') {
        setIsRecording(false);
        resolve(null);
        return;
      }

      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }

      const elapsedDuration = Date.now() - recordingStartTimeRef.current;
      resolveRecordingRef.current = resolve;

      mediaRecorderRef.current.onstop = () => {
        setIsRecording(false);
        const mime = mediaRecorderRef.current?.mimeType || 'video/mp4';
        const videoBlob = new Blob(recordedChunksRef.current, { type: mime });
        const dataUrl = URL.createObjectURL(videoBlob);

        // Stop audio tracks after recording finishes
        if (audioStreamRef.current) {
          audioStreamRef.current.getTracks().forEach((t) => t.stop());
          audioStreamRef.current = null;
        }

        if (resolveRecordingRef.current) {
          resolveRecordingRef.current({
            blob: videoBlob,
            dataUrl,
            mediaType: 'video',
            durationMs: elapsedDuration,
          });
          resolveRecordingRef.current = null;
        }
      };

      try {
        mediaRecorderRef.current.stop();
      } catch (err) {
        console.warn('Error stopping MediaRecorder:', err);
        setIsRecording(false);
        resolve(null);
      }
    });
  }, []);

  // Helper: Extract first frame from video to generate a thumbnail
  const extractVideoThumbnail = useCallback((videoSrc: string): Promise<string | null> => {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.src = videoSrc;
      video.muted = true;
      video.playsInline = true;

      video.onloadeddata = () => {
        video.currentTime = Math.min(0.2, video.duration || 0);
      };

      video.onseeked = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth || 720;
          canvas.height = video.videoHeight || 1280;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const thumb = canvas.toDataURL('image/jpeg', 0.85);
          resolve(thumb);
        } catch {
          resolve(null);
        }
      };

      video.onerror = () => resolve(null);
    });
  }, []);

  // Lifecycle autoStart
  useEffect(() => {
    if (autoStart) {
      startCamera(initialFacingMode);
    }
    return () => {
      stopTracks();
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
    };
  }, [autoStart, initialFacingMode, startCamera, stopTracks]);

  return {
    status,
    errorMessage,
    facingMode,
    isFlashOn,
    isFlashSupported,
    isSoundEnabled,
    isScreenFlashing,
    isRecording,
    recordingDurationMs,
    maxVideoDurationMs,
    videoRef,
    startCamera,
    stopTracks,
    toggleFacingMode,
    toggleFlash,
    toggleSound,
    captureFrame,
    startRecording,
    stopRecording,
    extractVideoThumbnail,
  };
}
