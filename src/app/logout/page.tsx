'use client'

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/services/gmail/supabaseClient';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function LogoutPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const router = useRouter();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (!session) {
        router.push('/gmail-leads');
      }
    });
  }, [router]);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await supabase.auth.signOut();
      router.push('/gmail-leads');
    } catch (error) {
      console.error('Logout error:', error);
      alert('Error logging out. Please try again.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  if (!session) {
    return null; // Will redirect
  }

  return (
    <div className="min-h-screen bg-linear-to-b from-[#f5f5f5] via-white to-white text-neutral-900 transition-colors dark:from-[#0f0f0f] dark:via-[#141414] dark:to-black dark:text-white">
      <main className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="max-w-md mx-auto">
          <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-xl border border-gray-200 dark:border-gray-700 p-8 text-center">
            <div className="flex items-center justify-center mb-6">
              <div className="p-4 bg-primary/10 rounded-full">
                <LogOut className="w-12 h-12 text-primary" />
              </div>
            </div>
            
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
              Sign Out
            </h1>
            <p className="text-gray-600 dark:text-gray-400 mb-8">
              Are you sure you want to sign out? You'll need to sign in again to access your account.
            </p>

            <div className="space-y-4">
              <Button
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="w-full bg-primary text-white hover:bg-primary/90 py-6 text-lg font-semibold"
                size="lg"
              >
                {isLoggingOut ? (
                  <>
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                    Signing out...
                  </>
                ) : (
                  <>
                    <LogOut className="w-5 h-5 mr-2" />
                    Sign Out
                  </>
                )}
              </Button>

              <Button
                onClick={() => router.back()}
                variant="outline"
                className="w-full border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
                size="lg"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

