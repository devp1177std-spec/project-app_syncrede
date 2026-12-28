'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  Check,
  AlertCircle,
  Film,
  Image as ImageIcon,
  FileText,
  BarChart2,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import type {
  PostType,
  SendChatMessagePayload,
  ShareContentToChatResultDto,
} from '@social/types';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { AppImage } from '@/components/ui/app-image';
import { UserAvatar } from '@/components/ui/user-avatar';
import { SectionLoader } from '@/components/ui/loader';
import { MessageComposer } from '@/components/chat/message-composer';
import { useMessageRequests } from '@/providers/message-request-provider';
import type { Post } from '@/types/post';

export interface ShareableContent {
  id: string;
  type?: PostType;
  caption?: string | null;
  mediaUrl?: string | null;
  thumbnailUrl?: string | null;
  author: {
    username: string;
    displayName: string;
    avatarUrl?: string | null;
    isVerified?: boolean;
  };
}

interface ShareToChatSheetProps {
  post: Post | ShareableContent | null;
  isOpen: boolean;
  onClose: () => void;
  onShared?: (result: ShareContentToChatResultDto) => void;
}

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'U'
  );
}

function getTypeBadge(type?: PostType) {
  switch (type) {
    case 'REEL':
      return { label: 'Reel', icon: Film };
    case 'VIDEO':
      return { label: 'Video', icon: Film };
    case 'TEXT':
      return { label: 'Text', icon: FileText };
    case 'POLL':
      return { label: 'Poll', icon: BarChart2 };
    default:
      return { label: 'Post', icon: ImageIcon };
  }
}

function normalizeShareable(post: Post | ShareableContent): ShareableContent {
  const anyPost = post as Post;
  const firstMedia = anyPost.media?.[0];
  return {
    id: post.id,
    type: post.type,
    caption: post.caption ?? null,
    thumbnailUrl:
      (post as ShareableContent).thumbnailUrl ||
      firstMedia?.thumbnailUrl ||
      (firstMedia?.type === 'IMAGE' ? firstMedia.url : null) ||
      null,
    mediaUrl: post.mediaUrl || firstMedia?.url || null,
    author: {
      username: post.author.username,
      displayName: post.author.displayName,
      avatarUrl: post.author.avatarUrl || null,
      isVerified: Boolean(post.author.isVerified),
    },
  };
}

