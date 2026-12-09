import React from 'react';
import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md min-h-[380px] sm:min-h-[440px] bg-white rounded-3xl p-6 sm:p-8 shadow-card border border-slate-100 flex flex-col items-center justify-center text-center space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Page Not Found</h2>
        <p className="text-xs sm:text-sm text-slate-500">The requested page could not be found.</p>
        <Link
          href="/"
          className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs sm:text-sm font-semibold hover:bg-blue-700 transition"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
