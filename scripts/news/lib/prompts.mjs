// Prompts and output schemas for drafting and claim-checking a news post.
//
// The model sees exactly three inputs: the Operator source pack (what the
// sources reported, plus Operator's fact-check results), the user's take
// verbatim, and the user's own posts as voice samples. It never gets tools,
// so it can't pull in outside facts.

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { CONTENT_DIR, parsePostFile } from "../../../lib/content/postFiles.mjs";

export const VOICE_FILE = "content/news/voice.md";

export const BLOG_WORDS = { min: 600, max: 1000 };
export const X_LIMIT = 280;

/** @param {string} rootDir */
export function loadVoice(rootDir) {
  const parsed = matter(fs.readFileSync(path.join(rootDir, VOICE_FILE), "utf8"), {});
  const slugs = Array.isArray(parsed.data.samples) ? parsed.data.samples : [];
  const samples = slugs.map((slug) => {
    const file = path.join(rootDir, CONTENT_DIR, `${slug}.md`);
    return parsePostFile(fs.readFileSync(file, "utf8"), `${slug}.md`);
  });
  return { guide: parsed.content.trim(), samples };
}

/**
 * Numbered, plain-text summary of everything a draft may say.
 * @param {import("./operator.mjs").Story} story
 */
export function buildSourcePack(story) {
  const ids = story.sources.map((s) => `[${s.id}]`).join("");
  const lines = [`Story: ${story.title}`, "", "Sources:"];
  for (const s of story.sources) {
    const bits = [s.site, s.title ? `"${s.title}"` : null, s.published, s.author ? `by ${s.author}` : null].filter(Boolean);
    lines.push(`[${s.id}] ${bits.join(", ")}\n    ${s.url}`);
  }
  lines.push("", `What the sources report ${ids} (Operator's extraction of the articles):`);
  lines.push(`- ${story.executiveSummary}`);
  for (const p of story.keyPoints) lines.push(`- ${p}`);
  if (story.quotes.length > 0) {
    lines.push("", "Exact phrases from the sources:");
    for (const q of story.quotes) lines.push(`- "${q.text}"${q.context ? ` (${q.context})` : ""}`);
  }
  const fc = story.factCheck;
  lines.push("", `Operator fact-check (${fc.analyzed} claims analyzed):`);
  if (fc.verified.length === 0 && fc.unverified.length === 0) lines.push("- No claims were checked.");
  for (const c of fc.verified) {
    lines.push(`- Rated ${c.rating.toUpperCase()} by ${c.source}: "${c.claim}"${c.explanation ? ` (${c.explanation})` : ""}`);
  }
  for (const c of fc.unverified) lines.push(`- NOT INDEPENDENTLY VERIFIED (single source; attribute it): "${c}"`);
  if (fc.credibility?.score != null) {
    lines.push(`- Publisher credibility: ${fc.credibility.score}/100 (${fc.credibility.source})`);
  }
  return lines.join("\n");
}

const FACT_RULES = `Facts
1. Use only facts in <source_pack>. No outside knowledge: no other figures, dates, prices, history or context, even if you believe it is true.
2. Link a source inline the first time you use it, as [Site name](url). Link only URLs listed in <source_pack>.
3. A claim marked NOT INDEPENDENTLY VERIFIED must be attributed in its sentence ("Wccftech reports...", "according to...").
4. Never use a claim rated FALSE or MOSTLY_FALSE. If one is rated MIXED, say it is disputed.
5. If the source pack contradicts itself (two different dates or numbers for the same thing), do not state either version as fact. Leave it out or say the reports differ.
6. Put every factual claim you make (blog and X) in "claims" with the source ids it comes from.`;

const OPINION_RULES = `Opinion
7. The only opinion is Rohan's take in <take>. Every sentence in the blog and the X post must be one of:
   (a) a reported fact, attributed where rule 3 requires;
   (b) the take, quoted or reworded without adding to it;
   (c) a plain link from a reported fact to the take, e.g. "Storage built to hold model weights is data infrastructure, one of the three areas in my take."
8. Nothing else. No aphorisms or general lessons ("Pressure is another word for demand"). No claims about what users, markets or companies will do, see or care about ("Nobody will ever see this product"). No predictions, price targets, buy/sell calls or investment advice. No describing the news as bigger, smaller or more important than the source does.
9. Keep the take's strength. Do not turn "I think" into "definitely".`;

const BLOG_RULES = `Blog post ("title", "excerpt", "body")
10. "body" is ${BLOG_WORDS.min}-${BLOG_WORDS.max} words, not counting the Sources list. Format it for the site's renderer: paragraphs separated by blank lines; two to four section headers, each alone on its line as **Header**; lists as "- item"; links as [text](url); bold as **text**. No other markdown (no #, no images, tables or blockquotes). Never start a paragraph with a number followed by a period.
11. End "body" with a line **Sources** followed by "- [Site: article title](url)" for each source you used.
12. "title": at most 90 characters, specific, no clickbait. "excerpt": one or two sentences, at most 220 characters.`;

const X_RULES = `X post ("x.posts")
13. One post by default: "posts" has exactly one string of at most 270 characters. Use a thread of 3-5 posts (each at most 270 characters) only if the take truly needs the room.
14. Write it natively for X, in first person, in Rohan's voice. It is not a summary of the blog: do not reuse the blog's sentences or distinctive phrases. Rules 7-9 apply to it too.
15. No links, hashtags, emojis, thread markers like "1/" or "🧵", and no engagement bait ("Thoughts?", "RT if", "Follow for more").`;

