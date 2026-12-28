import * as crypto from 'crypto';
import { BadRequestException } from '@nestjs/common';
import type {
  CallDto,
  ChatAttachmentDto,
  ChatAttachmentInputDto,
  ChatLocationDto,
  ChatMessageType,
  ChatPollDto,
  ChatPollOptionDto,
  CreateChatPollInputDto,
  SharedPostPreviewDto,
  SharedPostUnavailableReason,
} from '@social/types';
import { StorageService } from '../storage/storage.service';

const DEFAULT_SECRET = 'dev-chat-attachment-signing-secret-change-in-prod';
const SIGNED_URL_TTL_MS = 60 * 60 * 1000; // 1 hour

function getSigningSecret(): string {
  return (
    process.env.CHAT_ATTACHMENT_SECRET ||
    process.env.LIVEKIT_API_SECRET ||
    process.env.DATABASE_URL ||
    DEFAULT_SECRET
  );
}

export function signAttachmentId(attachmentId: string, expiresAtMs: number): string {
  const payload = `${attachmentId}:${expiresAtMs}`;
  return crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
}

export function verifyAttachmentSignature(
  attachmentId: string,
  expiresRaw?: string,
  sigRaw?: string,
): boolean {
  if (!expiresRaw || !sigRaw) return false;
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
  const expected = signAttachmentId(attachmentId, expiresAt);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sigRaw, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildSignedAttachmentUrl(
  attachmentId: string,
  download = false,
): string {
  const exp = Date.now() + SIGNED_URL_TTL_MS;
  const sig = signAttachmentId(attachmentId, exp);
  const base = `/api/messages/attachments/${encodeURIComponent(attachmentId)}/file`;
  const params = new URLSearchParams({ exp: String(exp), sig });
  if (download) params.set('download', '1');
  return `${base}?${params.toString()}`;
}

export function mapChatAttachmentToDto(row: any): ChatAttachmentDto {
  return {
    id: row.id,
    storageKey: row.storageKey,
    url: buildSignedAttachmentUrl(row.id, false),
    downloadUrl: buildSignedAttachmentUrl(row.id, true),
    thumbnailUrl: row.thumbnailUrl || null,
    fileName: row.fileName,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    durationMs: row.durationMs ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
    waveform: Array.isArray(row.waveform) ? row.waveform : null,
    uploadStatus: row.uploadStatus || 'READY',
    order: row.order ?? 0,
  };
}

export function mapChatPollToDto(poll: any, viewerId?: string): ChatPollDto | null {
  if (!poll) return null;
  const optionsRaw = Array.isArray(poll.options)
    ? [...poll.options].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    : [];
  const votesRaw = Array.isArray(poll.votes) ? poll.votes : [];
  const totalVotes = Number(poll.totalVotes ?? 0);
  const totalVoters = Number(poll.totalVoters ?? 0);

  const options: ChatPollOptionDto[] = optionsRaw.map((opt: any) => {
    const count = Number(opt.voteCount ?? 0);
    const pctBase = poll.allowMultiple ? Math.max(totalVoters, 1) : Math.max(totalVotes, 1);
    const percentage = count > 0 ? Math.round((count / pctBase) * 100) : 0;
    return {
      id: opt.id,
      text: opt.text,
      order: opt.order ?? 0,
      voteCount: count,
      percentage: Math.min(100, percentage),
    };
  });

  const userVotedOptionIds = viewerId
    ? votesRaw
        .filter((v: any) => v.userId === viewerId)
        .map((v: any) => v.optionId as string)
    : [];

  return {
    id: poll.id,
    directMessageId: poll.directMessageId ?? null,
    groupMessageId: poll.groupMessageId ?? null,
    question: poll.question,
    allowMultiple: Boolean(poll.allowMultiple),
    showResults: poll.showResults !== false,
    allowVoteChange: poll.allowVoteChange !== false,
    totalVotes,
    totalVoters,
    expiresAt: poll.expiresAt ? new Date(poll.expiresAt).toISOString() : null,
    options,
    userVotedOptionIds,
  };
}

export function mapCallToDto(call: any): CallDto | null {
  if (!call) return null;
  const toPreview = (u: any, fallbackId: string) => ({
    id: u?.id || fallbackId,
    username: u?.username || u?.id || fallbackId,
    displayName: u?.name || u?.displayName || u?.username || 'User',
    avatar: u?.image ?? u?.avatar ?? null,
  });
  return {
    id: call.id,
    conversationId: call.conversationId,
    callerId: call.callerId,
    recipientId: call.recipientId,
    type: call.type,
    status: call.status,
    roomName: call.roomName,
    provider: call.provider || 'livekit',
    endReason: call.endReason ?? null,
    startedAt: call.startedAt ? new Date(call.startedAt).toISOString() : new Date().toISOString(),
    answeredAt: call.answeredAt ? new Date(call.answeredAt).toISOString() : null,
    endedAt: call.endedAt ? new Date(call.endedAt).toISOString() : null,
    durationSec: typeof call.durationSec === 'number' ? call.durationSec : null,
    createdAt: call.createdAt ? new Date(call.createdAt).toISOString() : new Date().toISOString(),
    caller: toPreview(call.caller, call.callerId),
    recipient: toPreview(call.recipient, call.recipientId),
  };
}

export function buildChatPreviewText(params: {
  type: ChatMessageType;
  text?: string;
  attachments?: ChatAttachmentInputDto[];
  poll?: CreateChatPollInputDto;
  location?: ChatLocationDto | null;
  sharedPost?: { type?: string | null } | null;
  call?: { type?: string | null; status?: string | null } | null;
}): string {
  const trimmed = (params.text || '').trim();
  if (params.type === 'CALL') {
    if (trimmed) return trimmed;
    const label = params.call?.type === 'VIDEO' ? 'Video call' : 'Voice call';
    if (params.call?.status === 'MISSED') return `Missed ${label.toLowerCase()}`;
    if (params.call?.status === 'DECLINED') return `Declined ${label.toLowerCase()}`;
    if (params.call?.status === 'CANCELLED') return `Cancelled ${label.toLowerCase()}`;
    return label;
  }
  if (params.type === 'SHARED_POST') {
    if (trimmed) return trimmed;
    if (params.sharedPost?.type === 'REEL') return '↪ Shared a reel';
    return '↪ Shared a post';
  }
  if (params.type === 'TEXT') return trimmed;
  if (params.type === 'LOCATION') {
    const label = params.location?.label?.trim() || params.location?.address?.trim();
    return label ? `📍 ${label}` : '📍 Location';
  }
  if (params.type === 'POLL') {
    return `📊 ${params.poll?.question || 'Poll'}`;
  }
  if (params.type === 'VOICE') {
    return '🎤 Voice message';
  }
  if (params.type === 'AUDIO') {
    return `🎵 ${params.attachments?.[0]?.fileName || 'Audio file'}`;
  }
  if (params.type === 'DOCUMENT') {
    return `📄 ${params.attachments?.[0]?.fileName || 'Document'}`;
  }
  if (params.type === 'VIDEO') {
    return trimmed || (params.attachments && params.attachments.length > 1
      ? `🎥 ${params.attachments.length} Videos`
      : '🎥 Video');
  }
  if (params.type === 'IMAGE') {
    return trimmed || (params.attachments && params.attachments.length > 1
      ? `📷 ${params.attachments.length} Photos`
      : '📷 Photo');
  }
  return trimmed || 'Message';
}

function inferCategoryFromMime(
  mimeType: string,
): 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' {
  const lower = (mimeType || '').toLowerCase();
  if (lower.startsWith('video/')) return 'VIDEO';
  if (lower.startsWith('audio/')) return 'AUDIO';
  if (lower.startsWith('image/')) return 'IMAGE';
  return 'DOCUMENT';
}

