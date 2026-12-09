// =====================================================================
// config.js – connects our website to YOUR Supabase project.
//
// Paste your two values from Supabase → Project Settings → API Keys:
//   1. Project URL
//   2. Publishable key  (older projects call it the "anon public" key)
//
// These two values are SAFE to put in front-end code and on GitHub.
// They only let people knock on the door; Row Level Security (our SQL
// policies) decides who may see which rows.
//
// NEVER paste the "secret" / "service_role" key here!
// =====================================================================

const SUPABASE_URL = "https://utqavhfccibocmibbtnq.supabase.co";
const SUPABASE_KEY = "sb_publishable_q8YTqbi9ixCTUwHdxJmqSw_w5P5yxsf";

// "supabase" comes from the Supabase library loaded in each HTML page.
// createClient() gives us one object ("db") we use to talk to Supabase.
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
