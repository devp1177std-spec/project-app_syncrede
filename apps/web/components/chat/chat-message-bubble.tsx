'use client';

import React from 'react';
import { CheckCheck } from 'lucide-react';
import type {
  CallDto,
  ChatAttachmentDto,
  ChatLocationDto,
  ChatMessageType,
  ChatPollDto,
  GroupCallDto,
  SharedPostPreviewDto,
} from '@social/types';
import { isEmojiOnly } from '@/lib/chat-media';
import { UserAvatar } from '@/components/ui/user-avatar';
import { MediaMessage } from './media-message';
import { DocumentMessage } from './document-message';
import { AudioMessagePlayer } from './audio-message-player';
import { VoiceMessagePlayer } from './voice-message-player';
import { PollMessage } from './poll-message';
import { LocationMessage } from './location-message';
import { SharedPostMessage } from './shared-post-message';
import { CallMessage } from './call-message';

export interface RenderableChatMessage {
  id: string;
  senderId: string;
  type?: ChatMessageType;
  text: string;
  attachments?: ChatAttachmentDto[];
  poll?: ChatPollDto | null;
  location?: ChatLocationDto | null;
  sharedPostId?: string | null;
  sharedPost?: SharedPostPreviewDto | null;
  callId?: string | null;
  call?: CallDto | null;
  groupCallId?: string | null;
  groupCall?: GroupCallDto | null;
  time: string;
}

interface ChatMessageBubbleProps {
  message: RenderableChatMessage;
  isMe: boolean;
  senderName?: string;
  senderAvatar?: string | null;
  showSenderHeader?: boolean;
  onVotePoll: (pollId: string, optionIds: string[]) => Promise<unknown>;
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

export function ChatMessageBubble({
  message,
  isMe,
  senderName = 'Member',
  senderAvatar,
  showSenderHeader = false,
  onVotePoll,
}: ChatMessageBubbleProps) {
  const type: ChatMessageType = message.type || 'TEXT';
  const attachments = message.attachments || [];
  const emojiOnly = type === 'TEXT' && isEmojiOnly(message.text);

  return (
    <div className={`flex items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'}`}>
      {showSenderHeader && !isMe && (
        <div className="w-7 h-7 rounded-full overflow-hidden border border-slate-200 shrink-0">
          <UserAvatar
            src={senderAvatar}
            name={senderName}
            alt={senderName}
            size={28}
            fallbackClassName="bg-gradient-to-tr from-[#3b82f6] to-[#7c3aed] text-white text-[10px]"
          />
        </div>
      )}

      <div
        className={`max-w-[82%] sm:max-w-[440px] rounded-2xl shadow-xs ${
          emojiOnly
            ? 'bg-transparent shadow-none px-1 py-0.5'
            : isMe
              ? 'bg-[#2563eb] text-white rounded-br-xs px-3 py-2.5'
              : 'bg-white text-slate-800 border border-slate-200/70 rounded-bl-xs px-3 py-2.5'
        }`}
      >
        {showSenderHeader && !isMe && !emojiOnly && (
          <p className="text-[11px] font-bold text-blue-600 mb-1 truncate">{senderName}</p>
        )}

        {type === 'SHARED_POST' ? (
          <div className="space-y-2">
            <SharedPostMessage sharedPost={message.sharedPost} isMe={isMe} />
            {attachments.length > 0 && (() => {
              const firstMime = (attachments[0]?.mimeType || '').toLowerCase();
              if (firstMime.startsWith('audio/')) {
                return <AudioMessagePlayer attachment={attachments[0]} isMe={isMe} />;
              }
              if (firstMime.startsWith('image/') || firstMime.startsWith('video/')) {
                return <MediaMessage attachments={attachments} caption="" isMe={isMe} />;
              }
              return <DocumentMessage attachments={attachments} caption="" isMe={isMe} />;
            })()}
            {message.poll && (
              <PollMessage poll={message.poll} isMe={isMe} onVote={onVotePoll} />
            )}
            {message.location && (
              <LocationMessage location={message.location} isMe={isMe} />
            )}
            {message.text.trim() && (
              <p className="text-xs sm:text-[13px] leading-relaxed break-words whitespace-pre-wrap">
                {message.text}
              </p>
            )}
          </div>
        ) : type === 'IMAGE' || type === 'VIDEO' ? (
          <MediaMessage attachments={attachments} caption={message.text} isMe={isMe} />
        ) : type === 'DOCUMENT' ? (
          <DocumentMessage attachments={attachments} caption={message.text} isMe={isMe} />
        ) : type === 'AUDIO' && attachments[0] ? (
          <AudioMessagePlayer attachment={attachments[0]} isMe={isMe} />
        ) : type === 'VOICE' && attachments[0] ? (
          <VoiceMessagePlayer attachment={attachments[0]} isMe={isMe} />
        ) : type === 'POLL' && message.poll ? (
          <PollMessage poll={message.poll} isMe={isMe} onVote={onVotePoll} />
        ) : type === 'LOCATION' && message.location ? (
          <LocationMessage location={message.location} isMe={isMe} />
        ) : type === 'CALL' && (message.call || message.groupCall) ? (
          <CallMessage call={message.call} groupCall={message.groupCall} isMe={isMe} />
        ) : emojiOnly ? (
          <p className="text-4xl leading-tight select-text">{message.text}</p>
        ) : (
          <p className="text-xs sm:text-[13px] leading-relaxed break-words whitespace-pre-wrap">
            {message.text}
          </p>
        )}

        <div
          className={`flex items-center justify-end gap-1 mt-1 text-[10px] ${
            emojiOnly
              ? 'text-slate-400'
              : isMe
                ? 'text-blue-100'
                : 'text-slate-400'
          }`}
        >
          <span>{message.time}</span>
          {isMe && <CheckCheck className="w-3 h-3" />}
        </div>
      </div>
    </div>
  );
}
