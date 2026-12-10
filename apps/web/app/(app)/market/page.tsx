'use client';

import React from 'react';
import { ShoppingBag, ShieldCheck, MessageSquare } from 'lucide-react';
import { HeaderBrand } from '@/components/header-brand';
import { Button } from '@/components/ui/button';

export default function MarketPage() {
  return (
    <div className="flex-1 flex flex-col bg-white">
      <div className="w-full max-w-4xl mx-auto flex-1 flex flex-col p-4 md:p-6">
        <div className="md:hidden">
          <HeaderBrand />
        </div>

        <div className="flex-1 flex flex-col items-center justify-center text-center p-4 sm:p-8 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shadow-inner">
            <ShoppingBag className="w-8 h-8" />
          </div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
            Community Marketplace
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 max-w-sm md:max-w-md leading-relaxed">
            Buy, sell, and trade with verified local members. Safe escrow and peer-to-peer messaging.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-2.5">
            <Button className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm h-10 px-5">
              List an Item
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-2xl pt-6 text-left">
            <div className="p-4 rounded-2xl border border-slate-100 bg-slate-50/60 space-y-1.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h2 className="text-xs font-bold text-slate-900">Verified Sellers</h2>
              <p className="text-[11px] text-slate-500">Trade directly with identity-verified community members.</p>
            </div>
            <div className="p-4 rounded-2xl border border-slate-100 bg-slate-50/60 space-y-1.5">
              <ShoppingBag className="w-5 h-5 text-blue-600" />
              <h2 className="text-xs font-bold text-slate-900">Safe Escrow</h2>
              <p className="text-[11px] text-slate-500">Funds stay protected until handoff or delivery confirmation.</p>
            </div>
            <div className="p-4 rounded-2xl border border-slate-100 bg-slate-50/60 space-y-1.5">
              <MessageSquare className="w-5 h-5 text-indigo-600" />
              <h2 className="text-xs font-bold text-slate-900">Direct Chat</h2>
              <p className="text-[11px] text-slate-500">Coordinate pickup or shipping in real time via SocialFeed Chat.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
