'use client';

import {
  StoryTextOverlayDto,
  StoryStickerDto,
  StoryAudioDto,
  StoryBackgroundDto,
} from '@social/types';

export interface StoryDraft {
  mediaBlob?: Blob | null;
  mediaType: 'image' | 'video' | 'text';
  textOverlays?: StoryTextOverlayDto[] | null;
  stickers?: StoryStickerDto[] | null;
  audio?: StoryAudioDto | null;
  background?: StoryBackgroundDto | null;
  poll?: {
    question: string;
    optionA: string;
    optionB: string;
  } | null;
  savedAt: number;
}

const DB_NAME = 'social_feed_drafts';
const DB_VERSION = 1;
const STORE_NAME = 'story_media';
const METADATA_KEY = 'social_story_draft_meta';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB not supported'));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveStoryDraft(draft: StoryDraft): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    // 1. Save media Blob to IndexedDB
    if (draft.mediaBlob) {
      const db = await openDB();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(draft.mediaBlob, 'current_story_media');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    // 2. Save metadata to localStorage
    const meta = {
      mediaType: draft.mediaType,
      textOverlays: draft.textOverlays,
      stickers: draft.stickers,
      audio: draft.audio,
      background: draft.background,
      poll: draft.poll,
      savedAt: Date.now(),
      hasBlob: Boolean(draft.mediaBlob),
    };
    localStorage.setItem(METADATA_KEY, JSON.stringify(meta));
  } catch (e) {
    console.warn('[Drafts] Failed to save story draft:', e);
  }
}

export async function getStoryDraft(): Promise<StoryDraft | null> {
  if (typeof window === 'undefined') return null;

  try {
    const rawMeta = localStorage.getItem(METADATA_KEY);
    if (!rawMeta) return null;

    const meta = JSON.parse(rawMeta);

    // Draft expires after 48 hours
    if (Date.now() - meta.savedAt > 48 * 60 * 60 * 1000) {
      await clearStoryDraft();
      return null;
    }

    let mediaBlob: Blob | null = null;
    if (meta.hasBlob) {
      try {
        const db = await openDB();
        mediaBlob = await new Promise<Blob | null>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const request = store.get('current_story_media');
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => resolve(null);
        });
      } catch {
        mediaBlob = null;
      }
    }

    return {
      mediaBlob,
      mediaType: meta.mediaType || 'image',
      textOverlays: meta.textOverlays,
      stickers: meta.stickers,
      audio: meta.audio,
      background: meta.background,
      poll: meta.poll,
      savedAt: meta.savedAt,
    };
  } catch (e) {
    console.warn('[Drafts] Error loading draft:', e);
    return null;
  }
}

export async function clearStoryDraft(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    localStorage.removeItem(METADATA_KEY);
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete('current_story_media');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore cleanup errors
  }
}

