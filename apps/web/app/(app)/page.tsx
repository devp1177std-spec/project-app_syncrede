import React from 'react';
import { cookies } from 'next/headers';
import { HomeFeedClient } from '@/components/home-feed-client';

export default async function HomePage() {
  const cookieStore = await cookies();
  const hasSessionCookie = Boolean(cookieStore.get('__session')?.value);

  return <HomeFeedClient hasSessionCookie={hasSessionCookie} />;
}
