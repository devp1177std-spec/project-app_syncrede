import React from 'react';
import { cookies } from 'next/headers';
import { HomeFeedClient } from '@/components/home-feed-client';
import { INITIAL_POSTS } from '@/lib/feed-data';
import { USER_STORIES } from '@/lib/stories-data';
import { PostCard } from '@/components/post-card';
import { ReportBottomSheet } from '@/components/report-bottom-sheet';
import type { Post, CommentItem } from '@/types/post';

export type { Post, CommentItem };

const STORIES = USER_STORIES;

const INITIAL_POSTS: Post[] = [
  {
    id: 'post-1',
    author: {
      username: 'oliviamartinez',
      displayName: 'Olivia Martinez',
      avatarUrl: '/images/avatars/avatar-olivia.jpg',
      isVerified: true,
      location: 'San Francisco',
      isFollowing: true,
    },
    mediaUrl: '/images/post-building.png',
    mediaAlt: 'Futuristic architectural curved facade by Olivia Martinez',
    caption: 'Spatial geometry and morning daylight at the cultural pavilion. Exploring minimal curves in concrete and insulated glass.',
    tags: ['#architecture', '#minimalism', '#design'],
    likeCount: 1420,
    commentCount: 48,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '1h ago',
    likedByPreviewUser: 'rosy_me',
    comments: [
      { id: 'c1', user: 'marcus_v', text: 'Incredible fluid geometry!', timeAgo: '45m ago' },
      { id: 'c2', user: 'sarahchen', text: 'Zaha vibes, breathtaking structure ✨', timeAgo: '30m ago' },
      { id: 'c3', user: 'clayclare', text: 'The light reflection is surreal', timeAgo: '10m ago' },
    ],
  },
  {
    id: 'post-2',
    author: {
      username: 'rosy_me',
      displayName: 'Rosy Mendez',
      avatarUrl: '/images/avatars/avatar-rosy.jpg',
      isVerified: true,
      location: 'Barcelona, Spain',
      isFollowing: true,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1511556532299-8f662fc26c06?q=80&w=800&auto=format&fit=crop',
    mediaAlt: 'Minimalist Scandinavian interior with oak wood and natural sunlight',
    caption: 'Morning warmth in the studio. Handcrafted oak detailing meets natural limestone and soft linen textures.',
    tags: ['#interior', '#studio', '#nordic'],
    likeCount: 932,
    commentCount: 34,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '2h ago',
    likedByPreviewUser: 'oliviamartinez',
    comments: [
      { id: 'c4', user: 'elena_m', text: 'That natural lighting is perfection', timeAgo: '1h ago' },
      { id: 'c5', user: 'patyo', text: 'Love the oak chair joinery!', timeAgo: '40m ago' },
    ],
  },
  {
    id: 'post-3',
    author: {
      username: 'ssm_2y',
      displayName: 'Samir Sethi',
      avatarUrl: '/images/avatars/avatar-samir.jpg',
      isVerified: false,
      location: 'Tokyo, Japan',
      isFollowing: true,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?q=80&w=800&auto=format&fit=crop',
    mediaAlt: 'Futuristic multi-monitor coding setup in Tokyo',
    caption: 'Late night refactor finished. All test suites green, sub-second latency, and custom mechanical switches clicking away.',
    tags: ['#devlife', '#tokyo', '#workspace'],
    likeCount: 1845,
    commentCount: 62,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '3h ago',
    likedByPreviewUser: 'alex_dev',
    comments: [
      { id: 'c6', user: 'tham28', text: 'What monitor arm are you using?', timeAgo: '2h ago' },
      { id: 'c7', user: 'marcus_v', text: 'Cyberpunk setup goals 🔥', timeAgo: '1h ago' },
    ],
  },
  {
    id: 'post-4',
    author: {
      username: 'clayclare',
      displayName: 'Clare Clayborne',
      avatarUrl: '/images/avatars/avatar-clare.jpg',
      isVerified: true,
      location: 'Kyoto, Japan',
      isFollowing: true,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?q=80&w=800&auto=format&fit=crop',
    mediaAlt: 'Handmade ceramic vessels and stoneware pottery',
    caption: 'Fresh batch of terracotta and matte white stoneware coming out of the gas kiln today. Each vessel carries unique wood-ash glaze marks.',
    tags: ['#ceramics', '#craftsmanship', '#kyoto'],
    likeCount: 2130,
    commentCount: 89,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '4h ago',
    likedByPreviewUser: 'oliviamartinez',
    comments: [
      { id: 'c8', user: 'rosy_me', text: 'Can I reserve the tall textured vase?!', timeAgo: '3h ago' },
      { id: 'c9', user: 'sarahchen', text: 'Incredible glaze textures Clare', timeAgo: '2h ago' },
    ],
  },
  {
    id: 'post-5',
    author: {
      username: 'tham28',
      displayName: 'Thomas Anderson',
      avatarUrl: '/images/avatars/avatar-thomas.jpg',
      isVerified: false,
      location: 'Austin, TX',
      isFollowing: false,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?q=80&w=800&auto=format&fit=crop',
    mediaAlt: 'Minimalist creative workspace with laptop and notebook',
    caption: 'New podcast episode is live! We sat down with mobile UI designers to unpack micro-interactions and tactile feedback in modern apps.',
    tags: ['#podcast', '#design', '#creators'],
    likeCount: 640,
    commentCount: 28,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '5h ago',
    likedByPreviewUser: 'ssm_2y',
    comments: [
      { id: 'c10', user: 'alex_dev', text: 'Listening right now, great points on haptic cues!', timeAgo: '4h ago' },
    ],
  },
  {
    id: 'post-6',
    author: {
      username: 'patyo',
      displayName: 'Patrick Morales',
      avatarUrl: '/images/avatars/avatar-patrick.jpg',
      isVerified: false,
      location: 'Lisbon, Portugal',
      isFollowing: false,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?q=80&w=800&auto=format&fit=crop',
    mediaAlt: 'Sun-drenched patio terrace with olive trees and stone walls',
    caption: 'Golden hour on the terrace overlooking Alfama. Olive trees, warm limestone, and gentle Atlantic breeze.',
    tags: ['#lisbon', '#terrace', '#architecture'],
    likeCount: 1510,
    commentCount: 41,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '6h ago',
    likedByPreviewUser: 'rosy_me',
    comments: [
      { id: 'c11', user: 'oliviamartinez', text: 'Lisbon light hits different', timeAgo: '5h ago' },
      { id: 'c12', user: 'marcus_v', text: 'Dream outdoor living space', timeAgo: '4h ago' },
    ],
  },
  {
    id: 'post-7',
    author: {
      username: 'sarahchen',
      displayName: 'Sarah Chen',
      avatarUrl: '/images/avatars/avatar-sarah.jpg',
      isVerified: true,
      location: 'Seattle, WA',
      isFollowing: true,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1555421689-491a97ff2040?w=800',
    mediaAlt: 'Artisanal specialty coffee latte art at local cafe',
    caption: 'Single-origin Ethiopian pour-over tasting at the roastery. Jasmine florals and crisp citrus brightness ☕',
    tags: ['#coffee', '#specialtycoffee', '#seattle'],
    likeCount: 874,
    commentCount: 23,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '7h ago',
    likedByPreviewUser: 'marcus_v',
    comments: [
      { id: 'c13', user: 'clayclare', text: 'Which roast did you take home?', timeAgo: '6h ago' },
    ],
  },
  {
    id: 'post-8',
    author: {
      username: 'marcus_v',
      displayName: 'Marcus Vance',
      avatarUrl: '/images/avatars/avatar-marcus.jpg',
      isVerified: false,
      location: 'New York, NY',
      isFollowing: true,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?q=80&w=800&auto=format&fit=crop',
    mediaAlt: 'Looking up at towering modern glass skyscraper in Manhattan',
    caption: 'Slicing through morning fog at Hudson Yards. The sheer verticality of structural glass never ceases to amaze.',
    tags: ['#nyc', '#skyline', '#architecture'],
    likeCount: 1120,
    commentCount: 39,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '9h ago',
    likedByPreviewUser: 'oliviamartinez',
    comments: [
      { id: 'c14', user: 'rosy_me', text: 'The reflection angle here is immaculate', timeAgo: '8h ago' },
    ],
  },
  {
    id: 'post-9',
    author: {
      username: 'elena_m',
      displayName: 'Elena Rostova',
      avatarUrl: '/images/avatars/avatar-elena.jpg',
      isVerified: true,
      location: 'Milan, Italy',
      isFollowing: false,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?q=80&w=800&auto=format&fit=crop',
    mediaAlt: 'Editorial fashion textures and neutral tones',
    caption: 'Autumn collection fabric research. Heavy raw linen, brushed alpaca wool, and earth-pigment dyes.',
    tags: ['#milan', '#textiledesign', '#fashion'],
    likeCount: 3420,
    commentCount: 112,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '11h ago',
    likedByPreviewUser: 'clayclare',
    comments: [
      { id: 'c15', user: 'sarahchen', text: 'Sensational texture palette!', timeAgo: '10h ago' },
    ],
  },
  {
    id: 'post-10',
    author: {
      username: 'alex_dev',
      displayName: 'Alex Rivera',
      avatarUrl: '/images/avatars/avatar-alex.jpg',
      isVerified: false,
      location: 'Berlin, Germany',
      isFollowing: false,
    },
    mediaUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=800&auto=format&fit=crop',
    mediaAlt: 'Macro close-up of emerald green circuit board and microchips',
    caption: 'First batch of custom IoT environmental monitor PCBs arrived from fabrication. Ready for SMD solder reflow tonight.',
    tags: ['#hardware', '#iot', '#berlin'],
    likeCount: 756,
    commentCount: 19,
    likedByMe: false,
    savedByMe: false,
    timeAgo: '14h ago',
    likedByPreviewUser: 'ssm_2y',
    comments: [
      { id: 'c16', user: 'ssm_2y', text: 'Clean silkscreen and traces Alex!', timeAgo: '12h ago' },
    ],
  },
];

export default function HomePage() {
  const { user, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<'for-you' | 'following'>('for-you');
  const [searchQuery, setSearchQuery] = useState('');
  const [posts, setPosts] = useState<Post[]>(INITIAL_POSTS);
  const [animatingHeartPostId, setAnimatingHeartPostId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeCommentPost, setActiveCommentPost] = useState<Post | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [reportingPost, setReportingPost] = useState<Post | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2400);
  }, []);

  const handleToggleLike = useCallback((postId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const nextLiked = !post.likedByMe;
          const nextCount = nextLiked ? post.likeCount + 1 : Math.max(0, post.likeCount - 1);
          return {
            ...post,
            likedByMe: nextLiked,
            likeCount: nextCount,
          };
        }
        return post;
      })
    );
  }, []);

  const handleDoubleTap = useCallback((postId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const nextLiked = true;
          const nextCount = post.likedByMe ? post.likeCount : post.likeCount + 1;
          return {
            ...post,
            likedByMe: nextLiked,
            likeCount: nextCount,
          };
        }
        return post;
      })
    );
    setAnimatingHeartPostId(postId);
    setTimeout(() => setAnimatingHeartPostId(null), 900);
  }, []);

  const handleToggleSave = useCallback((postId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const nextSaved = !post.savedByMe;
          showToast(nextSaved ? 'Saved to bookmarks' : 'Removed from bookmarks');
          return {
            ...post,
            savedByMe: nextSaved,
          };
        }
        return post;
      })
    );
  }, [showToast]);

  const handleShare = useCallback(async (post: Post) => {
    const url = typeof window !== 'undefined' ? `${window.location.origin}/profile/${post.author.username}` : '';
    if (typeof window !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(url || window.location.href);
      showToast(`Link for @${post.author.username}'s post copied`);
    } else {
      showToast('Share link ready');
    }
  }, [showToast]);

  const handleToggleFollow = useCallback((username: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.author.username === username) {
          const nextFollowing = !post.author.isFollowing;
          showToast(nextFollowing ? `Followed @${username}` : `Unfollowed @${username}`);
          return {
            ...post,
            author: {
              ...post.author,
              isFollowing: nextFollowing,
            },
          };
        }
        return post;
      })
    );
  }, [showToast]);

  const handleOpenComments = useCallback((post: Post) => {
    setActiveCommentPost(post);
    setCommentInput('');
  }, []);

  const handleRemovePost = useCallback((postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    showToast('Post removed from feed');
  }, [showToast]);

  const handleReport = useCallback((post: Post) => {
    setReportingPost(post);
  }, []);

  const handleReportSubmit = useCallback((_post: Post, _comment: string) => {
    showToast('Reporting is not available yet. Your report was not submitted.');
  }, [showToast]);

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim() || !activeCommentPost) return;

    const newComment: CommentItem = {
      id: Date.now().toString(),
      user: 'you',
      text: commentInput.trim(),
      timeAgo: 'Just now',
    };

export default async function HomePage() {
  const cookieStore = await cookies();
  const hasSessionCookie = Boolean(cookieStore.get('__session')?.value);

  return (
    <HomeFeedClient
      initialPosts={INITIAL_POSTS}
      initialStories={USER_STORIES}
      hasSessionCookie={hasSessionCookie}
    />
  );
}
