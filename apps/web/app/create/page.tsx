import type { Metadata } from 'next';
import { MobileShell } from '@/components/mobile-shell';
import { CreateCameraView } from '@/components/create/create-camera-view';

export const metadata: Metadata = {
  title: 'Create | SocialFeed',
  description: 'Create a new post or story on SocialFeed',
};

export default function CreatePage() {
  return (
    <MobileShell
      bgWhite={false}
      statusBarWhite={true}
      homeIndicatorWhite={true}
      indicatorOverlay={true}
      className="p-0 overflow-hidden relative"
    >
      <CreateCameraView />
    </MobileShell>
  );
}

