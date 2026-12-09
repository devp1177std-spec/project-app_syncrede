'use client';

import React, { useState, useEffect } from 'react';
import { X, Check, BarChart2, Trash2, Plus } from 'lucide-react';

export interface PollStickerData {
  id?: string;
  question: string;
  optionA: string;
  optionB: string;
  votesA: number;
  votesB: number;
  isActive: boolean;
  x?: number;
  y?: number;
}

interface PollStickerModalProps {
  isOpen: boolean;
  initialData: PollStickerData;
  onSave: (data: PollStickerData) => void;
  onClose: () => void;
}

export function PollStickerModal({
  isOpen,
  initialData,
  onSave,
  onClose,
}: PollStickerModalProps) {
  const [question, setQuestion] = useState(initialData.question || 'Poll button');
  const [optionA, setOptionA] = useState(initialData.optionA || 'Yes');
  const [optionB, setOptionB] = useState(initialData.optionB || 'No');

  useEffect(() => {
    if (isOpen) {
      setQuestion(initialData.question || 'Poll button');
      setOptionA(initialData.optionA || 'Yes');
      setOptionB(initialData.optionB || 'No');
    }
  }, [isOpen, initialData]);

  if (!isOpen) return null;

  const handleSave = () => {
    onSave({
      question: question.trim() || 'Poll button',
      optionA: optionA.trim() || 'Yes',
      optionB: optionB.trim() || 'No',
      votesA: initialData.votesA || 0,
      votesB: initialData.votesB || 0,
      isActive: true,
    });
    onClose();
  };

  const handleRemove = () => {
    onSave({
      question: 'Poll button',
      optionA: 'Yes',
      optionB: 'No',
      votesA: 0,
      votesB: 0,
      isActive: false,
    });
    onClose();
  };

  return (
    <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-md flex flex-col justify-end text-white animate-in fade-in duration-200">
      <div className="flex-1" onClick={onClose} />

      <div className="bg-[#1c1c1e] border-t border-white/10 rounded-t-3xl max-h-[85%] flex flex-col overflow-hidden shadow-2xl p-4 xs:p-5 pb-safe animate-in slide-in-from-bottom duration-200">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-blue-600/30 text-blue-400 flex items-center justify-center">
              <BarChart2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-sm">Interactive Poll</h3>
              <p className="text-[11px] text-white/50">Ask followers to vote on two options</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 flex items-center justify-center transition"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>

        {/* Live Sticker Preview */}
        <div className="my-4 flex flex-col items-center justify-center p-4 bg-white/5 rounded-2xl border border-white/10">
          <span className="text-[10px] text-white/50 mb-2 uppercase tracking-wider font-semibold">Live Preview</span>
          <div className="w-full max-w-[240px] bg-white/95 backdrop-blur-md text-slate-800 p-3 rounded-2xl shadow-lg border border-slate-200/50">
            <div className="flex items-center gap-1.5 mb-2 font-semibold text-xs text-center justify-center text-slate-900">
              <BarChart2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span className="truncate">{question || 'Poll button'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center text-xs font-medium">
              <div className="py-2 px-1 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 truncate">
                {optionA || 'Yes'}
              </div>
              <div className="py-2 px-1 rounded-xl bg-purple-50 text-purple-700 border border-purple-200 truncate">
                {optionB || 'No'}
              </div>
            </div>
          </div>
        </div>

        {/* Inputs */}
        <div className="space-y-3 overflow-y-auto no-scrollbar">
          <div>
            <label className="text-xs font-semibold text-white/80 block mb-1">Poll Question</label>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Which design looks cleaner?"
              maxLength={80}
              className="w-full bg-white/10 border border-white/15 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] font-medium text-white/70 block mb-1">Option 1</label>
              <input
                type="text"
                value={optionA}
                onChange={(e) => setOptionA(e.target.value)}
                placeholder="Yes"
                maxLength={30}
                className="w-full bg-white/10 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-white/70 block mb-1">Option 2</label>
              <input
                type="text"
                value={optionB}
                onChange={(e) => setOptionB(e.target.value)}
                placeholder="No"
                maxLength={30}
                className="w-full bg-white/10 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 pt-5 mt-auto">
          {initialData.isActive && (
            <button
              type="button"
              onClick={handleRemove}
              className="flex-1 py-2.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 text-red-400 text-xs font-semibold flex items-center justify-center gap-1.5 border border-red-500/30 active:scale-98 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            className="flex-2 w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-lg shadow-blue-600/30 active:scale-98 transition"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>Apply Poll</span>
          </button>
        </div>
      </div>
    </div>
  );
}

