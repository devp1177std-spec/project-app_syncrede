'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

export type CameraFacingMode = 'user' | 'environment';
export type CameraStatus = 'idle' | 'requesting' | 'active' | 'denied' | 'error' | 'unsupported';

interface UseCameraOptions {
  autoStart?: boolean;
  initialFacingMode?: CameraFacingMode;
  maxVideoDurationMs?: number;
  onAutoStop?: (result: CaptureMediaResult) => void;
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
  onAutoStop,
}: UseCameraOptions = {}) {
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<CameraFacingMode>(initialFacingMode);
  const [isFlashOn, setIsFlashOn] = useState(false);
  const [isFlashSupported, setIsFlashSupported] = useState(false);
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [isScreenFlashing, setIsScreenFlashing] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const facingModeRef = useRef<CameraFacingMode>(initialFacingMode);
  const isMountedRef = useRef(true);
  const cameraRequestIdRef = useRef(0);
  const pendingStreamPromiseRef = useRef<Promise<void> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingStartTimeRef = useRef<number>(0);
  const resolveRecordingRef = useRef<((val: CaptureMediaResult | null) => void) | null>(null);
  const maxDurationRef = useRef<number>(maxVideoDurationMs);
  const onAutoStopRef = useRef(onAutoStop);

  useEffect(() => {
    maxDurationRef.current = maxVideoDurationMs;
  }, [maxVideoDurationMs]);

  useEffect(() => {
    onAutoStopRef.current = onAutoStop;
  }, [onAutoStop]);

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

  const checkTorchSupport = (stream: MediaStream) => {
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      const capabilities = (videoTrack.getCapabilities?.() as Record<string, unknown>) || {};
      const hasTorch = Boolean(capabilities.torch);
      setIsFlashSupported(hasTorch);
      return hasTorch;
    }
    setIsFlashSupported(false);
    return false;
  };

  const startCamera = useCallback(
    async (targetFacingMode: CameraFacingMode = facingModeRef.current) => {
      if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('unsupported');
        setErrorMessage('Camera access is not supported by your browser.');
        return;
      }

      const requestId = ++cameraRequestIdRef.current;

      // Wait for any in-flight getUserMedia request to settle so hardware isn't locked concurrently
      if (pendingStreamPromiseRef.current) {
        try {
          await pendingStreamPromiseRef.current;
        } catch {
          // ignore
        }
      }

      if (!isMountedRef.current || requestId !== cameraRequestIdRef.current) {
        return;
      }

      stopTracks();
      setStatus('requesting');
      setErrorMessage(null);

      const requestPromise = (async () => {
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

          if (!isMountedRef.current || requestId !== cameraRequestIdRef.current) {
            stream.getTracks().forEach((track) => {
              try {
                track.stop();
              } catch {
                // ignore
              }
            });
            return;
          }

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
          facingModeRef.current = targetFacingMode;
          setFacingMode(targetFacingMode);
          setStatus('active');
        } catch (err: any) {
          if (!isMountedRef.current || requestId !== cameraRequestIdRef.current) {
            return;
          }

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
      })();

      pendingStreamPromiseRef.current = requestPromise;
      try {
        await requestPromise;
      } finally {
        if (pendingStreamPromiseRef.current === requestPromise) {
          pendingStreamPromiseRef.current = null;
        }
      }
    },
    [stopTracks],
  );

  const toggleFacingMode = useCallback(async () => {
    const nextMode: CameraFacingMode = facingModeRef.current === 'user' ? 'environment' : 'user';
    facingModeRef.current = nextMode;
    setFacingMode(nextMode);
    await startCamera(nextMode);
  }, [startCamera]);

  const toggleFlash = useCallback(async () => {
    const nextState = !isFlashOn;
    setIsFlashOn(nextState);

    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (videoTrack && isFlashSupported) {
      try {
        await videoTrack.applyConstraints({
          advanced: [{ torch: nextState } as MediaTrackConstraintSet],
        });
      } catch (e) {
        console.warn('Could not toggle hardware torch:', e);
      }
    }
  }, [isFlashOn, isFlashSupported]);

  const toggleSound = useCallback(() => {
    setIsSoundEnabled((prev) => !prev);
  }, []);

  const playShutterSound = useCallback(() => {
    if (!isSoundEnabled || typeof window === 'undefined') return;

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

  const captureFrame = useCallback(
    async (cropAspect: 'full' | 'square' = 'full'): Promise<CaptureMediaResult | null> => {
      setIsScreenFlashing(true);
      setTimeout(() => setIsScreenFlashing(false), 200);

      playShutterSound();

      const video = videoRef.current;
      const canvas = document.createElement('canvas');

      if (video && status === 'active' && video.videoWidth > 0 && video.videoHeight > 0) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;

        if (cropAspect === 'square') {
          const size = Math.min(vw, vh);
          const sx = (vw - size) / 2;
          const sy = (vh - size) / 2;
          canvas.width = 1080;
          canvas.height = 1080;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;

          if (facingMode === 'user') {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }

          ctx.drawImage(video, sx, sy, size, size, 0, 0, canvas.width, canvas.height);
        } else {
          canvas.width = vw;
          canvas.height = vh;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;

          if (facingMode === 'user') {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }

          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        }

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

      // Fallback viewfinder frame when camera hardware is unavailable
      return new Promise((resolve) => {
        canvas.width = 1080;
        canvas.height = cropAspect === 'square' ? 1080 : 1920;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
        gradient.addColorStop(0, '#4b5868');
        gradient.addColorStop(1, '#181d24');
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
    },
    [facingMode, playShutterSound, status],
  );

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
        const rawMime = mediaRecorderRef.current?.mimeType || 'video/mp4';
        const baseMime = rawMime.split(';')[0]?.trim().toLowerCase() || 'video/mp4';
        const mime = baseMime === 'video/x-matroska' ? 'video/webm' : baseMime;
        const videoBlob = new Blob(recordedChunksRef.current, { type: mime });
        const dataUrl = URL.createObjectURL(videoBlob);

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

  const startRecording = useCallback(
    async (overrideMaxDurationMs?: number): Promise<boolean> => {
      if (!streamRef.current || status !== 'active' || isRecording) {
        return false;
      }

      const activeMaxMs = overrideMaxDurationMs ?? maxDurationRef.current;

      try {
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
          videoBitsPerSecond: 2500000,
        });

        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            recordedChunksRef.current.push(event.data);
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start(200);

        setIsRecording(true);
        setRecordingDurationMs(0);
        recordingStartTimeRef.current = Date.now();

        if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = setInterval(() => {
          const elapsed = Date.now() - recordingStartTimeRef.current;
          setRecordingDurationMs(elapsed);
          if (elapsed >= activeMaxMs) {
            stopRecording().then((result) => {
              if (result) {
                onAutoStopRef.current?.(result);
              }
            });
          }
        }, 100);

        return true;
      } catch (err) {
        console.error('Failed to start MediaRecorder:', err);
        setIsRecording(false);
        return false;
      }
    },
    [isRecording, status, stopRecording],
  );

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

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (video && stream && status === 'active' && video.srcObject !== stream) {
      video.srcObject = stream;
      video.play().catch(() => {});
    }
  });

  useEffect(() => {
    isMountedRef.current = true;
    if (autoStart) {
      startCamera(initialFacingMode);
    }
    return () => {
      isMountedRef.current = false;
      cameraRequestIdRef.current += 1;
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
