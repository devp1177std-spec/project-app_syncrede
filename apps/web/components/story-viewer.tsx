'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Heart,
  Send,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Share2,
  AlertCircle,
  Home,
  Check,
  MapPin,
  Sparkles,
} from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { ToastBanner } from '@/components/ui/toast-banner';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { UserAvatar } from '@/components/ui/user-avatar';
import { resolveMediaUrl } from '@/lib/media-url';
import {
  USER_STORIES,
  UserStoryGroup,
  StoryItem,
} from '@/lib/stories-data';
import { api } from '@/lib/api-client';

interface StoryViewerProps {
  initialUsername?: string;
  initialStoryId?: string;
  onClose?: () => void;
}

interface FloatingReaction {
  id: string;
  emoji: string;
  leftPercent: number;
}

const QUICK_REACTIONS = ['❤️', '🔥', '😂', '😮', '👏', '😍'];

function formatTimeAgo(dateString?: string): string {
  if (!dateString) return 'Just now';
  const date = new Date(dateString);
  const now = new Date();
  const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
}

export function StoryViewer({
  initialUsername,
  initialStoryId,
  onClose,
}: StoryViewerProps) {
  const router = useRouter();

  // Active story groups state (defaults to mock USER_STORIES, enriched via API)
  const [storyGroups, setStoryGroups] = useState<UserStoryGroup[]>(USER_STORIES);

  // Find initial user index
  const initialIndex = initialUsername
    ? USER_STORIES.findIndex(
        (u) => u.username.toLowerCase() === initialUsername.toLowerCase().trim()
      )
    : 0;

  // Track if user was explicitly not found (checked against both mock & backend API)
  const [isInvalidUser, setIsInvalidUser] = useState(
    Boolean(initialUsername && initialIndex === -1)
  );

  // Active state
  const [currentUserIndex, setCurrentUserIndex] = useState(
    initialIndex !== -1 ? initialIndex : 0
  );
  const [currentStoryIndex, setCurrentStoryIndex] = useState(() => {
    if (initialStoryId && initialIndex !== -1) {
      const userGroup = USER_STORIES[initialIndex];
      const storyIdx = userGroup.stories.findIndex((s) => s.id === initialStoryId);
      return storyIdx !== -1 ? storyIdx : 0;
    }
    return 0;
  });

  const [progress, setProgress] = useState(0); // 0 to 100
  const [isPaused, setIsPaused] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [mediaLoading, setMediaLoading] = useState(true);
  const [mediaError, setMediaError] = useState(false);
  const [likedStories, setLikedStories] = useState<Record<string, boolean>>({});
  const [replyText, setReplyText] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [isVotingPoll, setIsVotingPoll] = useState(false);
  const hasInAppHistoryRef = useRef(false);

  // Check navigation history
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const isInternalReferrer = Boolean(
        document.referrer && document.referrer.includes(window.location.host)
      );
      const navEntry = window.performance?.getEntriesByType?.('navigation')?.[0] as
        | PerformanceNavigationTiming
        | undefined;
      const initialUrl = navEntry?.name || '';
      const startedOutsideStories =
        Boolean(initialUrl) && !initialUrl.includes('/stories');

      if (isInternalReferrer || startedOutsideStories) {
        hasInAppHistoryRef.current = true;
      }
    }
  }, []);

  // Fetch live stories from backend API and combine with fallback mock groups
  useEffect(() => {
    let isCancelled = false;

    async function loadStories() {
      try {
        const feedRes = await api.stories.getFeed();
        let apiGroups: UserStoryGroup[] = [];

        if (feedRes.success && feedRes.data && feedRes.data.length > 0) {
          apiGroups = feedRes.data.map((g) => ({
            id: g.id,
            username: g.username,
            displayName: g.displayName,
            avatarUrl: g.avatarUrl || '',
            isVerified: g.isVerified,
            image: g.image || g.stories[0]?.mediaUrl || g.avatarUrl || '',
            hasUnseen: g.hasUnseen,
            stories: g.stories.map((s) => ({
              id: s.id,
              mediaUrl: s.mediaUrl || '',
              mediaType: (s.mediaType.toLowerCase() as 'image' | 'video') || 'image',
              duration: s.duration || 5000,
              timestamp: formatTimeAgo(s.createdAt),
              caption: s.caption || undefined,
              location: s.location || undefined,
              linkText: s.linkText || undefined,
              linkUrl: s.linkUrl || undefined,
              textOverlays: s.textOverlays as any[],
              stickers: s.stickers as any[],
              audio: s.audio,
              background: s.background,
              poll: s.poll,
            })),
          }));
        }

        // Check if initialUsername was requested and fetch user group directly if not in feed
        if (initialUsername) {
          const matchInApi = apiGroups.find(
            (g) => g.username.toLowerCase() === initialUsername.toLowerCase().trim()
          );
          if (!matchInApi) {
            try {
              const userRes = await api.stories.getByUsername(initialUsername);
              if (userRes.success && userRes.data && userRes.data.stories.length > 0) {
                const uGroup = userRes.data;
                const mappedGroup: UserStoryGroup = {
                  id: uGroup.id,
                  username: uGroup.username,
                  displayName: uGroup.displayName,
                  avatarUrl: uGroup.avatarUrl || '',
                  isVerified: uGroup.isVerified,
                  image: uGroup.image || uGroup.stories[0]?.mediaUrl || uGroup.avatarUrl || '',
                  hasUnseen: uGroup.hasUnseen,
                  stories: uGroup.stories.map((s) => ({
                    id: s.id,
                    mediaUrl: s.mediaUrl || '',
                    mediaType: (s.mediaType.toLowerCase() as 'image' | 'video') || 'image',
                    duration: s.duration || 5000,
                    timestamp: formatTimeAgo(s.createdAt),
                    caption: s.caption || undefined,
                    location: s.location || undefined,
                    linkText: s.linkText || undefined,
                    linkUrl: s.linkUrl || undefined,
                    textOverlays: s.textOverlays as any[],
                    stickers: s.stickers as any[],
                    audio: s.audio,
                    background: s.background,
                    poll: s.poll,
                  })),
                };
                apiGroups.unshift(mappedGroup);
              }
            } catch {
              // Ignore single user fetch error
            }
          }
        }

        if (isCancelled) return;

        if (apiGroups.length > 0) {
          const combined = [
            ...apiGroups,
            ...USER_STORIES.filter(
              (m) => !apiGroups.some((a) => a.username.toLowerCase() === m.username.toLowerCase())
            ),
          ];
          setStoryGroups(combined);

          if (initialUsername) {
            const idx = combined.findIndex(
              (g) => g.username.toLowerCase() === initialUsername.toLowerCase().trim()
            );
            if (idx !== -1) {
              setCurrentUserIndex(idx);
              setIsInvalidUser(false);
              if (initialStoryId) {
                const sIdx = combined[idx].stories.findIndex((s) => s.id === initialStoryId);
                if (sIdx !== -1) setCurrentStoryIndex(sIdx);
              }
            } else {
              setIsInvalidUser(true);
            }
          }
        } else if (initialUsername) {
          const idx = USER_STORIES.findIndex(
            (g) => g.username.toLowerCase() === initialUsername.toLowerCase().trim()
          );
          if (idx === -1) {
            setIsInvalidUser(true);
          } else {
            setCurrentUserIndex(idx);
            setIsInvalidUser(false);
          }
        }
      } catch (err) {
        console.warn('Failed to load stories feed from API, falling back to mock data:', err);
      }
    }

    loadStories();

    return () => {
      isCancelled = true;
    };
  }, [initialUsername, initialStoryId]);

  // Refs for timers & touch & media
  const animFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);
  const holdTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const currentUserGroup: UserStoryGroup | undefined = storyGroups[currentUserIndex];
  const currentStory: StoryItem | undefined = currentUserGroup?.stories[currentStoryIndex];
  const storyDuration = currentStory?.duration || 5000;
  const isCurrentLiked = currentStory ? !!likedStories[currentStory.id] : false;

  // Immediate completion of loading for text-only stories without media
  useEffect(() => {
    if (!currentStory?.mediaUrl) {
      setMediaLoading(false);
      setMediaError(false);
    }
  }, [currentStory?.id, currentStory?.mediaUrl]);

  const showToast = useCallback((msg: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastMessage(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 2200);
  }, []);

  const handleClose = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (onClose) {
      onClose();
    } else {
      router.push('/');
    }
  }, [onClose, router]);

  const handleBack = useCallback(
    (e?: React.MouseEvent | React.TouchEvent) => {
      if (e) {
        e.stopPropagation();
      }
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      if (onClose) {
        onClose();
        return;
      }
      if (hasInAppHistoryRef.current && typeof window !== 'undefined' && window.history.length > 1) {
        router.back();
        setTimeout(() => {
          if (
            typeof window !== 'undefined' &&
            window.location.pathname.startsWith('/stories')
          ) {
            router.push('/');
          }
        }, 300);
      } else {
        router.push('/');
      }
    },
    [onClose, router]
  );

  // Advance to next story / next user
  const handleNextStory = useCallback(() => {
    if (!currentUserGroup) return;

    if (currentStoryIndex < currentUserGroup.stories.length - 1) {
      // Advance to next story in current user group
      setCurrentStoryIndex((prev) => prev + 1);
      setProgress(0);
      progressRef.current = 0;
      setMediaLoading(true);
      setMediaError(false);
    } else {
      // Current user's stories are finished
      if (currentUserIndex < storyGroups.length - 1) {
        // Go to next user's first story
        const nextUser = storyGroups[currentUserIndex + 1];
        setCurrentUserIndex((prev) => prev + 1);
        setCurrentStoryIndex(0);
        setProgress(0);
        progressRef.current = 0;
        setMediaLoading(true);
        setMediaError(false);
        window.history.replaceState(null, '', `/stories/${nextUser.username}`);
      } else {
        // Finished all stories from all users -> return to feed
        handleClose();
      }
    }
  }, [currentUserGroup, currentStoryIndex, currentUserIndex, storyGroups, handleClose]);

  // Navigate to previous story / previous user
  const handlePrevStory = useCallback(() => {
    if (progressRef.current > 20) {
      setProgress(0);
      progressRef.current = 0;
      if (videoRef.current) {
        videoRef.current.currentTime = 0;
      }
      return;
    }

    if (currentStoryIndex > 0) {
      setCurrentStoryIndex((prev) => prev - 1);
      setProgress(0);
      progressRef.current = 0;
      setMediaLoading(true);
      setMediaError(false);
    } else {
      if (currentUserIndex > 0) {
        const prevUser = storyGroups[currentUserIndex - 1];
        setCurrentUserIndex((prev) => prev - 1);
        setCurrentStoryIndex(prevUser.stories.length - 1);
        setProgress(0);
        progressRef.current = 0;
        setMediaLoading(true);
        setMediaError(false);
        window.history.replaceState(null, '', `/stories/${prevUser.username}`);
      } else {
        setProgress(0);
        progressRef.current = 0;
        if (videoRef.current) {
          videoRef.current.currentTime = 0;
        }
      }
    }
  }, [currentStoryIndex, currentUserIndex, storyGroups]);

  // Direct next/prev user buttons (desktop side chevrons / gestures)
  const handleNextUser = useCallback(() => {
    if (currentUserIndex < storyGroups.length - 1) {
      const nextUser = storyGroups[currentUserIndex + 1];
      setCurrentUserIndex((prev) => prev + 1);
      setCurrentStoryIndex(0);
      setProgress(0);
      progressRef.current = 0;
      setMediaLoading(true);
      setMediaError(false);
      window.history.replaceState(null, '', `/stories/${nextUser.username}`);
    } else {
      handleClose();
    }
  }, [currentUserIndex, storyGroups, handleClose]);

  const handlePrevUser = useCallback(() => {
    if (currentUserIndex > 0) {
      const prevUser = storyGroups[currentUserIndex - 1];
      setCurrentUserIndex((prev) => prev - 1);
      setCurrentStoryIndex(0);
      setProgress(0);
      progressRef.current = 0;
      setMediaLoading(true);
      setMediaError(false);
      window.history.replaceState(null, '', `/stories/${prevUser.username}`);
    }
  }, [currentUserIndex, storyGroups]);

  // Main story progress timer animation loop
  useEffect(() => {
    if (isInvalidUser || !currentStory) return;

    lastTimeRef.current = null;

    if (isPaused || mediaLoading) {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      return;
    }

    const updateProgress = (timestamp: number) => {
      if (!lastTimeRef.current) {
        lastTimeRef.current = timestamp;
      }
      const deltaTime = timestamp - lastTimeRef.current;
      lastTimeRef.current = timestamp;

      const increment = (deltaTime / storyDuration) * 100;
      progressRef.current = Math.min(100, progressRef.current + increment);
      setProgress(progressRef.current);

      if (progressRef.current >= 100) {
        handleNextStory();
      } else {
        animFrameRef.current = requestAnimationFrame(updateProgress);
      }
    };

    animFrameRef.current = requestAnimationFrame(updateProgress);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, [isPaused, mediaLoading, currentStory, storyDuration, handleNextStory, isInvalidUser]);

  // Sync story view to backend when active story changes
  useEffect(() => {
    if (!currentStory?.id) return;
    api.stories.recordView(currentStory.id).catch(() => {});
  }, [currentStory?.id]);

  // Keyboard controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') {
          e.target.blur();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextStory();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevStory();
      } else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        setIsPaused((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleClose, handleNextStory, handlePrevStory]);

  // Video play/pause synchronization
  useEffect(() => {
    if (!videoRef.current) return;
    if (isPaused || mediaLoading) {
      videoRef.current.pause();
    } else {
      videoRef.current.play().catch(() => {});
    }
  }, [isPaused, mediaLoading]);

  // Background Audio synchronization
  useEffect(() => {
    if (!bgAudioRef.current) return;
    if (!currentStory?.audio?.audioUrl) {
      bgAudioRef.current.pause();
      return;
    }

    bgAudioRef.current.src = currentStory.audio.audioUrl;
    bgAudioRef.current.volume = (currentStory.audio.volume ?? 100) / 100;

    if (isPaused || mediaLoading || isMuted) {
      bgAudioRef.current.pause();
    } else {
      bgAudioRef.current.play().catch(() => {});
    }
  }, [currentStory?.audio, isPaused, mediaLoading, isMuted]);

  // Interactive Poll Vote Action
  const handleVotePoll = async (option: 'A' | 'B') => {
    if (!currentStory?.poll || isVotingPoll) return;
    setIsVotingPoll(true);
    const prevPoll = currentStory.poll;
    const hadVoted = prevPoll.userVotedOption;

    let newVotesA = prevPoll.votesACount || 0;
    let newVotesB = prevPoll.votesBCount || 0;

    if (!hadVoted) {
      if (option === 'A') newVotesA += 1;
      else newVotesB += 1;
    } else if (hadVoted !== option) {
      if (option === 'A') {
        newVotesA += 1;
        newVotesB = Math.max(0, newVotesB - 1);
      } else {
        newVotesB += 1;
        newVotesA = Math.max(0, newVotesA - 1);
      }
    }

    const newTotal = newVotesA + newVotesB;
    const updatedPoll = {
      ...prevPoll,
      votesACount: newVotesA,
      votesBCount: newVotesB,
      totalVotes: newTotal,
      userVotedOption: option,
    };

    // Optimistically update story groups
    setStoryGroups((prevGroups) =>
      prevGroups.map((g, gIdx) =>
        gIdx === currentUserIndex
          ? {
              ...g,
              stories: g.stories.map((s, sIdx) =>
                sIdx === currentStoryIndex ? { ...s, poll: updatedPoll } : s
              ),
            }
          : g
      )
    );

    try {
      const res = await api.stories.votePoll(currentStory.id, option);
      if (res.success && res.data) {
        setStoryGroups((prevGroups) =>
          prevGroups.map((g, gIdx) =>
            gIdx === currentUserIndex
              ? {
                  ...g,
                  stories: g.stories.map((s, sIdx) =>
                    sIdx === currentStoryIndex ? { ...s, poll: res.data } : s
                  ),
                }
              : g
          )
        );
      }
    } catch (e) {
      console.warn('Failed to submit poll vote:', e);
    } finally {
      setIsVotingPoll(false);
    }
  };

  // Pointer down (start press & hold)
  const handlePointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('a')) {
      return;
    }

    pointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
    };

    holdTimeoutRef.current = setTimeout(() => {
      setIsHolding(true);
      setIsPaused(true);
    }, 200);
  };

  // Pointer up (release press, detect tap vs hold vs swipe)
  const handlePointerUp = (e: React.PointerEvent) => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }

    if (isHolding) {
      setIsHolding(false);
      setIsPaused(false);
      pointerStartRef.current = null;
      return;
    }

    if (!pointerStartRef.current) return;

    const startX = pointerStartRef.current.x;
    const startY = pointerStartRef.current.y;
    const deltaX = e.clientX - startX;
    const deltaY = e.clientY - startY;
    const deltaTime = Date.now() - pointerStartRef.current.time;
    pointerStartRef.current = null;

    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    if (absY > 75 && absY > absX && deltaY > 0) {
      handleClose();
      return;
    }

    if (absX > 60 && absX > absY) {
      if (deltaX < 0) {
        handleNextUser();
      } else {
        handlePrevUser();
      }
      return;
    }

    // Quick tap (< 300ms, minimal movement)
    if (deltaTime < 300 && Math.hypot(deltaX, deltaY) < 20) {
      const containerRect = e.currentTarget.getBoundingClientRect();
      const clickXPercent = (e.clientX - containerRect.left) / containerRect.width;

      if (clickXPercent < 0.35) {
        handlePrevStory();
      } else {
        handleNextStory();
      }
    }
  };

  const handlePointerCancel = () => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (isHolding) {
      setIsHolding(false);
      setIsPaused(false);
    }
    pointerStartRef.current = null;
  };

  // Like current story
  const handleToggleLike = () => {
    if (!currentStory) return;
    const nextState = !isCurrentLiked;
    setLikedStories((prev) => ({
      ...prev,
      [currentStory.id]: nextState,
    }));

    if (nextState) {
      triggerReaction('❤️');
      showToast('Liked story');
    }
  };

  // Trigger floating emoji reaction
  const triggerReaction = (emoji: string) => {
    const newReaction: FloatingReaction = {
      id: `${Date.now()}-${Math.random()}`,
      emoji,
      leftPercent: 50 + (Math.random() * 30 - 15),
    };
    setFloatingReactions((prev) => [...prev, newReaction]);

    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== newReaction.id));
    }, 1800);
  };

  // Submit reply message
  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !currentUserGroup) return;

    showToast(`Reply sent to @${currentUserGroup.username}`);
    setReplyText('');
    setIsPaused(false);
  };

  // Share story link
  const handleShareStory = async () => {
    if (!currentUserGroup) return;
    const shareUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/stories/${currentUserGroup.username}`
      : '';

    if (typeof window !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl);
      showToast(`Link to @${currentUserGroup.username}'s story copied!`);
    } else {
      showToast('Share link ready');
    }
  };

  // If username does not exist
  if (isInvalidUser || !currentUserGroup || !currentStory) {
    return (
      <div className="fixed inset-0 z-50 bg-[#0a0a0c] text-white flex flex-col items-center justify-center p-6 select-none">
        <button
          type="button"
          onClick={handleBack}
          className="absolute top-4 left-4 z-50 relative before:absolute before:-inset-1.5 before:content-[''] w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/40 hover:bg-black/60 active:scale-90 backdrop-blur-md text-white flex items-center justify-center transition-all duration-150 border border-white/10 shadow-xs touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
          style={{
            top: 'calc(env(safe-area-inset-top, 0px) + 16px)',
            left: 'calc(env(safe-area-inset-left, 0px) + 16px)',
          }}
          aria-label="Go back"
        >
          <ChevronLeft className="w-5 h-5 text-white stroke-[2.5]" />
        </button>

        <div className="w-16 h-16 rounded-full bg-slate-800/80 border border-slate-700/60 flex items-center justify-center mb-4 text-blue-400">
          <AlertCircle className="w-8 h-8 stroke-[1.8]" />
        </div>
        <h2 className="text-xl font-bold text-slate-100 mb-2 text-center">
          Story Unavailable
        </h2>
        <p className="text-sm text-slate-400 max-w-xs text-center mb-6 leading-relaxed">
          {initialUsername
            ? `The story from @${initialUsername} has expired or does not exist.`
            : 'No active stories available right now.'}
        </p>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full max-w-xs">
          {storyGroups.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCurrentUserIndex(0);
                setCurrentStoryIndex(0);
                setProgress(0);
                progressRef.current = 0;
                setMediaLoading(true);
                router.replace(`/stories/${storyGroups[0].username}`);
              }}
              className="w-full py-3 px-5 rounded-2xl bg-blue-600 hover:bg-blue-500 font-semibold text-sm text-white shadow-lg shadow-blue-600/30 active:scale-98 transition flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              View Available Stories
            </button>
          )}
          <button
            type="button"
            onClick={handleClose}
            className="w-full py-3 px-5 rounded-2xl bg-slate-800 hover:bg-slate-700 font-medium text-sm text-slate-200 active:scale-98 transition flex items-center justify-center gap-2"
          >
            <Home className="w-4 h-4" />
            Back to Home Feed
          </button>
        </div>
      </div>
    );
  }

  const prevUser = currentUserIndex > 0 ? storyGroups[currentUserIndex - 1] : undefined;
  const nextUser = currentUserIndex < storyGroups.length - 1 ? storyGroups[currentUserIndex + 1] : undefined;

  const fallbackBg = currentStory.background?.value || '#1e293b';
  const isFallbackBgImage =
    typeof fallbackBg === 'string' &&
    (fallbackBg.includes('gradient(') || fallbackBg.includes('url('));

  return (
    <div className="fixed inset-0 z-50 bg-[#060608] flex items-center justify-center overflow-hidden select-none">
      {/* Hidden audio element for background soundtrack */}
      <audio ref={bgAudioRef} playsInline loop />

      {/* Dynamic Ambient Background Blur (Desktop Glow) */}
      <div
        className="hidden md:block absolute inset-0 pointer-events-none opacity-25 filter blur-3xl scale-125 transition-all duration-700"
        style={{
          backgroundImage: resolveMediaUrl(currentStory.mediaUrl)
            ? `url(${resolveMediaUrl(currentStory.mediaUrl)})`
            : isFallbackBgImage
              ? fallbackBg
              : undefined,
          backgroundColor:
            !currentStory.mediaUrl && !isFallbackBgImage ? fallbackBg : undefined,
          backgroundPosition: 'center',
          backgroundSize: 'cover',
        }}
      />

      {/* Floating Toast Notification */}
      {toastMessage && (
        <ToastBanner
          message={toastMessage}
          icon={<Check className="w-4 h-4 text-emerald-400 stroke-[2.5] shrink-0" />}
          className="border border-slate-700/60"
        />
      )}

      {/* Desktop Navigation: Previous User Card / Chevron */}
      {prevUser && (
        <button
          type="button"
          onClick={handlePrevUser}
          className="hidden md:flex flex-col items-center gap-2 absolute left-3 lg:left-10 z-30 group p-2.5 lg:p-3 rounded-2xl hover:bg-white/5 active:scale-95 transition max-w-[130px]"
          aria-label={`View @${prevUser.username}'s stories`}
        >
          <div className="w-11 h-11 lg:w-12 lg:h-12 rounded-full border-2 border-blue-500/60 p-0.5 overflow-hidden group-hover:border-blue-400 group-hover:scale-105 transition">
            <div className="w-full h-full rounded-full overflow-hidden">
              <UserAvatar
                src={prevUser.avatarUrl}
                name={prevUser.displayName || prevUser.username}
                alt={prevUser.username}
                fallbackClassName="text-xs bg-slate-800 text-white"
              />
            </div>
          </div>
          <div className="flex items-center gap-1 text-slate-400 group-hover:text-white text-xs font-medium max-w-full">
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span className="truncate">@{prevUser.username}</span>
          </div>
        </button>
      )}

      {/* Desktop Navigation: Next User Card / Chevron */}
      {nextUser && (
        <button
          type="button"
          onClick={handleNextUser}
          className="hidden md:flex flex-col items-center gap-2 absolute right-3 lg:right-10 z-30 group p-2.5 lg:p-3 rounded-2xl hover:bg-white/5 active:scale-95 transition max-w-[130px]"
          aria-label={`View @${nextUser.username}'s stories`}
        >
          <div className="w-11 h-11 lg:w-12 lg:h-12 rounded-full border-2 border-blue-500/60 p-0.5 overflow-hidden group-hover:border-blue-400 group-hover:scale-105 transition">
            <div className="w-full h-full rounded-full overflow-hidden">
              <UserAvatar
                src={nextUser.avatarUrl}
                name={nextUser.displayName || nextUser.username}
                alt={nextUser.username}
                fallbackClassName="text-xs bg-slate-800 text-white"
              />
            </div>
          </div>
          <div className="flex items-center gap-1 text-slate-400 group-hover:text-white text-xs font-medium max-w-full">
            <span className="truncate">@{nextUser.username}</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </div>
        </button>
      )}

      {/* Main Story Container */}
      <div
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        className="w-full h-full md:h-[92dvh] md:max-h-[860px] md:max-w-[420px] bg-black md:rounded-[36px] overflow-hidden relative flex flex-col justify-between shadow-2xl md:border md:border-slate-800/80 cursor-pointer"
      >
        {/* Visual Story Media (Image, Video, or Text-Only Canvas) */}
        <div className="absolute inset-0 z-0 bg-black flex items-center justify-center overflow-hidden">
          {currentStory.mediaUrl ? (
            currentStory.mediaType === 'video' ? (
              <video
                ref={videoRef}
                src={resolveMediaUrl(currentStory.mediaUrl)}
                autoPlay
                playsInline
                muted={isMuted}
                onLoadedData={() => {
                  setMediaLoading(false);
                  setMediaError(false);
                }}
                onError={() => {
                  setMediaLoading(false);
                  setMediaError(true);
                }}
                className="w-full h-full object-cover relative z-10"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={currentStory.id}
                src={resolveMediaUrl(currentStory.mediaUrl)}
                alt={currentStory.caption || `@${currentUserGroup.username}'s story`}
                ref={(img) => {
                  if (img && img.complete && img.naturalWidth > 0 && mediaLoading) {
                    setMediaLoading(false);
                    setMediaError(false);
                  }
                }}
                onLoad={() => {
                  setMediaLoading(false);
                  setMediaError(false);
                }}
                onError={() => {
                  setMediaLoading(false);
                  setMediaError(true);
                }}
                className="w-full h-full object-cover relative z-10 animate-in fade-in duration-200"
              />
            )
          ) : (
            /* Text-Only Story Background */
            <div
              className="w-full h-full relative z-10 flex flex-col items-center justify-center p-8 text-center"
              style={{
                background: currentStory.background?.value || 'linear-gradient(135deg, #1e293b, #0f172a)',
              }}
            >
              {currentStory.caption && (!currentStory.textOverlays || currentStory.textOverlays.length === 0) && (
                <p className="text-2xl sm:text-3xl font-extrabold text-white leading-relaxed drop-shadow-md select-none max-w-sm">
                  {currentStory.caption}
                </p>
              )}
            </div>
          )}

          {/* Loading Spinner */}
          {mediaLoading && currentStory.mediaUrl && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 backdrop-blur-xs">
              <Spinner size="lg" tone="white" label="Loading story media" />
            </div>
          )}

          {/* Fallback for Broken Media */}
          {mediaError && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-900 text-slate-300 p-6 text-center">
              <AlertCircle className="w-10 h-10 text-slate-500 mb-2" />
              <p className="text-xs font-medium">Failed to load media</p>
            </div>
          )}

          {/* Dark Gradients for Readability */}
          <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/80 via-black/40 to-transparent pointer-events-none z-10" />
          <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none z-10" />
        </div>

        {/* Text Overlays Layer */}
        {currentStory.textOverlays?.map((overlay: any) => (
          <div
            key={overlay.id}
            style={{
              position: 'absolute',
              left: `${overlay.x ?? 50}%`,
              top: `${overlay.y ?? 42}%`,
              transform: `translate(-50%, -50%) scale(${overlay.scale ?? 1}) rotate(${overlay.rotation ?? 0}deg)`,
              backgroundColor: overlay.bgColor,
              color: overlay.color,
              textAlign: overlay.alignment ?? 'center',
              pointerEvents: 'none',
              zIndex: 25,
            }}
            className="px-4 py-2 rounded-2xl font-bold text-base shadow-xl backdrop-blur-xs max-w-[85%] whitespace-pre-wrap select-none leading-snug"
          >
            {overlay.text}
          </div>
        ))}

        {/* Interactive Stickers Layer */}
        {currentStory.stickers?.map((sticker: any) => {
          if (sticker.type === 'message') {
            return (
              <div
                key={sticker.id}
                onClick={(e) => {
                  e.stopPropagation();
                  const inputEl = document.querySelector<HTMLInputElement>('input[placeholder^="Reply to"]');
                  if (inputEl) {
                    inputEl.focus();
                    setIsPaused(true);
                  }
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  left: `${sticker.x ?? 50}%`,
                  top: `${sticker.y ?? 70}%`,
                  transform: 'translate(-50%, -50%)',
                  zIndex: 25,
                }}
                className="w-[min(220px,78%)] bg-white/95 text-slate-900 rounded-2xl p-3 shadow-2xl backdrop-blur-md border border-white/40 cursor-pointer select-none active:scale-95 transition"
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-sm">💬</span>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Ask a question
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-900 line-clamp-2">
                  {sticker.prompt || 'Send me a message...'}
                </p>
                <div className="mt-2 text-[10px] text-slate-400 bg-slate-100 rounded-lg py-1 px-2 text-center font-medium">
                  Tap to reply
                </div>
              </div>
            );
          }
          return null;
        })}

        {/* Interactive Poll Sticker Layer */}
        {currentStory.poll && (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: '50%',
              top: '55%',
              transform: 'translate(-50%, -50%)',
              zIndex: 25,
            }}
            className="w-[min(280px,84%)] bg-black/60 backdrop-blur-md rounded-2xl p-4 border border-white/20 shadow-2xl text-white select-none transition-all"
          >
            <h3 className="text-sm font-bold text-center text-white mb-3 drop-shadow">
              {currentStory.poll.question}
            </h3>

            <div className="flex flex-col gap-2">
              {(() => {
                const poll = currentStory.poll;
                const total = poll.totalVotes || 0;
                const pctA = total > 0 ? Math.round((poll.votesACount / total) * 100) : 50;
                const pctB = total > 0 ? 100 - pctA : 50;
                const hasVoted = Boolean(poll.userVotedOption);

                return (
                  <>
                    <button
                      type="button"
                      onClick={() => handleVotePoll('A')}
                      disabled={isVotingPoll}
                      className={`relative overflow-hidden w-full py-2.5 px-3 rounded-xl border transition-all text-xs font-semibold flex items-center justify-between ${
                        poll.userVotedOption === 'A'
                          ? 'border-blue-400 bg-blue-500/20 text-white shadow-sm'
                          : 'border-white/20 bg-white/10 hover:bg-white/20 text-white'
                      }`}
                    >
                      {hasVoted && (
                        <div
                          className="absolute inset-y-0 left-0 bg-blue-500/40 rounded-xl transition-all duration-500"
                          style={{ width: `${pctA}%` }}
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1.5 truncate">
                        {poll.userVotedOption === 'A' && (
                          <Check className="w-3.5 h-3.5 text-blue-400 shrink-0 stroke-[3]" />
                        )}
                        <span className="truncate">{poll.optionA}</span>
                      </span>
                      {hasVoted && (
                        <span className="relative z-10 font-bold ml-2 text-blue-200">
                          {pctA}%
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleVotePoll('B')}
                      disabled={isVotingPoll}
                      className={`relative overflow-hidden w-full py-2.5 px-3 rounded-xl border transition-all text-xs font-semibold flex items-center justify-between ${
                        poll.userVotedOption === 'B'
                          ? 'border-purple-400 bg-purple-500/20 text-white shadow-sm'
                          : 'border-white/20 bg-white/10 hover:bg-white/20 text-white'
                      }`}
                    >
                      {hasVoted && (
                        <div
                          className="absolute inset-y-0 left-0 bg-purple-500/40 rounded-xl transition-all duration-500"
                          style={{ width: `${pctB}%` }}
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1.5 truncate">
                        {poll.userVotedOption === 'B' && (
                          <Check className="w-3.5 h-3.5 text-purple-400 shrink-0 stroke-[3]" />
                        )}
                        <span className="truncate">{poll.optionB}</span>
                      </span>
                      {hasVoted && (
                        <span className="relative z-10 font-bold ml-2 text-purple-200">
                          {pctB}%
                        </span>
                      )}
                    </button>
                  </>
                );
              })()}
            </div>

            {currentStory.poll.totalVotes > 0 && (
              <p className="text-[10px] text-center text-white/60 mt-2 font-medium">
                {currentStory.poll.totalVotes} {currentStory.poll.totalVotes === 1 ? 'vote' : 'votes'}
              </p>
            )}
          </div>
        )}

        {/* Floating Heart / Emoji Burst Layer */}
        <div className="absolute inset-0 pointer-events-none z-30 overflow-hidden">
          {floatingReactions.map((r) => (
            <div
              key={r.id}
              style={{ left: `${r.leftPercent}%` }}
              className="absolute bottom-20 text-3xl animate-float-up"
            >
              {r.emoji}
            </div>
          ))}
        </div>

        {/* 1. Top Section: Segmented Progress Bars & Story Header */}
        <div
          className={`relative z-20 p-3 pt-3 sm:pt-4 flex flex-col gap-2.5 transition-opacity duration-200 ${
            isHolding ? 'opacity-0' : 'opacity-100'
          }`}
          style={{
            paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)',
            paddingLeft: 'calc(env(safe-area-inset-left, 0px) + 12px)',
            paddingRight: 'calc(env(safe-area-inset-right, 0px) + 12px)',
          }}
        >
          {/* Segmented Progress Bars */}
          <div className="w-full flex items-center gap-1.5 px-1">
            {currentUserGroup.stories.map((story, idx) => {
              let fillPercent = 0;
              if (idx < currentStoryIndex) {
                fillPercent = 100;
              } else if (idx === currentStoryIndex) {
                fillPercent = progress;
              }

              return (
                <div
                  key={story.id}
                  className="flex-1 h-1 bg-white/30 rounded-full overflow-hidden backdrop-blur-xs"
                >
                  <div
                    className="h-full bg-white rounded-full transition-all duration-75 ease-linear"
                    style={{ width: `${fillPercent}%` }}
                  />
                </div>
              );
            })}
          </div>

          {/* Story Author Header */}
          <div className="flex items-center justify-between gap-2 px-1">
            {/* Left: Back Button + Avatar + Username + Time + Location */}
            <div className="flex items-center gap-1.5 xs:gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleBack(e);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                className="relative before:absolute before:-inset-1.5 before:content-[''] w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 active:scale-90 backdrop-blur-md text-white flex items-center justify-center transition-all duration-150 shrink-0 border border-white/10 shadow-xs z-30 touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                aria-label="Go back"
              >
                <ChevronLeft className="w-5 h-5 text-white stroke-[2.5]" />
              </button>

              <Link
                href={`/profile/${encodeURIComponent(currentUserGroup.username || currentUserGroup.userId || '')}`}
                onClick={(e) => e.stopPropagation()}
                className="w-9 h-9 rounded-full ring-2 ring-blue-500 overflow-hidden shrink-0 hover:scale-105 active:scale-95 transition"
              >
                <UserAvatar
                  src={currentUserGroup.avatarUrl}
                  name={currentUserGroup.displayName || currentUserGroup.username}
                  alt={currentUserGroup.displayName}
                  fallbackClassName="text-xs bg-slate-800 text-white"
                />
              </Link>

              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5 leading-none">
                  <Link
                    href={`/profile/${encodeURIComponent(currentUserGroup.username || currentUserGroup.userId || '')}`}
                    onClick={(e) => e.stopPropagation()}
                    className="text-white text-xs font-bold hover:underline truncate"
                  >
                    {currentUserGroup.username && currentUserGroup.username !== currentUserGroup.userId
                      ? currentUserGroup.username
                      : currentUserGroup.displayName || 'User'}
                  </Link>

                  {currentUserGroup.isVerified && <VerifiedBadge className="text-blue-500" />}

                  <span className="text-white/60 text-[11px] font-normal shrink-0">
                    • {currentStory.timestamp}
                  </span>
                </div>

                {currentStory.location && (
                  <div className="flex items-center gap-1 text-[10px] text-white/80 font-normal mt-0.5 truncate">
                    <MapPin className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{currentStory.location}</span>
                  </div>
                )}

                {currentStory.audio && (
                  <div className="flex items-center gap-1 text-[10px] text-white/90 font-medium mt-0.5 truncate max-w-[120px] xs:max-w-[180px]">
                    <span className="animate-pulse">🎵</span>
                    <span className="truncate">{currentStory.audio.title} • {currentStory.audio.artist}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Controls (Play/Pause, Sound, Close) */}
            <div className="flex items-center gap-1 shrink-0 text-white">
              {/* Play / Pause Toggle Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsPaused((prev) => !prev);
                }}
                className="p-1.5 rounded-full hover:bg-white/20 active:scale-90 transition text-white/90 hover:text-white"
                aria-label={isPaused ? 'Resume story' : 'Pause story'}
              >
                {isPaused ? (
                  <Play className="w-4 h-4 fill-white" />
                ) : (
                  <Pause className="w-4 h-4 fill-white" />
                )}
              </button>

              {/* Mute / Unmute for Video or Audio */}
              {(currentStory.mediaType === 'video' || currentStory.audio) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMuted((prev) => !prev);
                  }}
                  className="p-1.5 rounded-full hover:bg-white/20 active:scale-90 transition text-white/90 hover:text-white"
                  aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
              )}

              {/* Close Button (X) */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleClose();
                }}
                className="p-1.5 rounded-full hover:bg-white/20 active:scale-90 transition text-white"
                aria-label="Close story viewer (Escape)"
              >
                <X className="w-5 h-5 stroke-[2.2]" />
              </button>
            </div>
          </div>
        </div>

        {/* 2. Middle Tap Guide Indicators (Desktop Subtle Chevrons) */}
        <div className="absolute inset-y-0 left-0 w-16 flex items-center justify-start pl-2 pointer-events-none z-10 opacity-0 sm:group-hover:opacity-40 transition-opacity">
          <ChevronLeft className="w-6 h-6 text-white drop-shadow" />
        </div>
        <div className="absolute inset-y-0 right-0 w-16 flex items-center justify-end pr-2 pointer-events-none z-10 opacity-0 sm:group-hover:opacity-40 transition-opacity">
          <ChevronRight className="w-6 h-6 text-white drop-shadow" />
        </div>

        {/* 3. Bottom Section: Story Caption, Interactive Reply & Reactions */}
        <div
          className={`relative z-20 p-3 pb-4 sm:pb-5 flex flex-col gap-2.5 transition-opacity duration-200 ${
            isHolding ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {/* Story Caption (if provided and media is present) */}
          {currentStory.caption && currentStory.mediaUrl && (
            <div className="px-2 py-1.5 rounded-xl bg-black/40 backdrop-blur-md text-white text-xs leading-relaxed max-w-full">
              <p className="line-clamp-3">{currentStory.caption}</p>
            </div>
          )}

          {/* Quick Reaction Emojis Row */}
          <div className="flex items-center justify-between px-1 gap-1">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerReaction(emoji);
                  showToast(`Sent ${emoji} to @${currentUserGroup.username}`);
                }}
                className="text-lg xs:text-xl p-1 hover:scale-125 active:scale-95 transition-transform"
                aria-label={`React ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>

          {/* Interactive Bottom Bar: Message Input, Like, Share */}
          <div className="flex items-center gap-1.5 xs:gap-2 px-1">
            <form
              onSubmit={handleSendReply}
              className="flex-1 min-w-0 flex items-center bg-white/10 hover:bg-white/15 focus-within:bg-white/20 border border-white/20 rounded-full px-3 xs:px-3.5 py-1.5 transition"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="text"
                value={replyText}
                onFocus={() => setIsPaused(true)}
                onBlur={() => {
                  if (!replyText.trim()) {
                    setIsPaused(false);
                  }
                }}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={`Reply to @${currentUserGroup.username}...`}
                className="flex-1 min-w-0 bg-transparent text-white text-xs placeholder:text-white/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!replyText.trim()}
                className="text-blue-400 hover:text-blue-300 disabled:opacity-30 disabled:hover:text-blue-400 active:scale-90 transition p-1"
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5 stroke-[2.2]" />
              </button>
            </form>

            {/* Like Heart Button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleToggleLike();
              }}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white active:scale-125 transition shrink-0"
              aria-label={isCurrentLiked ? 'Unlike story' : 'Like story'}
            >
              <Heart
                className={`w-5 h-5 transition-colors ${
                  isCurrentLiked
                    ? 'text-red-500 fill-red-500 stroke-red-500'
                    : 'stroke-[2]'
                }`}
              />
            </button>

            {/* Share Button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleShareStory();
              }}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white active:scale-110 transition shrink-0"
              aria-label="Share story"
            >
              <Share2 className="w-5 h-5 stroke-[2]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
