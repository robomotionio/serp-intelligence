import { flow, Message, Custom, Credential } from '@robomotion/sdk';

const OPENAI_CREDENTIALS = {
  vaultId: 'b0af2b6f-5f4d-4ced-ac6b-5d4f4b238afa',
  itemId: '4e37cf04-a606-4f1a-84d4-10bc1a27958c'
};

flow.create('main', 'SERP Intelligence', (f) => {
  f.addDependency('Robomotion.SERP', '0.7.0');
  f.addDependency('Robomotion.OpenAI', '3.2.0');

  // ── 1. Start ──────────────────────────────────────────────────────────
  f.node('dd39a8', 'Core.Trigger.Inject', 'Start', {})

  // ── 2. Configuration ──────────────────────────────────────────────────
  // Set your target URL and keyword here
  .then('ae0cdc', 'Core.Programming.Function', 'Setup Config', {
    func: `
      msg.target_url = 'https://example.com/page-to-analyze';
      msg.keyword = 'your target keyword';
      msg.country = 'us';
      msg.language = 'en';
      msg.errors = [];
      return msg;
    `
  })

  // ── 3. Create output directory ────────────────────────────────────────
  .then('c38400', 'Core.FileSystem.Create', 'Create Output Dir', {
    inPath: Custom('/tmp/serp-intelligence'),
    optType: 'directory',
    continueOnError: true
  })

  // ── 4. Google SERP Search ─────────────────────────────────────────────
  .then('b03f18', 'Robomotion.SERP.Search', 'Search Google', {
    inSearchTerm: Message('keyword'),
    optCountryCode: Message('country'),
    optLanguageCode: Message('language'),
    optLimit: Custom('10'),
    optProxySettings: 'No Proxy',
    optProxyAdress: Custom(''),
    outResults: Message('serp_results')
  })

  // ── 5. Extract content from target URL ────────────────────────────────
  .then('af6608', 'Robomotion.SERP.ExtractContent', 'Extract Content', {
    inURL: Message('target_url'),
    outContent: Message('page_content'),
    outStats: Message('page_stats')
  })

  // ── 6. Fetch raw HTML for title & meta description ────────────────────
  .then('75b558', 'Core.Net.HttpRequest', 'Fetch HTML', {
    optUrl: Message('target_url'),
    optMethod: 'get',
    optTimeout: 30,
    optAuthentication: 'no-authentication',
    optCredentials: Credential(OPENAI_CREDENTIALS),
    inCustomHeaders: [],
    outBody: Message('page_html'),
    outStatus: Message('page_status')
  })

  // ── 7. Parse all gathered data ────────────────────────────────────────
  .then('abc5f4', 'Core.Programming.Function', 'Parse Data', {
    func: `
      var html = msg.page_html || '';
      if (typeof html === 'object') html = JSON.stringify(html);

      // Extract <title> tag
      var titleMatch = html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i);
      msg.page_title = titleMatch ? titleMatch[1].replace(/\\s+/g, ' ').trim() : '';

      // Extract <meta name="description">
      var metaMatch = html.match(/<meta\\s+name=["']description["']\\s+content=["']([^"']*?)["']/i);
      if (!metaMatch) {
        metaMatch = html.match(/<meta\\s+content=["']([^"']*?)["']\\s+name=["']description["']/i);
      }
      msg.meta_description = metaMatch ? metaMatch[1].trim() : '';

      // Extract headings from page_content array
      var content = msg.page_content || [];
      var headings = [];
      var bodyParts = [];
      for (var i = 0; i < content.length; i++) {
        var el = content[i];
        var elType = el.type || '';
        var elText = el.text || '';
        if (!elText && el.content && typeof el.content === 'string') {
          elText = el.content;
        }
        if (elType.match(/^h[1-6]$/) && elText) {
          headings.push(elText);
        }
        if ((elType === 'p' || elType === 'div' || elType === 'span') && elText) {
          bodyParts.push(elText);
        }
        if (elType === 'list' && Array.isArray(el.content)) {
          bodyParts.push(el.content.join('. '));
        }
      }
      msg.headings = headings;
      msg.body_text = bodyParts.join('\\n\\n');
      msg.word_count = msg.page_stats ? msg.page_stats.words_count : 0;

      // Organize SERP data
      var results = msg.serp_results || [];
      msg.top_titles = results.slice(0, 5).map(function(r) { return '- ' + r.title; }).join('\\n');
      msg.top_snippets = results.slice(0, 5).filter(function(r) { return r.description; }).map(function(r) { return '- ' + r.description; }).join('\\n');
      msg.top3_snippets = results.slice(0, 3).filter(function(r) { return r.description; }).map(function(r) { return '- ' + r.description; }).join('\\n');

      // Extract paragraphs for content rewriting (>100 chars, max 5)
      var paragraphs = bodyParts.filter(function(p) { return p.length > 100; }).slice(0, 5);
      msg.rewrite_paragraphs = paragraphs;

      return msg;
    `
  })

  // ── 8. Build title optimization prompt ────────────────────────────────
  .then('88c97c', 'Core.Programming.Function', 'Prep Title Prompt', {
    func: `
      msg.title_system = 'You are an expert SEO title tag optimizer. Your goal is to create click-worthy, search-optimized title tags that maximize CTR while accurately representing the page content.\\n\\nRules:\\n- Each title MUST be under 60 characters\\n- Include the primary keyword naturally\\n- Use power words, numbers, or emotional triggers where appropriate\\n- Maintain accuracy\\n- Consider search intent from the SERP landscape\\n- Vary approaches: question, how-to, listicle, comparison, etc.\\n\\nRespond ONLY with valid JSON in this format:\\n{\"suggestions\": [{\"title\": \"...\", \"rationale\": \"...\", \"target_keywords\": [\"...\"]}]}';

      var headingsStr = (msg.headings || []).slice(0, 5).join(', ');
      msg.title_user = 'Current title: ' + msg.page_title + '\\nURL: ' + msg.target_url + '\\nPrimary keyword: ' + msg.keyword + '\\nCurrent headings: ' + headingsStr + '\\n\\nTop competing titles:\\n' + msg.top_titles + '\\n\\nGenerate exactly 10 optimized title tag suggestions. Each must be under 60 characters.';

      return msg;
    `
  })

  // ── 9. AI: Optimize titles ────────────────────────────────────────────
  .then('7bea24', 'Robomotion.OpenAI.Text.GenerateText', 'Optimize Titles', {
    optApiKey: Credential(OPENAI_CREDENTIALS),
    inSystemPrompt: Message('title_system'),
    inUserPrompt: Message('title_user'),
    optModel: 'gpt-4o-mini',
    optJSONMode: true,
    outText: Message('titles_json')
  })

  // ── 10. Build meta description prompt ─────────────────────────────────
  .then('a68f20', 'Core.Programming.Function', 'Prep Meta Prompt', {
    func: `
      // Parse title results
      try {
        msg.title_results = JSON.parse(msg.titles_json);
      } catch(e) {
        msg.title_results = { suggestions: [] };
        msg.errors.push('Title optimization: Failed to parse JSON');
      }

      msg.meta_system = 'You are an expert SEO meta description optimizer. Your goal is to create compelling meta descriptions that maximize click-through rate from search results.\\n\\nRules:\\n- Each description MUST be between 120 and 155 characters\\n- Include the primary keyword naturally\\n- Include a clear call-to-action or value proposition\\n- Use active voice\\n- Accurately summarize the page content\\n\\nRespond ONLY with valid JSON in this format:\\n{\"suggestions\": [{\"description\": \"...\", \"rationale\": \"...\", \"char_count\": 0}]}';

      var contentPreview = (msg.body_text || '').substring(0, 500);
      msg.meta_user = 'Current meta description: ' + msg.meta_description + '\\nURL: ' + msg.target_url + '\\nPrimary keyword: ' + msg.keyword + '\\nPage title: ' + msg.page_title + '\\nContent summary (first 500 chars): ' + contentPreview + '\\n\\nTop competing snippets:\\n' + msg.top_snippets + '\\n\\nGenerate 3-5 optimized meta description suggestions. Each must be 120-155 characters. Include char_count for each.';

      return msg;
    `
  })

  // ── 11. AI: Optimize meta descriptions ────────────────────────────────
  .then('2981f8', 'Robomotion.OpenAI.Text.GenerateText', 'Optimize Meta', {
    optApiKey: Credential(OPENAI_CREDENTIALS),
    inSystemPrompt: Message('meta_system'),
    inUserPrompt: Message('meta_user'),
    optModel: 'gpt-4o-mini',
    optJSONMode: true,
    outText: Message('meta_json')
  })

  // ── 12. Build FAQ generation prompt ───────────────────────────────────
  .then('c9be57', 'Core.Programming.Function', 'Prep FAQ Prompt', {
    func: `
      // Parse meta results
      try {
        msg.meta_results = JSON.parse(msg.meta_json);
      } catch(e) {
        msg.meta_results = { suggestions: [] };
        msg.errors.push('Meta optimization: Failed to parse JSON');
      }

      msg.faq_system = 'You are an expert SEO content strategist. Generate FAQ items based on the page content and search landscape. Each FAQ should:\\n\\n- Answer a real user question relevant to the topic\\n- Be comprehensive yet concise (2-4 sentences per answer)\\n- Include relevant entities and keywords naturally\\n- Be factually accurate based on the provided content\\n\\nAlso generate the complete JSON-LD FAQPage schema markup.\\n\\nRespond ONLY with valid JSON in this format:\\n{\"items\": [{\"question\": \"...\", \"answer\": \"...\"}], \"json_ld\": \"...\"}';

      var contentPreview = (msg.body_text || '').substring(0, 1000);
      msg.faq_user = 'Page URL: ' + msg.target_url + '\\nPage title: ' + msg.page_title + '\\nPrimary keyword: ' + msg.keyword + '\\n\\nTop search results for context:\\n' + msg.top_snippets + '\\n\\nExisting content (first 1000 chars):\\n' + contentPreview + '\\n\\nGenerate 5-8 FAQ items grounded in the content and search context. Include the complete JSON-LD FAQPage schema markup as a JSON string in the json_ld field.';

      return msg;
    `
  })

  // ── 13. AI: Generate FAQs ─────────────────────────────────────────────
  .then('0a1902', 'Robomotion.OpenAI.Text.GenerateText', 'Generate FAQs', {
    optApiKey: Credential(OPENAI_CREDENTIALS),
    inSystemPrompt: Message('faq_system'),
    inUserPrompt: Message('faq_user'),
    optModel: 'gpt-4o-mini',
    optJSONMode: true,
    outText: Message('faq_json')
  })

  // ── 14. Build content rewrite prompt ──────────────────────────────────
  .then('fedc18', 'Core.Programming.Function', 'Prep Rewrite Prompt', {
    func: `
      // Parse FAQ results and ensure JSON-LD
      try {
        msg.faq_results = JSON.parse(msg.faq_json);
        // Generate JSON-LD if not provided
        if (!msg.faq_results.json_ld || !msg.faq_results.json_ld.trim().startsWith('{')) {
          var schema = {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            'mainEntity': (msg.faq_results.items || []).map(function(faq) {
              return {
                '@type': 'Question',
                'name': faq.question,
                'acceptedAnswer': {
                  '@type': 'Answer',
                  'text': faq.answer
                }
              };
            })
          };
          msg.faq_results.json_ld = JSON.stringify(schema, null, 2);
        }
      } catch(e) {
        msg.faq_results = { items: [], json_ld: '' };
        msg.errors.push('FAQ generation: Failed to parse JSON');
      }

      msg.rewrite_system = 'You are an expert SEO content editor. Your task is to rewrite specific paragraphs to improve entity density, topical relevance, and readability while maintaining the original brand tone and meaning.\\n\\nRules:\\n- Maintain the original tone and voice\\n- Add relevant entities and semantic keywords naturally\\n- Improve readability and flow\\n- Do not fabricate facts or add unsupported claims\\n- Keep roughly the same paragraph length\\n- Provide a clear summary of what changed and why for each paragraph\\n\\nRespond ONLY with valid JSON in this format:\\n{\"paragraphs\": [{\"original\": \"...\", \"rewritten\": \"...\", \"changes_summary\": \"...\"}], \"overall_summary\": \"...\"}';

      var paragraphs = msg.rewrite_paragraphs || [];
      if (paragraphs.length === 0) {
        msg.skip_rewrite = true;
        msg.rewrite_results = { paragraphs: [], overall_summary: 'No substantial paragraphs found to rewrite.' };
        msg.rewrite_user = 'No content to rewrite.';
      } else {
        msg.skip_rewrite = false;
        var numbered = paragraphs.map(function(p, i) { return '[Paragraph ' + (i+1) + ']\\n' + p; }).join('\\n\\n');
        msg.rewrite_user = 'Primary keyword: ' + msg.keyword + '\\nPage title: ' + msg.page_title + '\\n\\nCompeting content snippets:\\n' + msg.top3_snippets + '\\n\\nParagraphs to rewrite:\\n' + numbered + '\\n\\nRewrite each paragraph to improve entity density and topical relevance. Maintain the original tone. Provide a changes_summary for each.';
      }

      return msg;
    `
  })

  // ── 15. AI: Rewrite content ───────────────────────────────────────────
  .then('1dcc1f', 'Robomotion.OpenAI.Text.GenerateText', 'Rewrite Content', {
    optApiKey: Credential(OPENAI_CREDENTIALS),
    inSystemPrompt: Message('rewrite_system'),
    inUserPrompt: Message('rewrite_user'),
    optModel: 'gpt-4o',
    optJSONMode: true,
    outText: Message('rewrite_json')
  })

  // ── 16. Build final report ────────────────────────────────────────────
  .then('f4b802', 'Core.Programming.Function', 'Build Report', {
    func: `
      // Parse rewrite results
      if (!msg.skip_rewrite) {
        try {
          msg.rewrite_results = JSON.parse(msg.rewrite_json);
        } catch(e) {
          msg.rewrite_results = { paragraphs: [], overall_summary: 'Failed to parse rewrite results.' };
          msg.errors.push('Content rewrite: Failed to parse JSON');
        }
      }

      // Build the complete report
      var results = msg.serp_results || [];
      var report = {
        generated_at: new Date().toISOString(),
        target_url: msg.target_url,
        keyword: msg.keyword,
        country: msg.country,
        language: msg.language,

        serp: {
          keyword: msg.keyword,
          country: msg.country,
          language: msg.language,
          organic_results: results.map(function(r) {
            return {
              position: r.rank,
              title: r.title,
              link: r.url,
              snippet: r.description
            };
          }),
          total_results: results.length
        },

        content: {
          url: msg.target_url,
          title: msg.page_title,
          meta_description: msg.meta_description,
          headings: msg.headings,
          word_count: msg.word_count
        },

        titles: {
          current_title: msg.page_title,
          suggestions: msg.title_results ? msg.title_results.suggestions : []
        },

        meta: {
          current_description: msg.meta_description,
          suggestions: msg.meta_results ? msg.meta_results.suggestions : []
        },

        faq: {
          items: msg.faq_results ? msg.faq_results.items : [],
          json_ld: msg.faq_results ? msg.faq_results.json_ld : ''
        },

        rewrites: msg.rewrite_results || { paragraphs: [], overall_summary: '' },

        errors: msg.errors
      };

      msg.report_json = JSON.stringify(report, null, 2);

      // Generate filename
      var safeKeyword = msg.keyword.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase().substring(0, 50);
      var now = new Date();
      var ts = now.getFullYear().toString()
        + ('0' + (now.getMonth()+1)).slice(-2)
        + ('0' + now.getDate()).slice(-2)
        + '-'
        + ('0' + now.getHours()).slice(-2)
        + ('0' + now.getMinutes()).slice(-2)
        + ('0' + now.getSeconds()).slice(-2);
      msg.report_path = '/tmp/serp-intelligence/' + safeKeyword + '-' + ts + '.json';

      return msg;
    `
  })

  // ── 17. Write report to file ──────────────────────────────────────────
  .then('300b84', 'Core.FileSystem.WriteFile', 'Write Report', {
    inPath: Message('report_path'),
    inText: Message('report_json'),
    optMode: 'truncate'
  })

  // ── 18. Stop ──────────────────────────────────────────────────────────
  .then('9262e8', 'Core.Flow.Stop', 'Done', {});

}).start();
