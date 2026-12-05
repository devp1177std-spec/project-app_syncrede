import React from 'react';
import { cookies } from 'next/headers';
import { HomeFeedClient } from '@/components/home-feed-client';
import { INITIAL_POSTS } from '@/lib/feed-data';
import { USER_STORIES } from '@/lib/stories-data';

export default async function HomePage() {
  const cookieStore = await cookies();
  const hasSessionCookie = Boolean(cookieStore.get('__session')?.value);

  return (
    <HomeFeedClient
      initialPosts={INITIAL_POSTS}
      initialStories={USER_STORIES}
      hasSessionCookie={hasSessionCookie}
    />
  );
}
