import type { Metadata } from 'next';
import { ReelsFeedClient } from '@/components/reels/reels-feed-client';

export const metadata: Metadata = {
  title: 'Reels | SocialFeed',
  description: 'Watch short-form vertical Reels on SocialFeed',
};

export default function ReelsPage() {
  return <ReelsFeedClient />;
}
