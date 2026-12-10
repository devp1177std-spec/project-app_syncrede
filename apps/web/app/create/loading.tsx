import { MobileShell } from '@/components/mobile-shell';
import { Spinner } from '@/components/ui/spinner';

export default function CreateLoading() {
  return (
    <MobileShell bgWhite>
      <div className="flex-1 flex flex-col items-center justify-center gap-3">
        <Spinner size="md" tone="primary" label="Loading camera" />
        <span className="text-xs font-medium text-slate-500">Loading...</span>
      </div>
    </MobileShell>
  );
}
