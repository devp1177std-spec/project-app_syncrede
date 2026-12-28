export const VIDEO_PROCESSING_QUEUE = 'video-processing';
export const NOTIFICATIONS_QUEUE = 'notifications';
export const STORIES_QUEUE = 'stories';
export const MAINTENANCE_QUEUE = 'maintenance';
export const REC_EVENTS_QUEUE = 'rec-events';
export const REC_ANALYTICS_QUEUE = 'rec-analytics';
export const REC_MAINTENANCE_QUEUE = 'rec-maintenance';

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
  EXPORT_VIDEO: 'story:export_video',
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

// Recommendation Queue Job Names
export const REC_JOBS = {
  PROCESS_EVENT_BATCH: 'rec:process_event_batch',
  AGGREGATE_DAILY: 'rec:aggregate_daily',
  TAKE_SNAPSHOTS: 'rec:take_snapshots',
  CLOSE_STALE_SESSIONS: 'rec:close_stale_sessions',
  REBUILD_PROFILES_BATCH: 'rec:rebuild_profiles_batch',
  RECOMPUTE_TRENDING: 'rec:recompute_trending',
  RETENTION_CLEANUP: 'rec:retention_cleanup',
} as const;

export const VIDEO_PROCESSING_QUEUE_TOKEN = 'BullQueue_video-processing';
export const NOTIFICATIONS_QUEUE_TOKEN = 'BullQueue_notifications';
export const STORIES_QUEUE_TOKEN = 'BullQueue_stories';
export const MAINTENANCE_QUEUE_TOKEN = 'BullQueue_maintenance';
export const REC_EVENTS_QUEUE_TOKEN = 'BullQueue_rec-events';
export const REC_ANALYTICS_QUEUE_TOKEN = 'BullQueue_rec-analytics';
export const REC_MAINTENANCE_QUEUE_TOKEN = 'BullQueue_rec-maintenance';

