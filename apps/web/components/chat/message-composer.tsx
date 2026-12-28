'use client';

import React, { useRef, useState } from 'react';
import { Plus, Smile, Mic, SendHorizontal, Loader2 } from 'lucide-react';
import type {
  ChatLocationDto,
  ChatMessageType,
  CreateChatPollInputDto,
  SendChatMessagePayload,
} from '@social/types';
import { apiClient } from '@/lib/api-client';
import {
  CHAT_AUDIO_ACCEPT,
  CHAT_DOCUMENT_ACCEPT,
  CHAT_MEDIA_ACCEPT,
} from '@/lib/chat-media';
import { useChatUpload } from '@/hooks/use-chat-upload';
import { useVoiceRecorder } from '@/hooks/use-voice-recorder';
import { AttachmentMenu, type AttachmentAction } from './attachment-menu';
import { EmojiPicker } from './emoji-picker';
import { MessageUploadProgress } from './message-upload-progress';
import { VoiceRecorder } from './voice-recorder';
import { PollCreator } from './poll-creator';
import { LocationPicker } from './location-picker';

interface MessageComposerProps {
  placeholder: string;
  isSending: boolean;
  onSendMessage: (payload: SendChatMessagePayload) => Promise<boolean>;
  onError: (msg: string) => void;
  allowEmptySend?: boolean;
  disabled?: boolean;
  sendLabel?: string;
}