export async function validateAndNormalizeChatAttachments(params: {
  storageService: StorageService;
  userId: string;
  type: ChatMessageType;
  attachments?: ChatAttachmentInputDto[];
}): Promise<ChatAttachmentInputDto[]> {
  const list = params.attachments || [];
  if (list.length === 0) return [];
  if (list.length > 10) {
    throw new BadRequestException('A message cannot have more than 10 attachments');
  }

  const fixedCategory =
    params.type === 'VOICE'
      ? 'VOICE'
      : params.type === 'AUDIO'
        ? 'AUDIO'
        : params.type === 'VIDEO'
          ? 'VIDEO'
          : params.type === 'DOCUMENT'
            ? 'DOCUMENT'
            : params.type === 'SHARED_POST'
              ? null
              : 'IMAGE';

  const validated: ChatAttachmentInputDto[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const category = fixedCategory ?? inferCategoryFromMime(item.mimeType);
    const check = await params.storageService.verifyOwnedChatAttachment({
      storageKey: item.storageKey,
      fileName: item.fileName,
      mimeType: item.mimeType,
      fileSize: item.fileSize,
      userId: params.userId,
      category,
    });
    if (!check.valid || !check.storageKey) {
      throw new BadRequestException(check.reason || 'Invalid chat attachment');
    }
    validated.push({
      ...item,
      storageKey: check.storageKey,
      order: item.order ?? i,
    });
  }
  return validated;
}

