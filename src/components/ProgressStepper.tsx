'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { Check } from 'lucide-react';

interface ProgressStepperProps {
  currentStep: number;
  totalSteps?: number;
}

const stepLabels = [
  "Upload",
  "Analyze", 
  "Process",
  "Review",
  "Export"
];

export function ProgressStepper({ currentStep, totalSteps = 5 }: ProgressStepperProps) {
  return (
    <div className="w-full max-w-5xl mx-auto mb-8 px-2">
      <div className="flex items-center justify-between gap-6">
        {stepLabels.slice(0, totalSteps).map((label, index) => {
          const isCompleted = index < currentStep;
          const isActive = index === currentStep;
          const cardClass = cn(
            "relative flex w-full flex-col items-center rounded-2xl border px-5 py-5 transition-all duration-200",
            isActive
              ? "border-primary bg-white text-primary shadow-lg dark:bg-primary/15 dark:text-primary"
              : isCompleted
              ? "border-primary/60 bg-white text-primary dark:bg-white/10 dark:text-primary"
              : "border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-white/10 dark:bg-white/4 dark:text-neutral-400"
          );
          const chipClass = cn(
            "mb-3 flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold transition-all duration-200",
            isActive || isCompleted
              ? "bg-primary text-primary-foreground"
              : "bg-neutral-200 text-neutral-500 dark:bg-white/10 dark:text-neutral-400"
          );

          return (
            <div key={label} className="flex flex-1 items-center gap-6">
              <div className={cardClass}>
                <div className={chipClass}>
                  {isCompleted && !isActive ? <Check className="h-4 w-4" /> : index + 1}
                </div>
                <span className="text-[0.75rem] font-semibold uppercase tracking-[0.25em] leading-none">
                  {label}
                </span>
              </div>
              {index < totalSteps - 1 && (
                <div
                  className={cn(
                    "hidden flex-1 items-center sm:flex",
                    index < currentStep ? "text-primary" : "text-neutral-300 dark:text-white/15"
                  )}
                >
                  <span className="h-[2px] w-full rounded-full bg-current" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
