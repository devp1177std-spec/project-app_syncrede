export default function ReelsLoading() {
  return (
    <div className="flex-1 flex items-center justify-center bg-black md:bg-slate-950 h-[calc(100dvh-56px)] md:h-[100dvh] md:py-5 md:px-6">
      <div className="w-full h-full md:h-[min(852px,calc(100dvh-2.5rem))] md:w-[410px] lg:w-[420px] md:rounded-[32px] bg-slate-900 animate-pulse relative overflow-hidden">
        <div className="absolute top-4 left-5 h-6 w-20 rounded-md bg-white/10" />
        <div className="absolute bottom-6 left-4 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-white/15" />
            <div className="h-3.5 w-24 rounded bg-white/15" />
          </div>
          <div className="h-3 w-52 rounded bg-white/10" />
          <div className="h-3 w-36 rounded bg-white/10" />
        </div>
      </div>
    </div>
  );
}
