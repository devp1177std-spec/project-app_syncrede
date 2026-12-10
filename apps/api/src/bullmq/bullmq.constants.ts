export const VIDEO_PROCESSING_QUEUE = 'video-processing';
export const NOTIFICATIONS_QUEUE = 'notifications';
export const STORIES_QUEUE = 'stories';
export const MAINTENANCE_QUEUE = 'maintenance';

// Notifications Queue Job Names
export const NOTIFICATION_JOBS = {
  NEW_FOLLOWER: 'notification:new_follower',
  FOLLOW_REQUEST: 'notification:follow_request',
  FOLLOW_ACCEPTED: 'notification:follow_accepted',
  VERIFICATION_APPROVED: 'notification:verification_approved',
  VERIFICATION_REJECTED: 'notification:verification_rejected',
  POST_LIKED: 'notification:post_liked',
  POST_COMMENTED: 'notification:post_commented',
  POST_READY: 'notification:post_ready',
  POST_FAILED: 'notification:post_failed',
  LIVE_STARTED: 'notification:live_started',
} as const;

// Stories Queue Job Names
export const STORY_JOBS = {
  CLEANUP_EXPIRED: 'story:cleanup_expired',
} as const;

// Video Processing Queue Job Names
export const VIDEO_PROCESSING_JOBS = {
  PROCESS_VIDEO: 'video:process',
} as const;

// Maintenance Queue Job Names
export const MAINTENANCE_JOBS = {
  POST_PURGE_MEDIA: 'post:purge_media',
  FAIL_STUCK_PROCESSING: 'post:fail_stuck_processing',
  CLEANUP_ORPHANS: 'storage:cleanup_orphans',
} as const;

export const VIDEO_PROCESSING_QUEUE_TOKEN = 'BullQueue_video-processing';
export const NOTIFICATIONS_QUEUE_TOKEN = 'BullQueue_notifications';
export const STORIES_QUEUE_TOKEN = 'BullQueue_stories';
export const MAINTENANCE_QUEUE_TOKEN = 'BullQueue_maintenance';

