import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { getBlogPosts } from "@/lib/supabaseClient";

const STATIC_ROUTES = [
  "",
  "/about",
  "/projects",
  "/blog",
  "/portfolio",
  "/projects/stock-analyzer",
  "/projects/movie-recommendations",
  "/projects/healthcare-chatbot",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = STATIC_ROUTES.map((path) => ({
    url: `${SITE_URL}${path}`,
    changeFrequency: path === "" || path === "/blog" ? "weekly" : "monthly",
    priority: path === "" ? 1 : path === "/about" ? 0.9 : 0.7,
  }));

  let posts: { slug: string; date: string }[] = [];
  try {
    posts = await getBlogPosts();
  } catch {
    // The sitemap still lists every page if the posts can't be read.
  }

  const postEntries: MetadataRoute.Sitemap = posts.map((post) => {
    const lastModified = new Date(post.date);
    return {
      url: `${SITE_URL}/blog/${post.slug}`,
      ...(Number.isNaN(lastModified.getTime()) ? {} : { lastModified }),
      changeFrequency: "yearly",
      priority: 0.6,
    };
  });

  return [...pages, ...postEntries];
}
