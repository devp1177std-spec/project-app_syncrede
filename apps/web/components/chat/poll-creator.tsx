'use client';

import React, { useState } from 'react';
import { BarChart3, Plus, Trash2, X } from 'lucide-react';
import type { CreateChatPollInputDto } from '@social/types';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';

interface PollCreatorProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (poll: CreateChatPollInputDto) => Promise<void> | void;
  isSubmitting?: boolean;
}

export function PollCreator({
  isOpen,
  onClose,
  onSubmit,
  isSubmitting = false,
}: PollCreatorProps) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [showResults, setShowResults] = useState(true);
  const [allowVoteChange, setAllowVoteChange] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setQuestion('');
    setOptions(['', '']);
    setAllowMultiple(false);
    setShowResults(true);
    setAllowVoteChange(true);
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleAddOption = () => {
    if (options.length >= 10) return;
    setOptions((prev) => [...prev, '']);
  };

  const handleRemoveOption = (index: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedQ = question.trim();
    const cleanOptions = options.map((o) => o.trim()).filter(Boolean);

    if (!trimmedQ) {
      setError('Please enter a poll question.');
      return;
    }
    if (cleanOptions.length < 2) {
      setError('Please provide at least 2 answer options.');
      return;
    }
    setError(null);
    await onSubmit({
      question: trimmedQ,
      options: cleanOptions,
      allowMultiple,
      showResults,
      allowVoteChange,
    });
    reset();
    onClose();
  };

  return (
    <ResponsiveDialog
      isOpen={isOpen}
      onClose={handleClose}
      maxWidth="md"
      ariaLabel="Create a poll"
      className="p-5"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <BarChart3 className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-base text-slate-900">Create Poll</h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close poll creator"
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700">Question</label>
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
            placeholder="Ask a question..."
            className="w-full h-10 px-3 rounded-xl bg-slate-100 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 border border-transparent focus:border-blue-400"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-700">Options</label>
            <span className="text-[10px] text-slate-400">{options.length}/10</span>
          </div>
          <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => {
                    const next = [...options];
                    next[idx] = e.target.value;
                    setOptions(next);
                  }}
                  maxLength={100}
                  placeholder={`Option ${idx + 1}`}
                  className="flex-1 h-9 px-3 rounded-xl bg-slate-100 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 border border-transparent focus:border-blue-400"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveOption(idx)}
                    aria-label={`Remove option ${idx + 1}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          {options.length < 10 && (
            <button
              type="button"
              onClick={handleAddOption}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 pt-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add option</span>
            </button>
          )}
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200/70 divide-y divide-slate-200/60">
          <label className="flex items-center justify-between px-3 py-2.5 cursor-pointer">
            <span className="text-xs font-medium text-slate-800">Allow multiple answers</span>
            <input
              type="checkbox"
              checked={allowMultiple}
              onChange={(e) => setAllowMultiple(e.target.checked)}
              className="w-4 h-4 accent-blue-600 rounded"
            />
          </label>
          <label className="flex items-center justify-between px-3 py-2.5 cursor-pointer">
            <span className="text-xs font-medium text-slate-800">Show results</span>
            <input
              type="checkbox"
              checked={showResults}
              onChange={(e) => setShowResults(e.target.checked)}
              className="w-4 h-4 accent-blue-600 rounded"
            />
          </label>
          <label className="flex items-center justify-between px-3 py-2.5 cursor-pointer">
            <span className="text-xs font-medium text-slate-800">Allow changing vote</span>
            <input
              type="checkbox"
              checked={allowVoteChange}
              onChange={(e) => setAllowVoteChange(e.target.checked)}
              className="w-4 h-4 accent-blue-600 rounded"
            />
          </label>
        </div>

        {error && <p className="text-xs text-red-600 font-medium">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={handleClose}
            className="h-9 px-4 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition"
          >
            {isSubmitting ? 'Creating...' : 'Create Poll'}
          </button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
