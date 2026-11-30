import { createClient } from "@supabase/supabase-js"
import { getAllPosts, getPostBySlug } from "@/lib/posts"

// The post shape, including `tickers` (portfolio holdings a post is about;
// /portfolio pins a tagged post as "My take" above that holding's news).
export type { BlogPost } from "@/lib/posts"

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

// Only create the client if environment variables are present
export const supabase = (supabaseUrl && supabaseAnonKey)
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null

// Blog posts live in content/posts/*.md (see lib/posts.ts). The Supabase
// blog_posts table is still consulted first when configured, and file posts
// fill in anything it doesn't have, so behavior matches the old hardcoded
// localBackupPosts fallback.

export async function getBlogPostBySlug(slug: string) {
  // Try to fetch from Supabase first
  if (supabase) {
    const { data, error } = await supabase
      .from("blog_posts")
      .select("*")
      .eq("slug", slug)
      .single()

    if (!error && data) {
      return data
    }

    if (error && error.code !== 'PGRST116') {
      // PGRST116 = no rows found, which is expected for missing slugs
      console.error("Error fetching blog post from Supabase:", error)
    }
  }

  // Fallback to the markdown posts
  return getPostBySlug(slug)
}

export async function getBlogPosts() {
  // Always start with the markdown posts (already sorted newest first)
  const filePosts = getAllPosts()

  // Try to fetch from Supabase and merge
  if (supabase) {
    const { data: dbPosts, error } = await supabase.from("blog_posts").select("*").order("date", { ascending: false })

    if (!error && dbPosts) {
      // Merge logic: Use DB posts as primary, add file posts that aren't in the DB by slug
      const dbSlugs = new Set(dbPosts.map(p => p.slug))
      const uniqueFilePosts = filePosts.filter(p => !dbSlugs.has(p.slug))

      return [...dbPosts, ...uniqueFilePosts].sort((a, b) =>
        new Date(b.date).getTime() - new Date(a.date).getTime()
      )
    }

    if (error) {
      console.error("Error fetching blog posts from Supabase:", error)
    }
  }

  return filePosts
}