export function normalizePollInput(poll?: CreateChatPollInputDto): {
  question: string;
  options: string[];
  allowMultiple: boolean;
  showResults: boolean;
  allowVoteChange: boolean;
  expiresAt: Date | null;
} {
  if (!poll) {
    throw new BadRequestException('Poll payload is required for POLL messages');
  }
  const question = poll.question?.trim();
  if (!question) {
    throw new BadRequestException('Poll question cannot be empty');
  }
  const options = (poll.options || [])
    .map((o) => o.trim())
    .filter(Boolean);
  if (options.length < 2 || options.length > 10) {
    throw new BadRequestException('Poll must have between 2 and 10 non-empty options');
  }
  const expiresAt =
    poll.expiresInHours && poll.expiresInHours > 0
      ? new Date(Date.now() + poll.expiresInHours * 60 * 60 * 1000)
      : null;

  return {
    question,
    options,
    allowMultiple: Boolean(poll.allowMultiple),
    showResults: poll.showResults !== false,
    allowVoteChange: poll.allowVoteChange !== false,
    expiresAt,
  };
}

export const CHAT_MESSAGE_INCLUDE = {
  attachments: {
    orderBy: { order: 'asc' as const },
  },
  poll: {
    include: {
      options: { orderBy: { order: 'asc' as const } },
      votes: true,
    },
  },
};

export const SHARED_POST_INCLUDE = {
  author: {
    select: {
      id: true,
      username: true,
      name: true,
      image: true,
      isVerified: true,
      isPrivate: true,
    },
  },
  media: {
    orderBy: { order: 'asc' as const },
    take: 1,
    select: {
      id: true,
      url: true,
      thumbnailUrl: true,
      type: true,
    },
  },
  _count: {
    select: {
      media: true,
    },
  },
};

export const DIRECT_MESSAGE_INCLUDE = {
  ...CHAT_MESSAGE_INCLUDE,
  sharedPost: {
    include: SHARED_POST_INCLUDE,
  },
  call: {
    include: {
      caller: {
        select: { id: true, username: true, name: true, image: true },
      },
      recipient: {
        select: { id: true, username: true, name: true, image: true },
      },
    },
  },
};

export function resolveSharedPostPreview(params: {
  sharedPostId?: string | null;
  post?: any | null;
  viewerId: string;
  blockedAuthorIds?: Set<string>;
  followedAuthorIds?: Set<string>;
}): SharedPostPreviewDto | null {
  const id = params.sharedPostId || params.post?.id;
  if (!id) return null;

  const unavailable = (unavailableReason: SharedPostUnavailableReason): SharedPostPreviewDto => ({
    id,
    available: false,
    unavailableReason,
  });

  const post = params.post;
  if (!post) return unavailable('DELETED');
  if (post.deletedAt !== null && post.deletedAt !== undefined) return unavailable('DELETED');
  if (post.processingStatus && post.processingStatus !== 'READY') return unavailable('PROCESSING');

  const isOwner = post.authorId === params.viewerId;
  if (!isOwner && params.blockedAuthorIds?.has(post.authorId)) {
    return unavailable('BLOCKED');
  }

  const isRestricted = Boolean(post.author?.isPrivate) || post.visibility === 'FOLLOWERS';
  if (!isOwner && isRestricted && !params.followedAuthorIds?.has(post.authorId)) {
    return unavailable('PRIVATE');
  }

  const firstMedia = Array.isArray(post.media) ? post.media[0] : null;
  const mediaCount =
    typeof post._count?.media === 'number'
      ? post._count.media
      : Array.isArray(post.media)
        ? post.media.length
        : 0;

  return {
    id: post.id,
    available: true,
    type: post.type,
    caption: post.caption ?? null,
    thumbnailUrl: firstMedia?.thumbnailUrl ?? (firstMedia?.type === 'IMAGE' ? firstMedia?.url : null) ?? null,
    mediaUrl: firstMedia?.url ?? null,
    mediaType: firstMedia?.type ?? null,
    mediaCount,
    author: post.author
      ? {
          id: post.author.id,
          username: post.author.username || post.author.id,
          displayName: post.author.name || post.author.username || 'User',
          avatarUrl: post.author.image || null,
          isVerified: Boolean(post.author.isVerified),
        }
      : undefined,
    createdAt: post.createdAt ? new Date(post.createdAt).toISOString() : undefined,
  };
}

export function sanitizeDownloadFilename(raw: string): string {
  const base = raw.replace(/[/\\:*?"<>|\r\n]+/g, '_').trim();
  return base || 'attachment';
}

export function normalizeLocationInput(
  location?: ChatLocationDto | null,
): ChatLocationDto {
  if (!location) {
    throw new BadRequestException('Location payload is required for LOCATION messages');
  }
  const lat = Number(location.latitude);
  const lng = Number(location.longitude);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    throw new BadRequestException('Invalid location coordinates');
  }
  return {
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
    label: location.label?.trim().slice(0, 120) || null,
    address: location.address?.trim().slice(0, 300) || null,
  };
}
