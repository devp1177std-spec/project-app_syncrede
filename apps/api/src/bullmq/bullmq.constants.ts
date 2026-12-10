export const VIDEO_PROCESSING_QUEUE = 'video-processing';
export const NOTIFICATIONS_QUEUE = 'notifications';
export const STORIES_QUEUE = 'stories';

// Notifications Queue Job Names
export const NOTIFICATION_JOBS = {
  NEW_FOLLOWER: 'notification:new_follower',
  FOLLOW_REQUEST: 'notification:follow_request',
  FOLLOW_ACCEPTED: 'notification:follow_accepted',
  VERIFICATION_APPROVED: 'notification:verification_approved',
  VERIFICATION_REJECTED: 'notification:verification_rejected',
} as const;

// Stories Queue Job Names
export const STORY_JOBS = {
  CLEANUP_EXPIRED: 'story:cleanup_expired',
} as const;

export const NOTIFICATIONS_QUEUE_TOKEN = 'BullQueue_notifications';
export const STORIES_QUEUE_TOKEN = 'BullQueue_stories';

