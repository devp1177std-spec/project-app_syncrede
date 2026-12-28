'use client';

import React, { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ChevronLeft,
  Camera,
  Search,
  X,
  Check,
  Users,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/providers/auth-provider';
import { useMessageRequests } from '@/providers/message-request-provider';
import { AppImage } from '@/components/ui/app-image';
import { UserAvatar } from '@/components/ui/user-avatar';

interface SelectableUser {
  id: string;
  username: string;
  displayName: string;
  avatar?: string | null;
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

export default function CreateGroupPage() {
  const router = useRouter();
  const { user } = useAuth();
  const {
    acceptedChats,
    isLoadingConversations,
    conversationsError,
    refreshConversations,
    getPeerForChat,
    upsertGroupConversation,
  } = useMessageRequests();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');

  const [selectedUsers, setSelectedUsers] = useState<SelectableUser[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Only allow users from the current user's accepted chat list (message request accepted)
  const chatUsers = useMemo<SelectableUser[]>(() => {
    const seen = new Set<string>();
    const list: SelectableUser[] = [];
    for (const chat of acceptedChats) {
      const peer = getPeerForChat(chat);
      if (!peer?.id || peer.id === user?.id || seen.has(peer.id)) continue;
      seen.add(peer.id);
      list.push({
        id: peer.id,
        username: peer.username || peer.id,
        displayName: peer.displayName || peer.username || 'User',
        avatar: peer.avatar || null,
      });
    }
    return list;
  }, [acceptedChats, getPeerForChat, user?.id]);

  const combinedUsers = useMemo<SelectableUser[]>(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return chatUsers;
    return chatUsers.filter(
      (u) =>
        u.displayName.toLowerCase().includes(query) ||
        u.username.toLowerCase().includes(query),
    );
  }, [chatUsers, searchQuery]);

  const selectedIds = useMemo(
    () => new Set(selectedUsers.map((u) => u.id)),
    [selectedUsers],
  );

  const toggleUserSelection = (candidate: SelectableUser) => {
    setSelectedUsers((prev) => {
      if (prev.some((u) => u.id === candidate.id)) {
        return prev.filter((u) => u.id !== candidate.id);
      }
      return [...prev, candidate];
    });
  };

  const removeSelectedUser = (userId: string) => {
    setSelectedUsers((prev) => prev.filter((u) => u.id !== userId));
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setUploadError('Please choose a JPEG, PNG, or WebP image.');
      return;
    }

    const localPreview = URL.createObjectURL(file);
    setImagePreview(localPreview);
    setIsUploadingImage(true);

    try {
      const result = await apiClient.storage.uploadFile(
        file,
        file.name,
        file.type,
        undefined,
        'avatar',
      );
      if (result.success && result.publicUrl) {
        setImageUrl(result.publicUrl);
      } else {
        setImageUrl(null);
        setImagePreview(null);
        setUploadError(result.error || 'Failed to upload group image.');
      }
    } catch {
      setImageUrl(null);
      setImagePreview(null);
      setUploadError('Failed to upload group image.');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setSubmitError('Please enter a group name.');
      return;
    }
    if (isUploadingImage) {
      setSubmitError('Please wait for the group image upload to finish.');
      return;
    }

    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const res = await apiClient.groups.create({
        name: trimmedName,
        description: description.trim() || undefined,
        imageUrl: imageUrl || undefined,
        memberIds: selectedUsers.map((u) => u.id),
      });

      if (res.success && res.data) {
        upsertGroupConversation(res.data);
        router.push(`/chat/group/${res.data.id}`);
        return;
      }

      setSubmitError(res.error?.message || 'Unable to create group. Please try again.');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to create group.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 flex flex-col">
      {/* Header */}
      <header className="w-full h-14 px-3 sm:px-6 bg-white border-b border-slate-100 sticky top-0 z-30 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => router.push('/social')}
            className="p-1.5 -ml-1.5 rounded-full text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition"
            aria-label="Back to Social"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="font-bold text-base text-slate-900 truncate">Create Group</h1>
        </div>

        <button
          type="submit"
          form="create-group-form"
          disabled={isSubmitting || isUploadingImage || !name.trim()}
          className="h-8 px-4 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 transition shrink-0"
        >
          {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Create Group</span>
        </button>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto p-4 sm:p-6">
        <form id="create-group-form" onSubmit={handleSubmit} className="space-y-6">
          {submitError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-xs text-red-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Group Identity Card */}
          <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row items-center gap-4">
              {/* Group Avatar Upload */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingImage}
                  className="w-20 h-20 rounded-2xl overflow-hidden bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-sm hover:opacity-95 transition relative"
                  aria-label="Upload group profile image"
                >
                  {imagePreview || imageUrl ? (
                    <AppImage
                      src={imagePreview || imageUrl || ''}
                      alt="Group preview"
                      objectFit="cover"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Users className="w-8 h-8" />
                  )}
                  <span className="absolute inset-x-0 bottom-0 bg-slate-900/55 py-1 flex items-center justify-center">
                    {isUploadingImage ? (
                      <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5 text-white" />
                    )}
                  </span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImageChange}
                  className="hidden"
                />
                {(imagePreview || imageUrl) && (
                  <button
                    type="button"
                    onClick={() => {
                      setImagePreview(null);
                      setImageUrl(null);
                      setUploadError(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-white border border-slate-200 text-slate-600 hover:text-red-600 flex items-center justify-center shadow-xs"
                    aria-label="Remove group image"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex-1 w-full space-y-3">
                <div>
                  <label
                    htmlFor="group-name"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Group name <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="group-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={80}
                    placeholder="e.g., Weekend Photographers"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 text-sm text-slate-900 outline-none transition"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="group-description"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Description <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <textarea
                    id="group-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="What is this group about?"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 text-sm text-slate-900 outline-none resize-none transition"
                  />
                </div>
              </div>
            </div>

            {uploadError && (
              <p className="text-xs text-red-600">{uploadError}</p>
            )}

            <p className="text-[11px] text-slate-500">
              You ({user?.name || user?.username || 'creator'}) will be added automatically as the group admin.
            </p>
          </section>

          {/* Selected Members Strip */}
          {selectedUsers.length > 0 && (
            <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold text-slate-900">
                  Selected members ({selectedUsers.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setSelectedUsers([])}
                  className="text-[11px] font-semibold text-slate-500 hover:text-red-600 transition"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedUsers.map((member) => (
                  <div
                    key={member.id}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-full bg-blue-50 border border-blue-100 text-blue-900"
                  >
                    {member.avatar ? (
                      <div className="w-5 h-5 rounded-full overflow-hidden shrink-0">
                        <UserAvatar
                          src={member.avatar}
                          name={member.displayName}
                          alt={member.displayName}
                          size={20}
                          fallbackClassName="text-[9px] bg-blue-100 text-blue-700"
                        />
                      </div>
                    ) : (
                      <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[9px] font-bold flex items-center justify-center">
                        {getInitials(member.displayName)}
                      </span>
                    )}
                    <span className="text-xs font-medium max-w-[140px] truncate">
                      {member.displayName}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeSelectedUser(member.id)}
                      className="p-0.5 rounded-full text-blue-500 hover:text-blue-800 hover:bg-blue-100 transition"
                      aria-label={`Remove ${member.displayName}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Add Members Section */}
          <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Add members</h2>
              <span className="text-[11px] text-slate-400">
                People from your accepted chats
              </span>
            </div>

            {/* Search Input */}
            <div className="w-full h-10 px-3.5 rounded-2xl bg-slate-100/90 border border-transparent focus-within:border-blue-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/15 flex items-center gap-2.5 transition">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search users by name or @username..."
                aria-label="Search users"
                className="flex-1 min-w-0 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 text-slate-400 hover:text-slate-600"
                  aria-label="Clear user search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Users List (Accepted chat connections only) */}
            <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto -mx-2 px-2">
              {isLoadingConversations && combinedUsers.length === 0 ? (
                <div className="py-8 flex flex-col items-center gap-2 text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span className="text-xs">Loading your chat connections...</span>
                </div>
              ) : conversationsError && combinedUsers.length === 0 ? (
                <div className="py-8 text-center space-y-2">
                  <p className="text-xs text-red-600">{conversationsError}</p>
                  <button
                    type="button"
                    onClick={() => refreshConversations()}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Retry
                  </button>
                </div>
              ) : combinedUsers.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-xs font-medium text-slate-600">
                    {searchQuery ? 'No matching connections' : 'No accepted chat connections yet'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {searchQuery
                      ? 'Try a different name or username.'
                      : 'Only people with an accepted message request can be added to a group.'}
                  </p>
                </div>
              ) : (
                combinedUsers.map((candidate) => {
                  const isSelected = selectedIds.has(candidate.id);
                  return (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => toggleUserSelection(candidate)}
                      aria-pressed={isSelected}
                      className={`w-full flex items-center gap-3 py-2.5 px-2 rounded-2xl transition text-left ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      {candidate.avatar ? (
                        <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border border-slate-100">
                          <UserAvatar
                            src={candidate.avatar}
                            name={candidate.displayName}
                            alt={candidate.displayName}
                            size={40}
                            fallbackClassName="text-xs bg-slate-100 text-slate-600"
                          />
                        </div>
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#3b82f6] via-[#4f46e5] to-[#7c3aed] text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {getInitials(candidate.displayName)}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-semibold text-slate-900 truncate block">
                          {candidate.displayName}
                        </span>
                        <span className="text-[11px] text-slate-400 truncate block">
                          @{candidate.username}
                        </span>
                      </div>

                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 transition ${
                          isSelected
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Bottom Submit Button for Mobile */}
          <button
            type="submit"
            disabled={isSubmitting || isUploadingImage || !name.trim()}
            className="w-full h-11 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-md shadow-blue-500/20 transition"
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              Create Group{selectedUsers.length > 0 ? ` (${selectedUsers.length + 1} members)` : ''}
            </span>
          </button>
        </form>
      </main>
    </div>
  );
}
