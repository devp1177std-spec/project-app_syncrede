import { MobileShell } from '@/components/mobile-shell';
import { PageLoader } from '@/components/ui/loader';

export default function CreateLoading() {
  return (
    <MobileShell bgWhite showNavigationLoader={false}>
      <PageLoader label="Loading..." />
    </MobileShell>
  );
}
