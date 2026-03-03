'use client'

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/services/gmail/supabaseClient';
import { Car, Mail, FileJson, LogOut, Menu, X, Home } from 'lucide-react';

interface NavigationBarProps {
  session: Session | null;
}

const NavigationBar: React.FC<NavigationBarProps> = ({ session }) => {
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const navLinks = [
    { href: '/', label: 'CYEPRO Normalizer', icon: Car, key: 'cyepro-normalizer' },
    { href: '/gmail-leads', label: 'Dashboard', icon: Home, key: 'dashboard' },
    { href: '/gmail-leads/json', label: 'Leads JSON', icon: FileJson, key: 'leads-json' },
    { href: session ? '/logout' : '/gmail-leads', label: session ? 'Logout' : 'Login', icon: session ? LogOut : Mail, key: session ? 'logout' : 'login' },
  ];

  const isActive = (href: string) => {
    if (href === '/') {
      return pathname === '/';
    }
    return pathname === href || (pathname?.startsWith(href) && href !== '/');
  };

  return (
    <nav
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${
        scrolled
          ? 'bg-white/90 dark:bg-black/90 backdrop-blur-xl shadow-lg shadow-black/5 border-b border-white/20 dark:border-white/10'
          : 'bg-white/70 dark:bg-black/70 backdrop-blur-lg border-b border-white/10 dark:border-white/5'
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 md:h-20">
          {/* Logo */}
          <Link 
            href={session ? '/gmail-leads' : '/'} 
            className="flex items-center gap-3 group transition-all duration-300 hover:scale-105"
          >
            <div className="relative">
              <div className="absolute inset-0 bg-primary/20 blur-xl rounded-xl group-hover:bg-primary/30 transition-all duration-300"></div>
              <div className="relative flex h-10 w-10 md:h-12 md:w-12 items-center justify-center rounded-xl bg-primary shadow-lg shadow-primary/30 group-hover:shadow-xl group-hover:shadow-primary/40 transition-all duration-300">
                <Mail className="h-6 w-6 md:h-7 md:w-7 text-primary-foreground group-hover:scale-110 transition-transform duration-300" />
              </div>
            </div>
            <div className="text-left">
              <h1 className="text-base md:text-lg font-semibold tracking-tight text-neutral-900 dark:text-white group-hover:text-primary transition-colors duration-300">
                Gmail Leads Extractor
              </h1>
              <p className="text-xs text-neutral-500 dark:text-neutral-300 hidden sm:block">
                AI-Powered Lead Extraction
              </p>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center gap-2">
            {navLinks.map((link) => {
              const Icon = link.icon;
              const active = isActive(link.href);
              return (
                <Link
                  key={link.key}
                  href={link.href}
                  className={`group flex items-center gap-2 px-4 py-2.5 rounded-xl font-medium text-sm transition-all duration-300 relative overflow-hidden ${
                    active
                      ? 'bg-primary/15 text-primary dark:bg-primary/25 shadow-md shadow-primary/10'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-white/60 dark:hover:bg-white/10 hover:text-primary'
                  }`}
                >
                  {/* Hover effect background */}
                  <span className={`absolute inset-0 bg-linear-to-r from-primary/0 via-primary/10 to-primary/0 transform -translate-x-full group-hover:translate-x-full transition-transform duration-700 ${active ? 'translate-x-0' : ''}`}></span>
                  
                  <Icon className={`relative z-10 w-4 h-4 transition-all duration-300 ${active ? 'scale-110 text-primary' : 'group-hover:scale-110'}`} />
                  <span className="relative z-10">{link.label}</span>
                  
                  {active && (
                    <span className="absolute bottom-0 left-1/2 transform -translate-x-1/2 w-2/3 h-0.5 bg-primary rounded-full shadow-lg shadow-primary/50 animate-pulse" />
                  )}
                </Link>
              );
            })}
          </div>

          {/* Mobile Menu Button */}
          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="md:hidden p-2 rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-white/60 dark:hover:bg-white/10 transition-all duration-300 hover:scale-110"
            aria-label="Toggle menu"
          >
            {isMobileMenuOpen ? (
              <X className="w-6 h-6 transition-transform duration-300 rotate-90" />
            ) : (
              <Menu className="w-6 h-6 transition-transform duration-300" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Menu - Animated Dropdown */}
      <div
        className={`md:hidden transition-all duration-500 ease-in-out overflow-hidden ${
          isMobileMenuOpen
            ? 'max-h-96 opacity-100 border-t border-white/20 dark:border-white/10 bg-white/60 dark:bg-black/60 backdrop-blur-xl'
            : 'max-h-0 opacity-0'
        }`}
      >
        <div className="mx-auto max-w-7xl px-4 py-4 space-y-2">
          {navLinks.map((link, index) => {
            const Icon = link.icon;
            const active = isActive(link.href);
            return (
              <Link
                key={link.key}
                href={link.href}
                onClick={() => setIsMobileMenuOpen(false)}
                className={`group flex items-center gap-4 px-4 py-3.5 rounded-xl font-medium transition-all duration-300 transform ${
                  isMobileMenuOpen ? 'translate-x-0 opacity-100' : 'translate-x-4 opacity-0'
                }`}
                style={{ transitionDelay: `${index * 50}ms` }}
              >
                <div className={`p-2 rounded-lg transition-all duration-300 ${
                  active 
                    ? 'bg-primary/20 text-primary' 
                    : 'bg-white/40 dark:bg-white/5 text-neutral-700 dark:text-neutral-300 group-hover:bg-primary/10 group-hover:text-primary'
                }`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span className={`flex-1 ${
                  active 
                    ? 'text-primary font-semibold' 
                    : 'text-neutral-700 dark:text-neutral-300 group-hover:text-primary'
                }`}>
                  {link.label}
                </span>
                {active && (
                  <div className="h-full w-1 bg-primary rounded-full"></div>
                )}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
};

export default NavigationBar;
