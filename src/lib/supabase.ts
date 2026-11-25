import { createClient } from '@supabase/supabase-js';

// Public Supabase publishable key. Row-level security remains the security boundary.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://uozukxwezkqpfhjlzwjz.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
