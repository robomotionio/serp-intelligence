# SERP Intelligence Flow

An automated SEO analysis pipeline that combines Google SERP data with AI-powered content optimization. Given a target URL and keyword, it produces a comprehensive report with actionable recommendations.

## What It Does

1. **SERP Analysis** — Searches Google for the target keyword and collects the top 10 organic results (titles, URLs, snippets)
2. **Content Extraction** — Fetches the target page's HTML, extracts the title tag, meta description, headings, and body text
3. **Title Optimization** — Uses GPT-4o-mini to generate 10 optimized title tag suggestions based on the SERP landscape
4. **Meta Description Optimization** — Generates 3-5 meta description suggestions (120-155 characters each)
5. **FAQ Generation** — Creates 5-8 FAQ items with ready-to-use JSON-LD FAQPage schema markup
6. **Content Rewriting** — Rewrites up to 5 key paragraphs using GPT-4o to improve entity density and topical relevance
7. **Report Generation** — Writes a structured JSON report to `/tmp/serp-intelligence/`

## Configuration

Edit the **Setup Config** node (node `ae0cdc`) in `main.ts` to set your targets:

```js
msg.target_url = 'https://example.com/page-to-analyze';
msg.keyword = 'your target keyword';
msg.country = 'us';    // Google country code
msg.language = 'en';   // Google language code
```

## Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| `Robomotion.SERP` | 0.7.0 | Google search results |
| `Robomotion.OpenAI` | 3.2.0 | AI text generation |

## Credentials

The flow requires an **OpenAI API key** stored in Robomotion Vault. Update the `OPENAI_CREDENTIALS` constant at the top of `main.ts` with your vault and item IDs.

## Output

The report is saved as a JSON file at:

```
/tmp/serp-intelligence/<keyword>-<timestamp>.json
```

### Report Structure

```json
{
  "generated_at": "ISO timestamp",
  "target_url": "...",
  "keyword": "...",
  "serp": { "organic_results": [...], "total_results": 10 },
  "content": { "title": "...", "meta_description": "...", "headings": [...], "word_count": 0 },
  "titles": { "current_title": "...", "suggestions": [...] },
  "meta": { "current_description": "...", "suggestions": [...] },
  "faq": { "items": [...], "json_ld": "..." },
  "rewrites": { "paragraphs": [...], "overall_summary": "..." },
  "errors": []
}
```

## Flow Diagram

```
Start
  → Setup Config
  → Create Output Dir
  → Search Google (SERP)
  → Extract Content
  → Fetch HTML
  → Parse Data
  → Prep Title Prompt → Optimize Titles (AI)
  → Prep Meta Prompt → Optimize Meta (AI)
  → Prep FAQ Prompt → Generate FAQs (AI)
  → Prep Rewrite Prompt → Rewrite Content (AI)
  → Build Report
  → Write Report
  → Done
```
