import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://qzwgshsfovanufuhiqnq.supabase.co';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF6d2dzaHNmb3ZhbnVmdWhpcW5xIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjA5NjUwMTgsImV4cCI6MjA3NjU0MTAxOH0.7V1UZv00WjBijO6PhYNpfWEDHWwSMdUrsw7aOYb0IhQ';

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Supabase URL and Anon Key must be provided.');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

 