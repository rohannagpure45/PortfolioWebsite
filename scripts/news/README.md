# News → blog + X drafts

Turns stories from Operator News Curation into a blog post and an X post, each built around **your own one-line take**. Nothing is published until you merge the PR. Everything runs free: drafting uses headless Claude Code on your existing plan, and X posting is a tap-to-post link (no X API).

```
Operator results JSON
  → digest   pick stories matching your holdings and themes, iMessage you a numbered list
  → takes    read your "2: <take>" replies
  → draft    Claude Code writes the post + X copy from the sources only, then a second pass checks every claim
  → pr       one branch + PR per post against main (merge = publish)
  → merge    Vercel deploys the post; a GitHub Action comments a one-tap "post on X" link
```

## Daily use

```bash
npm run news -- digest --operator ~/Documents/unboundedscaling/operatorNewsCuration/deliverables/aggregated_results_MM_DD_YY.json --send
# reply to the iMessage: "2: Picks and shovels win the arms race."
npm run news -- takes --from-imessage
npm run news -- draft --all
npm run news -- pr --all            # dry run: shows the branch and PR it would create
npm run news -- pr --all --open     # creates the branch and PR
```

Other handy forms: `takes --take "2: my take"` (no iMessage), `draft --story 2 --take "2: my take"`, `status`, and `--date YYYY-MM-DD` on any step. Local state lives in `.news/` (gitignored): `.news/digests/<date>.json` and `.news/drafts/<date>/<slug>/` with `<slug>.md` (the post), `<slug>.txt` (the X copy), `pr-body.md` and `draft.json`.

## What the drafter may and may not do

- **Facts** come only from the Operator source pack: the summary, key points, quotes and fact-check results. Operator's own "implications" are dropped. The model has no tools, so it can't fetch anything else.
- Claims Operator marks **not independently verified** must be attributed ("Wccftech reports…"). Claims rated false or mostly false can't be used. If the sources contradict each other, neither version is stated as fact.
- **The only opinion is your take.** The checker lists every opinion and flags any that doesn't come from it.
- After drafting, a separate pass checks every claim against the sources. Deterministic checks cover word count (600–1000), links (sources only), the site's markdown, X length (X's weighted count, ≤280), hashtags and links in the X post, and X copy that reuses the blog's wording. Problems go back for one revision; anything left opens the PR as a **draft** with a caution block listing what to fix.
- Tags, tickers, slug and date come from the watchlist match, not from the model.

Voice: `content/news/voice.md` (style notes + which of your posts to imitate). Relevance: your holdings are read from `lib/portfolio.ts` at run time and matched by symbol and company name, so adding or selling a position needs no other edit. `content/news/watchlist.json` only adds extra names per holding ("Jensen Huang" for NVDA) and the theme keywords. Reading the `.ts` file directly needs Node 22.18 or newer.

## One-time setup

1. **Log in the Claude Code CLI** (drafting uses your plan, no API key): run `claude auth login` once.
2. **iMessage digest:** set `DIGEST_IMESSAGE_TO` to your own phone number (`+15551234567`) or Apple ID email, e.g. in `~/.zshrc`. Messages must be signed in to iMessage on this Mac. Sending needs nothing else. Reading replies (`takes --from-imessage`) needs **Full Disk Access** for the terminal app you run it from: System Settings → Privacy & Security → Full Disk Access.
3. **GitHub:** `gh auth status` must be logged in with push access. PRs target `main` (Vercel's production branch), not the repo's default `master`.
4. **Optional:** `NEWS_OPERATOR_DIR` (pick the newest results file automatically), `NEWS_SITE_URL` (links in PRs and X comments), `NEWS_CLAUDE_MODEL` (defaults to `claude-opus-5-5`).

The repo is public, so an open news PR is visible to anyone before you merge it.

## Scheduling (optional)

A launchd job can send the digest each morning; run `takes`, `draft` and `pr` from your terminal when you've replied (reading replies needs that terminal's Full Disk Access). Example (`~/Library/LaunchAgents/com.rohan.news-digest.plist`, then `launchctl load` it):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.rohan.news-digest</string>
  <key>WorkingDirectory</key><string>/Users/rohan/PortfolioWebsite</string>
  <key>ProgramArguments</key><array>
    <string>/bin/zsh</string><string>-lc</string>
    <string>npm run news -- digest --send</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>NEWS_OPERATOR_DIR</key><string>/Users/rohan/Documents/unboundedscaling/operatorNewsCuration/deliverables</string>
    <key>DIGEST_IMESSAGE_TO</key><string>+1YOURNUMBER</string>
  </dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>8</integer><key>Minute</key><integer>0</integer></dict>
</dict></plist>
```

Operator itself has to produce fresh results first; this pipeline only reads its JSON.