export function MessageComposer({
  placeholder,
  isSending,
  onSendMessage,
  onError,
  allowEmptySend = false,
  disabled = false,
  sendLabel,
}: MessageComposerProps) {
  const [text, setText] = useState('');
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showPollCreator, setShowPollCreator] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [isSendingVoice, setIsSendingVoice] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  const uploader = useChatUpload();
  const recorder = useVoiceRecorder();

  const isVoiceMode = recorder.status !== 'idle';
  const hasPendingFiles = uploader.items.length > 0;
  const canSend =
    !disabled &&
    !isSending &&
    !uploader.isUploading &&
    (allowEmptySend || Boolean(text.trim()) || uploader.readyAttachments.length > 0);

  const handleAttachmentSelect = (action: AttachmentAction) => {
    setShowEmojiPicker(false);
    if (action === 'media') {
      mediaInputRef.current?.click();
    } else if (action === 'document') {
      docInputRef.current?.click();
    } else if (action === 'audio') {
      audioInputRef.current?.click();
    } else if (action === 'poll') {
      setShowPollCreator(true);
    } else if (action === 'voice') {
      void recorder.startRecording();
    } else if (action === 'location') {
      setShowLocationPicker(true);
    }
  };

  const handleEmojiSelect = (emoji: string) => {
    const el = inputRef.current;
    if (!el) {
      setText((prev) => prev + emoji);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const resolveMessageTypeFromPending = (): ChatMessageType => {
    const first = uploader.items[0];
    if (!first) return 'TEXT';
    if (first.kind === 'VIDEO') return 'VIDEO';
    if (first.kind === 'DOCUMENT') return 'DOCUMENT';
    if (first.kind === 'AUDIO') return 'AUDIO';
    if (first.kind === 'VOICE') return 'VOICE';
    return 'IMAGE';
  };

  const handleSend = async () => {
    if (!canSend) return;

    if (uploader.readyAttachments.length > 0) {
      const msgType = resolveMessageTypeFromPending();
      const caption = text.trim();
      const ok = await onSendMessage({
        type: msgType,
        text: caption,
        attachments: uploader.readyAttachments,
      });
      if (ok) {
        setText('');
        uploader.clearAll();
      } else {
        onError('Unable to send attachments');
      }
      return;
    }

    const trimmed = text.trim();
    if (!trimmed && !allowEmptySend) return;
    setText('');
    const ok = await onSendMessage({ type: 'TEXT', text: trimmed });
    if (!ok) {
      if (trimmed) setText(trimmed);
      onError('Unable to send message');
    }
  };

  const handleSendVoice = async () => {
    if (!recorder.audioBlob || isSendingVoice) return;
    setIsSendingVoice(true);
    try {
      const uploadRes = await apiClient.storage.uploadChatFile(
        recorder.audioBlob,
        recorder.fileName,
      );
      if (!uploadRes.success || !uploadRes.data?.fileKey) {
        onError(uploadRes.error?.message || 'Failed to upload voice message');
        return;
      }
      const ok = await onSendMessage({
        type: 'VOICE',
        text: '',
        attachments: [
          {
            storageKey: uploadRes.data.fileKey,
            fileName: recorder.fileName,
            mimeType: uploadRes.data.mimetype || recorder.mimeType,
            fileSize: uploadRes.data.size || recorder.audioBlob.size,
            durationMs: recorder.durationMs,
            waveform: recorder.waveform,
          },
        ],
      });
      if (ok) {
        recorder.reset();
      } else {
        onError('Failed to send voice message');
      }
    } finally {
      setIsSendingVoice(false);
    }
  };

  const handleCreatePoll = async (poll: CreateChatPollInputDto) => {
    const ok = await onSendMessage({ type: 'POLL', text: '', poll });
    if (!ok) {
      onError('Unable to create poll');
    }
  };

  const handleShareLocation = async (location: ChatLocationDto) => {
    const ok = await onSendMessage({ type: 'LOCATION', text: '', location });
    if (!ok) {
      onError('Unable to share location');
    }
  };

  return (
    <div className="shrink-0 bg-white">
      {/* Hidden file pickers */}
      <input
        ref={mediaInputRef}
        type="file"
        accept={CHAT_MEDIA_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            const err = uploader.addFiles(e.target.files);
            if (err) onError(err);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={docInputRef}
        type="file"
        accept={CHAT_DOCUMENT_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            const err = uploader.addFiles(e.target.files, 'DOCUMENT');
            if (err) onError(err);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept={CHAT_AUDIO_ACCEPT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            const err = uploader.addFiles(e.target.files, 'AUDIO');
            if (err) onError(err);
          }
          e.target.value = '';
        }}
      />

      {/* Upload progress & preview tray */}
      <MessageUploadProgress
        items={uploader.items}
        onRetry={uploader.retryItem}
        onRemove={uploader.removeItem}
      />

      {/* Main Composer Row */}
      <div className="relative px-3 sm:px-4 py-3 border-t border-slate-100 flex items-center gap-1.5 sm:gap-2">
        {isVoiceMode ? (
          <VoiceRecorder
            status={recorder.status}
            durationMs={recorder.durationMs}
            waveform={recorder.waveform}
            audioUrl={recorder.audioUrl}
            error={recorder.error}
            isSending={isSendingVoice}
            onStop={recorder.stopRecording}
            onCancel={recorder.cancelRecording}
            onSend={handleSendVoice}
          />
        ) : (
          <>
            {/* Attachment button + menu */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowEmojiPicker(false);
                  setShowAttachMenu((v) => !v);
                }}
                aria-label="Open attachment menu"
                aria-expanded={showAttachMenu}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                  showAttachMenu
                    ? 'bg-blue-600 text-white rotate-45'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
              >
                <Plus className="w-5 h-5 transition-transform" />
              </button>
              <AttachmentMenu
                isOpen={showAttachMenu}
                onClose={() => setShowAttachMenu(false)}
                onSelect={handleAttachmentSelect}
              />
            </div>

            {/* Emoji button + picker */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowAttachMenu(false);
                  setShowEmojiPicker((v) => !v);
                }}
                aria-label="Open emoji picker"
                aria-expanded={showEmojiPicker}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                  showEmojiPicker
                    ? 'bg-amber-100 text-amber-600'
                    : 'hover:bg-slate-100 text-slate-500 hover:text-slate-700'
                }`}
              >
                <Smile className="w-5 h-5" />
              </button>
              <EmojiPicker
                isOpen={showEmojiPicker}
                onClose={() => setShowEmojiPicker(false)}
                onSelect={handleEmojiSelect}
              />
            </div>

            {/* Message text input */}
            <input
              ref={inputRef}
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={hasPendingFiles ? 'Add a caption...' : placeholder}
              className="flex-1 min-w-0 h-10 px-4 rounded-full bg-slate-100 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 border border-transparent focus:border-blue-400 transition"
            />

            {/* Right action: Send or quick Voice Mic */}
            {allowEmptySend || text.trim() || hasPendingFiles ? (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!canSend}
                aria-label={sendLabel || 'Send message'}
                className="w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white flex items-center justify-center transition shrink-0"
              >
                {isSending || uploader.isUploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <SendHorizontal className="w-4 h-4" />
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void recorder.startRecording()}
                aria-label="Record voice message"
                className="w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center transition shrink-0"
              >
                <Mic className="w-4 h-4" />
              </button>
            )}
          </>
        )}
      </div>

      {/* Poll creator modal */}
      <PollCreator
        isOpen={showPollCreator}
        onClose={() => setShowPollCreator(false)}
        onSubmit={handleCreatePoll}
        isSubmitting={isSending}
      />

      {/* Location picker modal */}
      <LocationPicker
        isOpen={showLocationPicker}
        onClose={() => setShowLocationPicker(false)}
        onSubmit={handleShareLocation}
        isSubmitting={isSending}
      />
    </div>
  );
}
