import type { FeedPostDto, PostPollDto, StoryBackgroundDto } from '@social/types';

export interface ReelComment {
  id: string;
  user: string;
  avatarUrl?: string;
  text: string;
  timeAgo: string;
}

export interface ReelAuthor {
  id?: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isVerified: boolean;
  isFollowing: boolean;
}

export interface ReelItem {
  id: string;
  author: ReelAuthor;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  mediaAlt: string;
  caption: string;
  audioTitle: string;
  audioCoverUrl: string;
  audioUrl?: string | null;
  audioVolume?: number;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  savedByMe: boolean;
  durationSec: number;
  background?: StoryBackgroundDto | null;
  poll?: PostPollDto | null;
  comments: ReelComment[];
}

export function mapFeedPostToReelItem(dto: FeedPostDto): ReelItem {
  const firstMedia = dto.media?.[0];
  return {
    id: dto.id,
    author: {
      id: dto.author.id,
      username: dto.author.username,
      displayName: dto.author.displayName,
      avatarUrl: dto.author.avatarUrl || '/images/avatars/avatar-rosy.jpg',
      isVerified: dto.author.isVerified,
      isFollowing: Boolean(dto.author.isFollowing),
    },
    mediaUrl: firstMedia?.url || '',
    mediaType: firstMedia?.type === 'VIDEO' ? 'video' : 'image',
    mediaAlt: dto.caption || `Reel by @${dto.author.username}`,
    caption: dto.caption || '',
    audioTitle: dto.audio ? `${dto.audio.title} · ${dto.audio.artist}` : 'Original Audio',
    audioCoverUrl: dto.author.avatarUrl || '/images/story-clayclare.png',
    audioUrl: dto.audio?.audioUrl ?? null,
    audioVolume: dto.audio?.volume ?? 100,
    likeCount: dto.likeCount,
    commentCount: dto.commentCount,
    likedByMe: dto.likedByMe,
    savedByMe: dto.savedByMe,
    durationSec: dto.durationMs ? Math.max(5, Math.round(dto.durationMs / 1000)) : 15,
    background: dto.background ?? null,
    poll: dto.poll ?? null,
    comments: [],
  };
}

/**
 * Formats large engagement counts into compact Instagram-style labels (e.g. 823400 -> "823k").
 */
export function formatReelCount(count: number): string {
  if (count >= 1_000_000) {
    const val = count / 1_000_000;
    return `${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)}m`;
  }
  if (count >= 1_000) {
    const val = Math.floor(count / 100) / 10;
    return `${val % 1 === 0 ? val.toFixed(0) : Math.floor(count / 1000)}k`;
  }
  return String(count);
}

