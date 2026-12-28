import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const spinnerVariants = cva('animate-spin motion-reduce:animate-none shrink-0', {
  variants: {
    size: {
      xs: 'w-3 h-3',
      sm: 'w-4 h-4',
      md: 'w-6 h-6',
      lg: 'w-8 h-8',
    },
    tone: {
      default: 'text-current',
      primary: 'text-blue-600',
      indigo: 'text-indigo-600',
      muted: 'text-slate-400',
      white: 'text-white',
    },
  },
  defaultVariants: {
    size: 'sm',
    tone: 'default',
  },
});

export interface SpinnerProps
  extends Omit<React.SVGAttributes<SVGSVGElement>, 'color'>,
    VariantProps<typeof spinnerVariants> {
  label?: string;
  decorative?: boolean;
}

export function Spinner({
  className,
  size,
  tone,
  label = 'Loading',
  decorative = false,
  ...props
}: SpinnerProps) {
  if (decorative) {
    return (
      <Loader2
        aria-hidden="true"
        className={cn(spinnerVariants({ size, tone, className }))}
        {...props}
      />
    );
  }

  return (
    <span
      role="status"
      aria-label={label}
      className="inline-flex items-center justify-center shrink-0"
    >
      <Loader2
        aria-hidden="true"
        className={cn(spinnerVariants({ size, tone, className }))}
        {...props}
      />
      <span className="sr-only">{label}</span>
    </span>
  );
}
