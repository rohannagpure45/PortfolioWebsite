import { createClient } from "@supabase/supabase-js"

// The post shape, including `tickers` (portfolio holdings a post is about;
// /portfolio pins a tagged post as "My take" above that holding's news).
export type { BlogPost } from "@/lib/posts"

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

// Only create the client if environment variables are present
// (used by the crossword leaderboard API).
export const supabase = (supabaseUrl && supabaseAnonKey)
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null

// Blog posts come from content/posts/*.md (see lib/posts.ts). These
// re-exports keep the existing `@/lib/supabaseClient` imports working.
export { getBlogPosts, getBlogPostBySlug } from "@/lib/posts"