export const INITIAL_REELS: ReelItem[] = [
  {
    id: 'reel-1',
    author: {
      username: 'eloears',
      displayName: 'Eloise Arias',
      avatarUrl: '/images/avatars/avatar-rosy.jpg',
      isVerified: false,
      isFollowing: false,
    },
    mediaUrl: '/images/reels/reel-cactus.jpg',
    mediaType: 'image',
    mediaAlt: 'Minimalist green barrel cactus in ceramic pot on a birch stool against warm terracotta wall',
    caption:
      'I love the color composition of this minimalist studio corner. Warm caramel backdrop, soft window light, and natural birch textures.',
    audioTitle: 'Wiz Kid · Essence (feat. Tems)',
    audioCoverUrl: '/images/story-clayclare.png',
    likeCount: 823_000,
    commentCount: 51,
    likedByMe: false,
    savedByMe: false,
    durationSec: 15,
    comments: [
      {
        id: 'rc-1',
        user: 'oliviamartinez',
        avatarUrl: '/images/avatars/avatar-olivia.jpg',
        text: 'The warm terracotta palette is gorgeous!',
        timeAgo: '2h',
      },
      {
        id: 'rc-2',
        user: 'ssm_2y',
        avatarUrl: '/images/avatars/avatar-samir.jpg',
        text: 'Essence fits this lighting mood so well.',
        timeAgo: '1h',
      },
      {
        id: 'rc-3',
        user: 'rosy_me',
        avatarUrl: '/images/avatars/avatar-rosy.jpg',
        text: 'Need that birch stool for my studio!',
        timeAgo: '25m',
      },
    ],
  },
  {
    id: 'reel-2',
    author: {
      username: 'oliviamartinez',
      displayName: 'Olivia Martinez',
      avatarUrl: '/images/avatars/avatar-olivia.jpg',
      isVerified: true,
      isFollowing: true,
    },
    mediaUrl: '/images/post-building.png',
    mediaType: 'image',
    mediaAlt: 'Sweeping white architectural curves bathed in morning sunlight',
    caption:
      'Morning light sweeping across curved glass and concrete at the waterfront pavilion. Captured in one continuous walk-through.',
    audioTitle: 'Kaytranada · 10% (feat. Kali Uchis)',
    audioCoverUrl: '/images/avatars/avatar-olivia.jpg',
    likeCount: 142_300,
    commentCount: 84,
    likedByMe: false,
    savedByMe: false,
    durationSec: 20,
    comments: [
      {
        id: 'rc-4',
        user: 'marcus_v',
        avatarUrl: '/images/avatars/avatar-marcus.jpg',
        text: 'Those curves look unreal at golden hour.',
        timeAgo: '3h',
      },
      {
        id: 'rc-5',
        user: 'clayclare',
        avatarUrl: '/images/avatars/avatar-clare.jpg',
        text: 'Architecture perfection ✨',
        timeAgo: '1h',
      },
    ],
  },
  {
    id: 'reel-3',
    author: {
      username: 'ssm_2y',
      displayName: 'Samir Sethi',
      avatarUrl: '/images/avatars/avatar-samir.jpg',
      isVerified: false,
      isFollowing: true,
    },
    mediaUrl: '/images/stories/story-samir.jpg',
    mediaType: 'image',
    mediaAlt: 'Neon reflections across Shibuya streets after rain in Tokyo',
    caption:
      'Late night rain walk through Shibuya crossings. Reflections on wet asphalt never miss when shooting at f/1.4.',
    audioTitle: 'Nujabes · Feather (Instrumental)',
    audioCoverUrl: '/images/avatars/avatar-samir.jpg',
    likeCount: 94_800,
    commentCount: 37,
    likedByMe: false,
    savedByMe: false,
    durationSec: 18,
    comments: [
      {
        id: 'rc-6',
        user: 'tham28',
        avatarUrl: '/images/avatars/avatar-thomas.jpg',
        text: 'Tokyo color grading is immaculate.',
        timeAgo: '4h',
      },
    ],
  },
  {
    id: 'reel-4',
    author: {
      username: 'clayclare',
      displayName: 'Clare Clayborne',
      avatarUrl: '/images/avatars/avatar-clare.jpg',
      isVerified: true,
      isFollowing: true,
    },
    mediaUrl: '/images/stories/story-clare.jpg',
    mediaType: 'image',
    mediaAlt: 'Handcrafted ceramic pottery glazing process in Kyoto studio',
    caption:
      'Trimming raw stoneware bowls on the wheel before the first bisque firing. Slow mornings in Kyoto.',
    audioTitle: 'Khruangbin · White Gloves',
    audioCoverUrl: '/images/avatars/avatar-clare.jpg',
    likeCount: 215_000,
    commentCount: 64,
    likedByMe: false,
    savedByMe: false,
    durationSec: 22,
    comments: [
      {
        id: 'rc-7',
        user: 'sarahchen',
        avatarUrl: '/images/avatars/avatar-sarah.jpg',
        text: 'So soothing to watch this process!',
        timeAgo: '5h',
      },
    ],
  },
  {
    id: 'reel-5',
    author: {
      username: 'patyo',
      displayName: 'Patrick Morales',
      avatarUrl: '/images/avatars/avatar-patrick.jpg',
      isVerified: false,
      isFollowing: false,
    },
    mediaUrl: '/images/stories/story-patyo.jpg',
    mediaType: 'image',
    mediaAlt: 'Sun-drenched Lisbon limestone terrace with olive trees',
    caption:
      'Golden hour in Alfama with warm limestone walls, olive trees, and Atlantic breeze.',
    audioTitle: 'Fred again.. · Delilah (pull me out of this)',
    audioCoverUrl: '/images/avatars/avatar-patrick.jpg',
    likeCount: 61_400,
    commentCount: 19,
    likedByMe: false,
    savedByMe: false,
    durationSec: 16,
    comments: [
      {
        id: 'rc-8',
        user: 'elena_m',
        avatarUrl: '/images/avatars/avatar-elena.jpg',
        text: 'Booking a flight to Lisbon immediately.',
        timeAgo: '6h',
      },
    ],
  },
];