export function ShareToChatSheet({
  post,
  isOpen,
  onClose,
  onShared,
}: ShareToChatSheetProps) {
  const {
    acceptedChats,
    isLoadingConversations,
    conversationsError,
    refreshConversations,
    getPeerForChat,
    sharePostToChats,
  } = useMessageRequests();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [sentConvIds, setSentConvIds] = useState<string[]>([]);
  const [failedMap, setFailedMap] = useState<Record<string, string>>({});
  const inFlightRef = useRef(false);

  // Reset modal state when opened for a different item
  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setSelectedIds([]);
      setIsSending(false);
      setErrorBanner(null);
      setSentConvIds([]);
      setFailedMap({});
      inFlightRef.current = false;
    }
  }, [isOpen, post?.id]);

  // Existing accepted direct conversations ONLY (no groups, no non-chat users)
  const chatEntries = useMemo(() => {
    return acceptedChats.map((chat) => ({
      chat,
      peer: getPeerForChat(chat),
    }));
  }, [acceptedChats, getPeerForChat]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chatEntries;
    return chatEntries.filter(({ peer }) => {
      const name = (peer.displayName || '').toLowerCase();
      const username = (peer.username || '').toLowerCase();
      return name.includes(q) || username.includes(q);
    });
  }, [chatEntries, searchQuery]);

  const entryById = useMemo(() => {
    return new Map(chatEntries.map((entry) => [entry.chat.id, entry]));
  }, [chatEntries]);

  const toggleRecipient = (conversationId: string) => {
    if (isSending || sentConvIds.includes(conversationId)) return;
    setSelectedIds((prev) =>
      prev.includes(conversationId)
        ? prev.filter((id) => id !== conversationId)
        : [...prev, conversationId],
    );
    if (errorBanner) setErrorBanner(null);
  };

  if (!post) return null;

  const content = normalizeShareable(post);
  const { label: typeLabel, icon: TypeIcon } = getTypeBadge(content.type);
  const previewThumb =
    content.thumbnailUrl ||
    (content.type !== 'VIDEO' && content.type !== 'REEL' ? content.mediaUrl : null);

  const handleComposerSend = async (payload: SendChatMessagePayload): Promise<boolean> => {
    if (inFlightRef.current || isSending) return false;

    const targetIds = selectedIds.filter((id) => !sentConvIds.includes(id));
    if (targetIds.length === 0) {
      setErrorBanner('Select at least one chat recipient to share.');
      return false;
    }

    inFlightRef.current = true;
    setIsSending(true);
    setErrorBanner(null);

    try {
      const res = await sharePostToChats({
        postId: content.id,
        conversationIds: targetIds,
        text: payload.text || '',
        attachments: payload.attachments,
        poll: payload.poll,
        location: payload.location,
      });

      if (!res.success || !res.data) {
        setErrorBanner(res.error || 'Failed to share content. Please try again.');
        return false;
      }

      const result = res.data;
      onShared?.(result);

      const newlySentIds = result.sent.map((m) => m.conversationId);
      const nextSent = Array.from(new Set([...sentConvIds, ...newlySentIds]));
      setSentConvIds(nextSent);

      if (result.failed.length === 0) {
        onClose();
        return true;
      }

      // Retain successful sends; keep only failed recipients selected for retry
      const nextFailedMap: Record<string, string> = {};
      const failedIds: string[] = [];
      for (const f of result.failed) {
        nextFailedMap[f.conversationId] = f.message;
        failedIds.push(f.conversationId);
      }
      setFailedMap(nextFailedMap);
      setSelectedIds(failedIds);

      if (result.sent.length > 0) {
        setErrorBanner(
          `Shared to ${result.sent.length} ${result.sent.length === 1 ? 'chat' : 'chats'}. ${result.failed.length} failed — retry sends only to failed recipients.`,
        );
      } else {
        setErrorBanner(
          result.failed[0]?.message || 'Could not deliver to the selected recipients.',
        );
      }
      return false;
    } finally {
      inFlightRef.current = false;
      setIsSending(false);
    }
  };

  const pendingSelectedCount = selectedIds.filter((id) => !sentConvIds.includes(id)).length;

  return (
    <ResponsiveDialog
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="md"
      ariaLabelledBy="share-to-chat-title"
      className="h-[88dvh] md:h-[640px]"
    >
      {/* Visual drag handle bar (mobile) */}
      <div className="w-12 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 mb-1 md:hidden shrink-0" />

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 shrink-0">
        <div>
          <h3
            id="share-to-chat-title"
            className="text-base font-bold text-slate-900 leading-tight"
          >
            Share to Chat
          </h3>
          <p className="text-[11px] text-slate-400">
            Select existing conversations
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Content Preview */}
      <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex items-center gap-3 shrink-0">
        <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-200 border border-slate-200 shrink-0 flex items-center justify-center relative">
          {previewThumb ? (
            <AppImage
              src={previewThumb}
              alt={content.caption || 'Shared content preview'}
              showSkeleton={false}
              objectFit="cover"
              className="w-full h-full object-cover"
            />
          ) : (
            <TypeIcon className="w-5 h-5 text-slate-500" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-900 truncate">
              {content.author.displayName}
            </span>
            {content.author.isVerified && <VerifiedBadge className="w-3 h-3" />}
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-semibold text-slate-600 shrink-0">
              <TypeIcon className="w-2.5 h-2.5" />
              {typeLabel}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 truncate mt-0.5">
            {content.caption || `@${content.author.username}`}
          </p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="px-4 py-2.5 border-b border-slate-100 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search your chats..."
            aria-label="Search existing chats"
            className="w-full h-9 pl-9 pr-8 rounded-xl bg-slate-100 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 border border-transparent focus:border-blue-400 transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Selected recipients chips */}
        {selectedIds.length > 0 && (
          <div
            data-testid="selected-recipients"
            className="flex items-center gap-1.5 flex-wrap mt-2.5 max-h-20 overflow-y-auto"
          >
            {selectedIds.map((id) => {
              const entry = entryById.get(id);
              if (!entry) return null;
              const isFailed = Boolean(failedMap[id]);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => toggleRecipient(id)}
                  aria-label={`Remove ${entry.peer.displayName}`}
                  className={`inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full text-[11px] font-semibold border transition ${
                    isFailed
                      ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                      : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  <div className="w-4 h-4 rounded-full overflow-hidden shrink-0">
                    <UserAvatar
                      src={entry.peer.avatar}
                      name={entry.peer.displayName}
                      alt=""
                      size={16}
                      fallbackClassName="bg-blue-600 text-white text-[8px]"
                    />
                  </div>
                  <span className="max-w-[110px] truncate">{entry.peer.displayName}</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Error Banner */}
      {errorBanner && (
        <div
          role="alert"
          className="mx-4 mt-2.5 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[11px] flex items-start gap-2 shrink-0"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="flex-1">{errorBanner}</span>
        </div>
      )}

      {/* Existing Chat List */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {isLoadingConversations && chatEntries.length === 0 ? (
          <SectionLoader label="Loading your chats..." size="md" tone="primary" minHeightClassName="py-12" />
        ) : conversationsError && chatEntries.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <AlertCircle className="w-6 h-6 text-red-500 mx-auto mb-2" />
            <p className="text-xs text-slate-600">{conversationsError}</p>
            <button
              type="button"
              onClick={() => void refreshConversations()}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : chatEntries.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <MessageCircle className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-semibold text-slate-700">No existing conversations</p>
            <p className="text-[11px] text-slate-400 mt-1">
              You can only share content with users you already have an accepted chat with.
            </p>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <p className="text-xs text-slate-500">
              No chats match &ldquo;{searchQuery}&rdquo;
            </p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredEntries.map(({ chat, peer }) => {
              const isSelected = selectedIds.includes(chat.id);
              const isSent = sentConvIds.includes(chat.id);
              const failedReason = failedMap[chat.id];
              return (
                <button
                  key={chat.id}
                  type="button"
                  disabled={isSent || isSending}
                  onClick={() => toggleRecipient(chat.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition ${
                    isSent
                      ? 'bg-emerald-50/70 opacity-80 cursor-default'
                      : isSelected
                        ? 'bg-blue-50/80'
                        : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="w-10 h-10 rounded-full overflow-hidden border border-slate-200 shrink-0">
                    <UserAvatar
                      src={peer.avatar}
                      name={peer.displayName}
                      alt={peer.displayName}
                      size={40}
                      fallbackClassName="bg-gradient-to-tr from-[#3b82f6] to-[#7c3aed] text-white text-xs"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {peer.displayName}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      @{peer.username}
                    </p>
                    {failedReason && (
                      <p className="text-[10px] text-red-600 font-medium truncate mt-0.5">
                        Failed: {failedReason}
                      </p>
                    )}
                    {isSent && (
                      <p className="text-[10px] text-emerald-600 font-medium mt-0.5">
                        Sent
                      </p>
                    )}
                  </div>

                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition ${
                      isSent
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : isSelected
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                    }`}
                  >
                    {(isSelected || isSent) && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Message Composer (reusing existing chat composer) */}
      <MessageComposer
        placeholder={
          pendingSelectedCount > 0
            ? `Write a message to ${pendingSelectedCount} ${pendingSelectedCount === 1 ? 'chat' : 'chats'}...`
            : 'Select a chat to share...'
        }
        isSending={isSending}
        allowEmptySend
        disabled={pendingSelectedCount === 0}
        sendLabel={
          Object.keys(failedMap).length > 0 && pendingSelectedCount > 0
            ? `Retry share to ${pendingSelectedCount} failed`
            : `Share to ${pendingSelectedCount} ${pendingSelectedCount === 1 ? 'chat' : 'chats'}`
        }
        onSendMessage={handleComposerSend}
        onError={(msg) => setErrorBanner((curr) => curr || msg)}
      />
    </ResponsiveDialog>
  );
}
