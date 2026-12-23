import type { Metadata } from 'next';
import { ReelsFeedClient } from '@/components/reels/reels-feed-client';
import { INITIAL_REELS } from '@/lib/reels-data';

export const metadata: Metadata = {
  title: 'Reels | SocialFeed',
  description: 'Watch short-form vertical Reels on SocialFeed',
};

export default function ReelsPage() {
  return <ReelsFeedClient initialReels={INITIAL_REELS} />;
}
