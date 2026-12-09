import type { Metadata } from 'next';
import { CreateCameraView } from '@/components/create/create-camera-view';

export const metadata: Metadata = {
  title: 'Create | SocialFeed',
  description: 'Create a new post or story on SocialFeed',
};

export default function CreatePage() {
  return (
    <div className="min-h-[100dvh] h-[100dvh] w-full bg-[#0a0a0c] flex items-center justify-center md:p-6 overflow-hidden">
      <div className="w-full h-full md:h-[min(860px,92dvh)] md:max-w-[440px] bg-black md:rounded-[36px] md:border md:border-slate-800/80 md:shadow-2xl overflow-hidden relative flex flex-col">
        <CreateCameraView />
      </div>
    </div>
  );
}
