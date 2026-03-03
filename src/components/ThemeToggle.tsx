'use client';

import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';

const STORAGE_KEY = 'theme-preference';

type ThemeMode = 'light' | 'dark';

const applyTheme = (mode: ThemeMode) => {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
};

export function ThemeToggle() {
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<ThemeMode>('dark');

  useEffect(() => {
    const stored = (typeof window !== 'undefined' && localStorage.getItem(STORAGE_KEY)) as ThemeMode | null;
    const initialMode: ThemeMode = stored || 'dark';
    setMode(initialMode);
    applyTheme(initialMode);
    setMounted(true);
  }, []);

  const toggleTheme = () => {
    const nextMode: ThemeMode = mode === 'dark' ? 'light' : 'dark';
    setMode(nextMode);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, nextMode);
    }
    applyTheme(nextMode);
  };

  if (!mounted) return null;

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={toggleTheme}
      aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      className="flex items-center gap-2 border border-transparent text-neutral-600 hover:border-neutral-300 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:border-white/20 dark:hover:bg-white/10"
    >
      {mode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      <span className="text-xs uppercase tracking-[0.2em]">{mode === 'dark' ? 'Light' : 'Dark'}</span>
    </Button>
  );
}
