'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  X,
  ChevronLeft,
  Camera,
  Pencil,
  Check,
  Search,
  UserPlus,
  UserMinus,
  Shield,
  ShieldOff,
  LogOut,
  Trash2,
  Calendar,
  Crown,
  Loader2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import type { GroupDto, GroupJoinRequestDto, GroupMemberDto } from '@social/types';
import { apiClient } from '@/lib/api-client';
import { useMessageRequests } from '@/providers/message-request-provider';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { UserAvatar } from '@/components/ui/user-avatar';

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'G'
  );
}

function formatCreatedDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface GroupDetailsPanelProps {
  group: GroupDto | null;
  isLoading?: boolean;
  error?: string | null;
  mode: 'panel' | 'page';
  onClose?: () => void;
  onRetry?: () => void;
  onGroupUpdated: (group: GroupDto) => void;
  onLeftGroup: (group: GroupDto) => void;
  onDeletedGroup: (groupId: string) => void;
  onToast?: (message: string) => void;
}

export function GroupDetailsPanel({
  group,
  isLoading = false,
  error = null,
  mode,
  onClose,
  onRetry,
  onGroupUpdated,
  onLeftGroup,
  onDeletedGroup,
  onToast,
}: GroupDetailsPanelProps) {
  const { currentUser, acceptedChats, getPeerForChat, upsertGroupConversation, removeGroupConversation } =
    useMessageRequests();

  const [memberSearch, setMemberSearch] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [isSavingInfo, setIsSavingInfo] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [showAddMembers, setShowAddMembers] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [selectedToAdd, setSelectedToAdd] = useState<string[]>([]);
  const [isAddingMembers, setIsAddingMembers] = useState(false);

  const [confirmRemoveMember, setConfirmRemoveMember] = useState<GroupMemberDto | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isProcessingAction, setIsProcessingAction] = useState(false);

  const [joinRequests, setJoinRequests] = useState<GroupJoinRequestDto[]>([]);
  const [isLoadingRequests, setIsLoadingRequests] = useState(false);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const notify = (msg: string) => {
    onToast?.(msg);
  };

  const members = group?.members ?? [];
  const currentMembership = useMemo(
    () => members.find((m) => currentUser && m.userId === currentUser.id) || null,
    [members, currentUser],
  );
  const isCreator = Boolean(group && currentUser && group.creatorId === currentUser.id);
  const isAdmin = Boolean(isCreator || currentMembership?.role === 'ADMIN');

  const fetchJoinRequests = useCallback(async () => {
    if (!group?.id || !group.isPrivate || !isAdmin || !apiClient.groups.listJoinRequests) {
      setJoinRequests([]);
      return;
    }
    setIsLoadingRequests(true);
    try {
      const res = await apiClient.groups.listJoinRequests(group.id);
      if (res.success && Array.isArray(res.data)) {
        setJoinRequests(res.data);
      }
    } catch {
      // Keep existing list on transient errors
    } finally {
      setIsLoadingRequests(false);
    }
  }, [group?.id, group?.isPrivate, isAdmin]);

  useEffect(() => {
    fetchJoinRequests();
  }, [fetchJoinRequests]);

  const handleApproveRequest = async (req: GroupJoinRequestDto) => {
    if (!group || processingRequestId) return;
    setProcessingRequestId(req.id);
    setActionError(null);
    try {
      const res = await apiClient.groups.approveJoinRequest(group.id, req.id);
      if (res.success && res.data) {
        setJoinRequests((prev) => prev.filter((item) => item.id !== req.id));
        onGroupUpdated(res.data.group);
        upsertGroupConversation(res.data.group);
        notify(`Approved ${req.user?.displayName || 'member'}'s join request`);
      } else {
        setActionError(res.error?.message || 'Failed to approve join request');
      }
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleRejectRequest = async (req: GroupJoinRequestDto) => {
    if (!group || processingRequestId) return;
    setProcessingRequestId(req.id);
    setActionError(null);
    try {
      const res = await apiClient.groups.rejectJoinRequest(group.id, req.id);
      if (res.success) {
        setJoinRequests((prev) => prev.filter((item) => item.id !== req.id));
        notify(`Rejected ${req.user?.displayName || 'user'}'s join request`);
      } else {
        setActionError(res.error?.message || 'Failed to reject join request');
      }
    } finally {
      setProcessingRequestId(null);
    }
  };

  const creatorMember = useMemo(
    () => members.find((m) => group && m.userId === group.creatorId) || null,
    [members, group],
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const sorted = [...members].sort((a, b) => {
      if (group && a.userId === group.creatorId) return -1;
      if (group && b.userId === group.creatorId) return 1;
      if (a.role === 'ADMIN' && b.role !== 'ADMIN') return -1;
      if (b.role === 'ADMIN' && a.role !== 'ADMIN') return 1;
      return (a.user.displayName || '').localeCompare(b.user.displayName || '');
    });
    if (!q) return sorted;
    return sorted.filter(
      (m) =>
        m.user.displayName.toLowerCase().includes(q) ||
        m.user.username.toLowerCase().includes(q),
    );
  }, [members, memberSearch, group]);

  // Add members candidates: ONLY accepted chat connections not already in this group
  const addableConnections = useMemo(() => {
    if (!group) return [];
    const existingIds = new Set(members.map((m) => m.userId));
    const seen = new Set<string>();
    const q = addSearch.trim().toLowerCase();

    return acceptedChats
      .map((chat) => getPeerForChat(chat))
      .filter((peer) => {
        if (!peer?.id || peer.id === currentUser?.id) return false;
        if (existingIds.has(peer.id) || seen.has(peer.id)) return false;
        seen.add(peer.id);
        if (!q) return true;
        return (
          (peer.displayName || '').toLowerCase().includes(q) ||
          (peer.username || '').toLowerCase().includes(q)
        );
      });
  }, [acceptedChats, getPeerForChat, group, members, currentUser?.id, addSearch]);

  const startEditing = () => {
    if (!group) return;
    setEditName(group.name);
    setEditDescription(group.description || '');
    setActionError(null);
    setIsEditing(true);
  };

  const handleSaveInfo = async () => {
    if (!group) return;
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setActionError('Group name cannot be empty.');
      return;
    }

    setIsSavingInfo(true);
    setActionError(null);
    try {
      const res = await apiClient.groups.update(group.id, {
        name: trimmedName,
        description: editDescription.trim() || null,
      });
      if (res.success && res.data) {
        onGroupUpdated(res.data);
        upsertGroupConversation(res.data);
        setIsEditing(false);
        notify('Group info updated');
      } else {
        setActionError(res.error?.message || 'Failed to update group info');
      }
    } finally {
      setIsSavingInfo(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !group) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setActionError('Please choose a JPEG, PNG, or WebP image.');
      return;
    }

    setActionError(null);
    setIsUploadingImage(true);
    try {
      const upload = await apiClient.storage.uploadFile(
        file,
        file.name,
        file.type,
        undefined,
        'avatar',
      );
      if (!upload.success || !upload.publicUrl) {
        setActionError(upload.error || 'Failed to upload image');
        return;
      }

      const res = await apiClient.groups.update(group.id, { imageUrl: upload.publicUrl });
      if (res.success && res.data) {
        onGroupUpdated(res.data);
        upsertGroupConversation(res.data);
        notify('Group photo updated');
      } else {
        setActionError(res.error?.message || 'Failed to save group photo');
      }
    } finally {
      setIsUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddMembers = async () => {
    if (!group || selectedToAdd.length === 0) return;
    setIsAddingMembers(true);
    setActionError(null);
    try {
      const res = await apiClient.groups.addMembers(group.id, selectedToAdd);
      if (res.success && res.data) {
        onGroupUpdated(res.data);
        upsertGroupConversation(res.data);
        setSelectedToAdd([]);
        setAddSearch('');
        setShowAddMembers(false);
        notify('Members added to group');
      } else {
        setActionError(res.error?.message || 'Failed to add members');
      }
    } finally {
      setIsAddingMembers(false);
    }
  };

  const handleToggleRole = async (member: GroupMemberDto) => {
    if (!group) return;
    const nextRole = member.role === 'ADMIN' ? 'MEMBER' : 'ADMIN';
    setIsProcessingAction(true);
    setActionError(null);
    try {
      const res = await apiClient.groups.updateMemberRole(group.id, member.userId, nextRole);
      if (res.success && res.data) {
        onGroupUpdated(res.data);
        upsertGroupConversation(res.data);
        notify(
          nextRole === 'ADMIN'
            ? `${member.user.displayName} is now an admin`
            : `${member.user.displayName} is now a member`,
        );
      } else {
        setActionError(res.error?.message || 'Failed to update member role');
      }
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!group || !confirmRemoveMember) return;
    setIsProcessingAction(true);
    setActionError(null);
    try {
      const res = await apiClient.groups.removeMember(group.id, confirmRemoveMember.userId);
      if (res.success && res.data) {
        onGroupUpdated(res.data);
        upsertGroupConversation(res.data);
        notify(`Removed ${confirmRemoveMember.user.displayName}`);
        setConfirmRemoveMember(null);
      } else {
        setActionError(res.error?.message || 'Failed to remove member');
      }
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleConfirmLeave = async () => {
    if (!group) return;
    setIsProcessingAction(true);
    setActionError(null);
    try {
      const res = await apiClient.groups.leave(group.id);
      if (res.success && res.data) {
        removeGroupConversation(group.id);
        setConfirmLeave(false);
        onLeftGroup(res.data);
        notify(`Left ${group.name}`);
      } else {
        setActionError(res.error?.message || 'Failed to leave group');
      }
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!group) return;
    setIsProcessingAction(true);
    setActionError(null);
    try {
      const res = await apiClient.groups.delete(group.id);
      if (res.success) {
        removeGroupConversation(group.id);
        setConfirmDelete(false);
        onDeletedGroup(group.id);
        notify(`Deleted ${group.name}`);
      } else {
        setActionError(res.error?.message || 'Failed to delete group');
      }
    } finally {
      setIsProcessingAction(false);
    }
  };

  return (
    <div
      className={`flex flex-col bg-white h-full overflow-hidden ${
        mode === 'panel' ? 'w-80 xl:w-96 border-l border-slate-100 shrink-0' : 'w-full flex-1'
      }`}
    >
      {/* Header */}
      <div className="h-14 px-4 border-b border-slate-100 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'page' && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 -ml-1.5 rounded-full text-slate-600 hover:bg-slate-100 transition"
              aria-label="Back to group chat"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          <h2 className="font-bold text-sm text-slate-900 truncate">Group Details</h2>
        </div>

        {mode === 'panel' && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            aria-label="Close group details"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {isLoading && !group ? (
          <div className="py-12 flex flex-col items-center gap-2 text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-xs">Loading group details...</span>
          </div>
        ) : error && !group ? (
          <div className="py-10 text-center space-y-3">
            <AlertCircle className="w-6 h-6 text-red-500 mx-auto" />
            <p className="text-xs text-red-600">{error}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : !group ? (
          <div className="py-10 text-center text-xs text-slate-400">Group not found.</div>
        ) : (
          <>
            {actionError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-100 px-3 py-2 text-[11px] text-red-700"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            {/* A. Group Profile Section */}
            <section className="flex flex-col items-center text-center space-y-3 pb-4 border-b border-slate-100">
              <div className="relative">
                <div className="w-20 h-20 rounded-2xl overflow-hidden border border-slate-100 shadow-xs">
                  <UserAvatar
                    src={group.imageUrl}
                    name={group.name}
                    alt={group.name}
                    size={80}
                    fallbackClassName="bg-gradient-to-tr from-indigo-500 to-blue-600 text-white text-2xl"
                  />
                </div>

                {isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingImage}
                      aria-label="Change group photo"
                      className="w-7 h-7 rounded-full bg-blue-600 hover:bg-blue-700 text-white border-2 border-white flex items-center justify-center shadow-xs absolute -bottom-1 -right-1 transition disabled:opacity-60"
                    >
                      {isUploadingImage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </>
                )}
              </div>

              {isEditing ? (
                <div className="w-full space-y-2.5 text-left">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={80}
                    aria-label="Edit group name"
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white text-xs text-slate-900 outline-none"
                  />
                  <textarea
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="Add a description..."
                    aria-label="Edit group description"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white text-xs text-slate-900 outline-none resize-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleSaveInfo}
                      disabled={isSavingInfo || !editName.trim()}
                      className="flex-1 h-8 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1 transition"
                    >
                      {isSavingInfo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Save</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditing(false);
                        setActionError(null);
                      }}
                      className="flex-1 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="w-full space-y-1.5">
                  <div className="flex items-center justify-center gap-1.5">
                    <h3 className="text-base font-bold text-slate-900 break-words">
                      {group.name}
                    </h3>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={startEditing}
                        aria-label="Edit group info"
                        className="p-1 rounded-full text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-blue-600 font-semibold">
                    {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                  </p>
                  {group.description ? (
                    <p className="text-xs text-slate-600 leading-relaxed pt-1 break-words">
                      {group.description}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic pt-0.5">
                      No description provided
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-2 text-[11px] text-slate-400">
                    {group.createdAt && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        <span>Created {formatCreatedDate(group.createdAt)}</span>
                      </span>
                    )}
                    {creatorMember && (
                      <span className="inline-flex items-center gap-1">
                        <Crown className="w-3 h-3 text-amber-500" />
                        <span>by {creatorMember.user.displayName}</span>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* B. Members Section */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-900">
                  Members ({members.length || group.memberCount})
                </h4>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddMembers(true);
                      setActionError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add members</span>
                  </button>
                )}
              </div>

              {members.length > 0 && (
                <div className="h-9 px-3 rounded-xl bg-slate-100/90 flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search members..."
                    aria-label="Search members"
                    className="flex-1 min-w-0 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none"
                  />
                  {memberSearch && (
                    <button
                      type="button"
                      onClick={() => setMemberSearch('')}
                      className="text-slate-400 hover:text-slate-600"
                      aria-label="Clear member search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {members.length === 0 ? (
                <p className="text-[11px] text-slate-400 text-center py-3">
                  Member details are visible to group members.
                </p>
              ) : filteredMembers.length === 0 ? (
                <p className="text-[11px] text-slate-400 text-center py-3">
                  No members match &ldquo;{memberSearch}&rdquo;.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {filteredMembers.map((member) => {
                    const isMemberCreator = member.userId === group.creatorId;
                    const isSelf = Boolean(currentUser && member.userId === currentUser.id);
                    const canManageMember = isAdmin && !isMemberCreator && !isSelf;

                    return (
                      <div
                        key={member.id}
                        className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-slate-50 transition"
                      >
                        <Link
                          href={`/profile/${encodeURIComponent(member.user.username || member.user.id)}`}
                          className="relative shrink-0"
                        >
                          <div className="w-9 h-9 rounded-full overflow-hidden border border-slate-100">
                            <UserAvatar
                              src={member.user.avatar}
                              name={member.user.displayName}
                              alt={member.user.displayName}
                              size={36}
                              fallbackClassName="bg-gradient-to-tr from-[#3b82f6] to-[#7c3aed] text-white text-[11px]"
                            />
                          </div>
                          {member.user.isOnline && (
                            <span
                              title="Online"
                              className="w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white absolute bottom-0 right-0"
                            />
                          )}
                        </Link>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/profile/${encodeURIComponent(member.user.username || member.user.id)}`}
                              className="text-xs font-semibold text-slate-900 hover:underline truncate"
                            >
                              {member.user.displayName}
                              {isSelf ? ' (You)' : ''}
                            </Link>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-slate-400 truncate">
                              @{member.user.username}
                            </span>
                            {isMemberCreator ? (
                              <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded-full shrink-0">
                                Creator
                              </span>
                            ) : member.role === 'ADMIN' ? (
                              <span className="text-[9px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded-full shrink-0">
                                Admin
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <Link
                            href={`/profile/${encodeURIComponent(member.user.username || member.user.id)}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                            aria-label={`View ${member.user.displayName}'s profile`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>

                          {canManageMember && (
                            <>
                              <button
                                type="button"
                                disabled={isProcessingAction}
                                onClick={() => handleToggleRole(member)}
                                title={member.role === 'ADMIN' ? 'Demote to member' : 'Promote to admin'}
                                aria-label={
                                  member.role === 'ADMIN'
                                    ? `Demote ${member.user.displayName}`
                                    : `Promote ${member.user.displayName} to admin`
                                }
                                className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition disabled:opacity-40"
                              >
                                {member.role === 'ADMIN' ? (
                                  <ShieldOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Shield className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isProcessingAction}
                                onClick={() => setConfirmRemoveMember(member)}
                                title="Remove from group"
                                aria-label={`Remove ${member.user.displayName}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition disabled:opacity-40"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* B2. Pending Join Requests (Private Groups, Admins Only) */}
            {isAdmin && group.isPrivate && (
              <section className="pt-3 border-t border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900">
                    Join Requests ({joinRequests.length})
                  </h4>
                  <button
                    type="button"
                    onClick={fetchJoinRequests}
                    disabled={isLoadingRequests}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${isLoadingRequests ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {isLoadingRequests && joinRequests.length === 0 ? (
                  <p className="text-[11px] text-slate-400 text-center py-2">
                    Loading requests...
                  </p>
                ) : joinRequests.length === 0 ? (
                  <p className="text-[11px] text-slate-400 text-center py-2">
                    No pending join requests.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {joinRequests.map((req) => {
                      const isBusy = processingRequestId === req.id;
                      const displayName = req.user?.displayName || req.userId;
                      return (
                        <div
                          key={req.id}
                          className="flex items-center gap-2.5 p-2 rounded-xl border border-slate-100 bg-slate-50/50"
                        >
                          <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 border border-slate-100">
                            <UserAvatar
                              src={req.user?.avatar}
                              name={displayName}
                              alt={displayName}
                              size={32}
                              fallbackClassName="bg-gradient-to-tr from-[#3b82f6] to-[#7c3aed] text-white text-[10px]"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {displayName}
                            </p>
                            {req.user?.username && (
                              <p className="text-[10px] text-slate-400 truncate">
                                @{req.user.username}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleApproveRequest(req)}
                              aria-label={`Approve ${displayName}`}
                              className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold transition disabled:opacity-50"
                            >
                              {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Approve'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRejectRequest(req)}
                              aria-label={`Reject ${displayName}`}
                              className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-semibold transition disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* C. Group Management Section */}
            {group.isMember && (
              <section className="pt-3 border-t border-slate-100 space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Manage Group
                </h4>

                <button
                  type="button"
                  onClick={() => setConfirmLeave(true)}
                  disabled={isProcessingAction}
                  className="w-full py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 transition disabled:opacity-50"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Leave Group</span>
                </button>

                {isCreator && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    disabled={isProcessingAction}
                    className="w-full py-2.5 px-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold flex items-center justify-center gap-2 transition disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete Group</span>
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {/* Add Members Modal (accepted chat connections only) */}
      <ResponsiveDialog
        isOpen={showAddMembers}
        onClose={() => {
          setShowAddMembers(false);
          setSelectedToAdd([]);
          setAddSearch('');
        }}
        maxWidth="md"
        ariaLabel="Add members"
        className="p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm text-slate-900">Add Members</h3>
          <button
            type="button"
            onClick={() => setShowAddMembers(false)}
            className="p-1 rounded-full text-slate-400 hover:text-slate-600"
            aria-label="Close add members dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="h-9 px-3 rounded-xl bg-slate-100 flex items-center gap-2">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={addSearch}
            onChange={(e) => setAddSearch(e.target.value)}
            placeholder="Search accepted chat connections..."
            className="flex-1 min-w-0 bg-transparent text-xs outline-none"
          />
        </div>

        <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
          {addableConnections.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6">
              No available accepted chat connections to add.
            </p>
          ) : (
            addableConnections.map((peer) => {
              const selected = selectedToAdd.includes(peer.id);
              return (
                <button
                  key={peer.id}
                  type="button"
                  onClick={() =>
                    setSelectedToAdd((prev) =>
                      prev.includes(peer.id)
                        ? prev.filter((id) => id !== peer.id)
                        : [...prev, peer.id],
                    )
                  }
                  className={`w-full flex items-center gap-2.5 py-2.5 px-2 rounded-xl text-left transition ${
                    selected ? 'bg-blue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="w-9 h-9 rounded-full overflow-hidden border border-slate-100 shrink-0">
                    <UserAvatar
                      src={peer.avatar}
                      name={peer.displayName}
                      alt={peer.displayName}
                      size={36}
                      fallbackClassName="bg-gradient-to-tr from-[#3b82f6] to-[#7c3aed] text-white text-[11px]"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {peer.displayName}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">@{peer.username}</p>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                      selected
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <button
          type="button"
          onClick={handleAddMembers}
          disabled={selectedToAdd.length === 0 || isAddingMembers}
          className="w-full h-10 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
        >
          {isAddingMembers && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>
            Add{selectedToAdd.length > 0 ? ` (${selectedToAdd.length})` : ''}
          </span>
        </button>
      </ResponsiveDialog>

      {/* Confirm Remove Member Dialog */}
      <ResponsiveDialog
        isOpen={Boolean(confirmRemoveMember)}
        onClose={() => setConfirmRemoveMember(null)}
        maxWidth="sm"
        ariaLabel="Remove member"
        className="p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <h3 className="font-bold text-sm text-slate-900">Remove member?</h3>
          <p className="text-xs text-slate-600">
            Remove <strong>{confirmRemoveMember?.user.displayName}</strong> from{' '}
            <strong>{group?.name}</strong>? They will lose access to this group chat immediately.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setConfirmRemoveMember(null)}
            className="flex-1 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isProcessingAction}
            onClick={handleConfirmRemove}
            className="flex-1 h-9 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            Remove
          </button>
        </div>
      </ResponsiveDialog>

      {/* Confirm Leave Group Dialog */}
      <ResponsiveDialog
        isOpen={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        maxWidth="sm"
        ariaLabel="Leave group"
        className="p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <h3 className="font-bold text-sm text-slate-900">Leave group?</h3>
          <p className="text-xs text-slate-600">
            Are you sure you want to leave <strong>{group?.name}</strong>? Your message history
            will be preserved if you rejoin later.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setConfirmLeave(false)}
            className="flex-1 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isProcessingAction}
            onClick={handleConfirmLeave}
            className="flex-1 h-9 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            Leave Group
          </button>
        </div>
      </ResponsiveDialog>

      {/* Confirm Delete Group Dialog */}
      <ResponsiveDialog
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        maxWidth="sm"
        ariaLabel="Delete group"
        className="p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <h3 className="font-bold text-sm text-slate-900">Delete group permanently?</h3>
          <p className="text-xs text-slate-600">
            This will permanently delete <strong>{group?.name}</strong> and all of its messages
            for every member. This action cannot be undone.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setConfirmDelete(false)}
            className="flex-1 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isProcessingAction}
            onClick={handleConfirmDelete}
            className="flex-1 h-9 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            Delete Group
          </button>
        </div>
      </ResponsiveDialog>
    </div>
  );
}
