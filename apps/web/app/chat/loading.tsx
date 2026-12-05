import { MobileShell } from '@/components/mobile-shell';
import { PageLoader } from '@/components/ui/loader';

export default function ChatLoading() {
  return (
    <MobileShell bgWhite showNavigationLoader={false}>
      <PageLoader label="Loading chat..." />
    </MobileShell>
  );
}
