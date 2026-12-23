'use client';

import React, { forwardRef } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  leftIcon?: React.ReactNode;
  rightAdornment?: React.ReactNode;
  error?: string;
  helperText?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className = '',
      type = 'text',
      label,
      leftIcon,
      rightAdornment,
      error,
      helperText,
      id,
      ...props
    },
    ref,
  ) => {
    const inputId = id || props.name;

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-xs font-semibold text-slate-700"
          >
            {label}
          </label>
        )}
        <div
          className={`flex items-center gap-2 w-full h-11 px-3 bg-white border rounded-xl transition-colors focus-within:ring-2 focus-within:ring-blue-600/20 focus-within:border-blue-600 ${
            error
              ? 'border-red-500 focus-within:border-red-500 focus-within:ring-red-500/20'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          {leftIcon && (
            <div className="flex items-center justify-center text-slate-400 pointer-events-none shrink-0">
              {leftIcon}
            </div>
          )}
          <input
            id={inputId}
            ref={ref}
            type={type}
            className={`flex-1 min-w-0 h-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-50 disabled:bg-slate-50 ${className}`}
            {...props}
          />
          {rightAdornment && (
            <div className="flex items-center justify-center shrink-0">
              {rightAdornment}
            </div>
          )}
        </div>
        {error ? (
          <p className="text-xs text-red-500 font-medium pl-0.5">{error}</p>
        ) : helperText ? (
          <p className="text-xs text-slate-500 pl-0.5">{helperText}</p>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';
