'use client';

import React from 'react';
import { X } from 'lucide-react';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { PostCommentsSection } from '@/components/profile/post-comments-section';
import type { Post } from '@/types/post';

interface PostCommentsSheetProps {
  post: Post | null;
  isOpen: boolean;
  onClose: () => void;
}

export function PostCommentsSheet({
  post,
  isOpen,
  onClose,
}: PostCommentsSheetProps) {
  return (
    <ResponsiveDialog
      isOpen={isOpen && Boolean(post)}
      onClose={onClose}
      maxWidth="md"
      ariaLabel="Comments"
      className="p-0 overflow-hidden"
    >
      {post && (
        <div
          data-testid={`post-comments-sheet-${post.id}`}
          className="flex flex-col max-h-[82dvh] min-h-[320px]"
        >
          {/* Sheet Header */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
            <div className="min-w-0">
              <h4 className="font-bold text-sm text-slate-900 leading-tight">
                Comments
              </h4>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                Post by @{post.author.username || post.author.displayName || 'user'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close comments"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Reusable Comments Section */}
          <div className="px-4 sm:px-5 py-4 overflow-y-auto flex-1">
            <PostCommentsSection
              postId={post.id}
              postAuthorId={post.author.id || ''}
              commentCount={post.commentCount}
              canInteract={!post.processingStatus || post.processingStatus === 'READY'}
            />
          </div>
        </div>
      )}
    </ResponsiveDialog>
  );
}
