'use client';

import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  status?: 'success' | 'warning' | 'error' | 'info';
  className?: string;
}

const palette = {
  success: {
    text: 'text-emerald-600 dark:text-emerald-200',
    border: 'border-emerald-200 dark:border-emerald-500/40',
    background: 'bg-emerald-50 dark:bg-emerald-500/10',
    subtitle: 'text-emerald-700 dark:text-emerald-300/80'
  },
  warning: {
    text: 'text-amber-600 dark:text-yellow-200',
    border: 'border-amber-200 dark:border-yellow-500/40',
    background: 'bg-amber-50 dark:bg-yellow-500/10',
    subtitle: 'text-amber-700 dark:text-yellow-300/80'
  },
  error: {
    text: 'text-red-600 dark:text-red-200',
    border: 'border-red-200 dark:border-red-500/40',
    background: 'bg-red-50 dark:bg-red-500/10',
    subtitle: 'text-red-700 dark:text-red-300/80'
  },
  info: {
    text: 'text-blue-600 dark:text-blue-200',
    border: 'border-blue-200 dark:border-blue-500/40',
    background: 'bg-blue-50 dark:bg-blue-500/10',
    subtitle: 'text-blue-700 dark:text-blue-300/80'
  }
} as const;

export function MetricCard({ 
  title, 
  value, 
  subtitle, 
  status = 'info',
  className 
}: MetricCardProps) {
  const theme = palette[status];
  return (
    <Card className={cn(
      "border transition-all duration-200 hover:shadow-[var(--shadow-md)]",
      theme.background,
      theme.border,
      className
    )}>
      <CardContent className="p-4 text-center text-neutral-900 dark:text-white">
        <div className={cn("mb-1 text-2xl font-bold", theme.text)}>
          {value}
        </div>
        <div className="mb-1 text-sm font-medium text-neutral-700 dark:text-neutral-100">
          {title}
        </div>
        {subtitle && (
          <div className={cn("text-xs", theme.subtitle)}>
            {subtitle}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
