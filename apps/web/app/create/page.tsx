import type { Metadata } from 'next';
import { CreateCameraView } from '@/components/create/create-camera-view';

export const metadata: Metadata = {
  title: 'Create | SocialFeed',
  description: 'Create a Story, Post, Reel, or Live stream on SocialFeed',
};

export default function CreatePage() {
  return (
    <div className="min-h-[100dvh] h-[100dvh] w-full bg-[#0a0a0c] flex items-center justify-center md:p-6 overflow-hidden">
      <div className="w-full h-full md:h-[min(860px,92dvh)] md:max-w-[440px] bg-[#4b5868] md:rounded-[44px] md:border-2 md:border-[#1c212b] md:shadow-[0px_20px_40px_-8px_rgba(0,0,0,0.4)] overflow-hidden relative flex flex-col">
        <CreateCameraView />
      </div>
    </div>
  );
}
