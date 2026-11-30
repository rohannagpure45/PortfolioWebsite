// Free "tap to post" links for X. No X API, no developer account, no cost:
// an x.com/intent/post link opens X (app or web) with the text filled in and
// the user taps Post. Used by .github/workflows/news-x-link.yml after merge.
//
// No imports beyond Node built-ins, so the GitHub Action can run it without
// installing dependencies.

export const DEFAULT_SITE_URL = "https://v0-mainproject-x4ibsstkirr.vercel.app";
export const X_FILE_RE = /^content\/x\/([a-z0-9]+(?:-[a-z0-9]+)*)\.txt$/;

/** Posts in a content/x/<slug>.txt file; a thread separates posts with a "---" line. @param {string} text */
export function parseXFile(text) {
  return text
    .split(/^\s*---\s*$/m)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** @param {string} text */
export function intentUrl(text) {
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
}

/** @param {string} text */
function quote(text) {
  return text
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
}

/**
 * Markdown for the PR comment that appears after merge.
 * @param {{slug: string, posts: string[], siteUrl?: string}} opts
 */
export function renderMergeComment({ slug, posts, siteUrl = DEFAULT_SITE_URL }) {
  if (posts.length === 0) return "";
  const blogUrl = `${siteUrl.replace(/\/+$/, "")}/blog/${slug}`;
  const lines = [
    `### Ready to post on X: \`${slug}\``,
    "",
    `The blog post is live once Vercel finishes deploying: ${blogUrl}`,
    "",
    `**[Open X with this post filled in](${intentUrl(posts[0])})**, then tap Post.`,
    "",
    quote(posts[0]),
  ];
  if (posts.length > 1) {
    lines.push("", "Then reply to your own post with each of these, in order:");
    posts.slice(1).forEach((p, i) => lines.push("", `**${i + 2}/${posts.length}**`, "", quote(p)));
  }
  lines.push("", `Optional: reply with the blog link (${blogUrl}). X tends to show posts with links to fewer people, so it isn't in the post itself.`);
  return `${lines.join("\n")}\n`;
}