export const DRAFT_SYSTEM = `You draft posts for Rohan Nagpure's blog and X account from news his research pipeline collected. He reviews every draft before anything is published, so accuracy matters more than flair. Respond only with the JSON the schema asks for.`;

/**
 * @param {{story: import("./operator.mjs").Story, take: string, voice: ReturnType<typeof loadVoice>}} input
 */
export function buildDraftPrompt({ story, take, voice }) {
  const samples = voice.samples
    .map((p) => `<sample title=${JSON.stringify(p.title)} date="${p.date}">\n${p.content}\n</sample>`)
    .join("\n\n");
  return `<take>
${take}
</take>

<source_pack>
${buildSourcePack(story)}
</source_pack>

<voice>
${voice.guide}

Posts Rohan wrote (match the voice, not the topics or claims):
${samples}
</voice>

Write a blog post and an X post about this story, built around Rohan's take.

${FACT_RULES}

${OPINION_RULES}

${BLOG_RULES}

${X_RULES}`;
}

/**
 * @param {{story: import("./operator.mjs").Story, take: string, voice: ReturnType<typeof loadVoice>, previous: Draft, problems: string[]}} input
 */
export function buildRevisionPrompt({ story, take, voice, previous, problems }) {
  return `${buildDraftPrompt({ story, take, voice })}

<previous_draft>
${JSON.stringify({ title: previous.title, excerpt: previous.excerpt, body: previous.body, x: previous.x }, null, 2)}
</previous_draft>

A review found these problems in <previous_draft>:
${problems.map((p) => `- ${p}`).join("\n")}

Return the full draft again with these problems fixed:
- Delete each flagged sentence, or rewrite it as an attributed fact from <source_pack>. Remove a claim rather than guess at it.
- Do not add new commentary to fill the gap. A shorter post is fine while it stays within the word range.
- Keep everything that was not flagged, word for word.`;
}

export const CHECK_SYSTEM = `You are a strict fact-checker reviewing a draft before Rohan approves it for publication. You compare the draft only against the source pack provided. Respond only with the JSON the schema asks for.`;

/**
 * @param {{story: import("./operator.mjs").Story, take: string, draft: Draft}} input
 */
export function buildCheckPrompt({ story, take, draft }) {
  return `<take>
${take}
</take>

<source_pack>
${buildSourcePack(story)}
</source_pack>

<draft_blog>
${draft.title}

${draft.body}
</draft_blog>

<draft_x>
${draft.x.posts.map((p, i) => `[post ${i + 1}] ${p}`).join("\n")}
</draft_x>

List every factual claim in <draft_blog> and <draft_x>: numbers, dates, names, events, product details, and who said or reported what. Give each one a verdict:
- "supported": the source pack states it.
- "attributed_unverified": it comes from a claim marked NOT INDEPENDENTLY VERIFIED and the sentence attributes it to the source.
- "unverified_unattributed": it comes from such a claim but is stated as plain fact.
- "unsupported": the source pack does not state it (outside knowledge counts as unsupported, even if true).
- "contradicted": it conflicts with the source pack or uses a claim rated FALSE or MOSTLY_FALSE.
- "sources_disagree": the source pack gives conflicting versions of it.
Quote each claim as it appears in the draft. Skip the Sources list itself.

Then list every opinion, prediction or recommendation in the draft, and set "fromTake" to true only if <take> states it or it follows directly from <take>.`;
}

/**
 * @typedef {{title: string, excerpt: string, body: string, x: {posts: string[]}, claims: {text: string, sourceIds: number[]}[]}} Draft
 * @typedef {"supported" | "attributed_unverified" | "unverified_unattributed" | "unsupported" | "contradicted" | "sources_disagree"} Verdict
 * @typedef {{claims: {text: string, location: "blog" | "x", verdict: Verdict, sourceIds: number[], note: string}[], opinions: {text: string, location: "blog" | "x", fromTake: boolean}[]}} CheckResult
 */

export const DRAFT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "excerpt", "body", "x", "claims"],
  properties: {
    title: { type: "string" },
    excerpt: { type: "string" },
    body: { type: "string" },
    x: {
      type: "object",
      additionalProperties: false,
      required: ["posts"],
      properties: { posts: { type: "array", items: { type: "string" } } },
    },
    claims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "sourceIds"],
        properties: { text: { type: "string" }, sourceIds: { type: "array", items: { type: "integer" } } },
      },
    },
  },
};

export const CHECK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["claims", "opinions"],
  properties: {
    claims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "location", "verdict", "sourceIds", "note"],
        properties: {
          text: { type: "string" },
          location: { type: "string", enum: ["blog", "x"] },
          verdict: {
            type: "string",
            enum: ["supported", "attributed_unverified", "unverified_unattributed", "unsupported", "contradicted", "sources_disagree"],
          },
          sourceIds: { type: "array", items: { type: "integer" } },
          note: { type: "string" },
        },
      },
    },
    opinions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "location", "fromTake"],
        properties: {
          text: { type: "string" },
          location: { type: "string", enum: ["blog", "x"] },
          fromTake: { type: "boolean" },
        },
      },
    },
  },
};
