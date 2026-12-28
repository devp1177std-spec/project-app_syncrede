import { PageLoader } from '@/components/ui/loader';

export default function AdminLoading() {
  return (
    <PageLoader
      label="Loading admin panel..."
      spinnerTone="indigo"
      minHeightClassName="min-h-[420px]"
      className="bg-slate-50"
    />
  );
}
