// ============================================================
// SUPABASE CLIENT
// Replace SUPABASE_PUBLISHABLE_KEY with the Publishable key
// from your Supabase project. Never put a service_role key here.
// ============================================================

const SUPABASE_URL = 'https://xzcxcibpimojqwibpywe.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_YDs01SHXNJ5-h89G7dloFg_mJUk0lh9';

if (!window.supabase?.createClient) {
  throw new Error('Supabase JS library is not loaded. Check the CDN script in the HTML files.');
}

const supabase = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);

export { supabase, SUPABASE_URL };
export default supabase;
