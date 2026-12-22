const LEETCODE_GRAPHQL_URL = 'https://leetcode.com/graphql';
const CODEFORCES_API_BASE = 'https://codeforces.com/api';

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  le: '<=',
  ge: '>=',
  ne: '!=',
  times: '*',
  cdot: '*',
  minus: '-',
  mdash: '—',
  ndash: '–',
  hellip: '...',
  laquo: '<<',
  raquo: '>>',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
};

export function decodeHtmlEntities(input) {
  return String(input || '').replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (full, entity) => {
      const lower = entity.toLowerCase();
      if (lower.startsWith('#x')) {
        const cp = Number.parseInt(lower.slice(2), 16);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : full;
      }
      if (lower.startsWith('#')) {
        const cp = Number.parseInt(lower.slice(1), 10);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : full;
      }
      return NAMED_ENTITIES[lower] ?? full;
    },
  );
}

function cleanLatexInline(text) {
  return text.replace(/\$\$\$([\s\S]*?)\$\$\$/g, (_, expr) => {
    return expr
      .replace(/\\le(?:q)?\b/g, '<=')
      .replace(/\\ge(?:q)?\b/g, '>=')
      .replace(/\\neq?\b/g, '!=')
      .replace(/\\cdot\b/g, ' * ')
      .replace(/\\times\b/g, ' x ')
      .replace(/\\dots|\\ldots|\\cdots/g, '...')
      .replace(/\\rightarrow|\\to\b/g, '->')
      .replace(/\\in\b/g, ' in ')
      .replace(/\\lvert|\\rvert|\|/g, '|')
      .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)')
      .replace(/\\text\{([^{}]*)\}/g, '$1')
      .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  });
}

export function htmlToReadableText(html) {
  let out = String(html || '');
  out = out.replace(/<div[^>]*class=["'][^"']*test-example-line[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi, '$1\n');
  out = out.replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, '^$1');
  out = out.replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, '_$1');
  out = out.replace(/<br\s*\/?>/gi, '\n');
  out = out.replace(/<li[^>]*>/gi, '\n• ');
  out = out.replace(/<\/li>/gi, '\n');
  out = out.replace(/<\/(p|div|pre|ul|ol|h1|h2|h3|h4|blockquote|tr)>/gi, '\n\n');
  out = out.replace(/<\/td>/gi, ' | ');
  out = out.replace(/<[^>]+>/g, '');
  out = decodeHtmlEntities(out);
  out = cleanLatexInline(out);
  out = out.replace(/\r/g, '');
  out = out.replace(/[ \t]+\n/g, '\n');
  out = out.replace(/\n[ \t]+/g, '\n');
  out = out.replace(/\n{3,}/g, '\n\n');
  return out.trim();
}

function extractBalancedTagBlock(html, openTagRegex) {
  const match = openTagRegex.exec(html);
  if (!match) return '';
  const start = match.index + match[0].length;
  const tagNameMatch = /^<([a-z0-9]+)/i.exec(match[0]);
  const tagName = tagNameMatch ? tagNameMatch[1].toLowerCase() : 'div';
  const scanner = new RegExp(`<(/?)${tagName}\\b[^>]*>`, 'gi');
  scanner.lastIndex = start;
  let depth = 1;
  let next;
  while ((next = scanner.exec(html)) !== null) {
    if (next[1] === '/') depth -= 1;
    else if (!next[0].endsWith('/>')) depth += 1;
    if (depth === 0) {
      return html.slice(start, next.index);
    }
  }
  return html.slice(start);
}

export function parseExternalProblemRef(platformInput, refInput) {
  const rawRef = String(refInput || '').trim();
  const explicit = String(platformInput || 'auto').trim().toLowerCase();
  if (!rawRef) {
    throw new Error('Enter a LeetCode number/slug or a Codeforces problem code (e.g. 1 or 4A).');
  }
  if (!['auto', 'leetcode', 'codeforces'].includes(explicit)) {
    throw new Error('Choose auto, leetcode, or codeforces.');
  }

  let detected = explicit;
  if (/codeforces\.com/i.test(rawRef)) detected = 'codeforces';
  else if (/leetcode\.com/i.test(rawRef)) detected = 'leetcode';
  else if (detected === 'auto') {
    if (/^(?:cf[-\s]*)?\d{1,5}\s*[/\-\s]?\s*[a-z]\d?$/i.test(rawRef)) {
      detected = 'codeforces';
    } else {
      detected = 'leetcode';
    }
  }

  if (detected === 'codeforces') {
    const urlMatch = rawRef.match(
      /codeforces\.com\/(?:problemset\/problem|contest|gym)\/(\d{1,6})(?:\/problem)?\/([a-z]\d?)/i,
    );
    if (urlMatch) {
      return {
        platform: 'codeforces',
        contestId: Number(urlMatch[1]),
        index: urlMatch[2].toUpperCase(),
      };
    }
    const shortMatch = rawRef.match(/^(?:cf[-\s]*)?(\d{1,6})\s*[/\-\s]?\s*([a-z]\d?)$/i);
    if (!shortMatch) {
      throw new Error('Enter a valid Codeforces ID (e.g. 4A, 1999A, 2050B) or URL.');
    }
    return {
      platform: 'codeforces',
      contestId: Number(shortMatch[1]),
      index: shortMatch[2].toUpperCase(),
    };
  }

  const lcUrlMatch = rawRef.match(/leetcode\.com\/problems\/([a-z0-9-]+)/i);
  if (lcUrlMatch) {
    return {
      platform: 'leetcode',
      kind: 'slug',
      value: lcUrlMatch[1].toLowerCase(),
    };
  }
  const numMatch = rawRef.match(/^(?:lc[-\s#]*)?(\d{1,6})$/i);
  if (numMatch) {
    return {
      platform: 'leetcode',
      kind: 'number',
      value: String(Number(numMatch[1])),
    };
  }
  const slugMatch = rawRef.match(/^([a-z0-9]+(?:-[a-z0-9]+)*)$/i);
  if (slugMatch) {
    return {
      platform: 'leetcode',
      kind: 'slug',
      value: slugMatch[1].toLowerCase(),
    };
  }
  throw new Error('Enter a LeetCode problem number (e.g. 1, 42), slug (e.g. two-sum), or URL.');
}

function splitLeetCodeContent(contentHtml, fallbackSampleInput = '') {
  const fullText = htmlToReadableText(contentHtml);
  let mainPart = fullText;
  let constraintsText = '';

  const constraintsIdx = fullText.search(/\n?\s*Constraints:\s*/i);
  if (constraintsIdx >= 0) {
    mainPart = fullText.slice(0, constraintsIdx).trim();
    const afterConstraints = fullText.slice(constraintsIdx).replace(/^\s*Constraints:\s*/i, '');
    const followUpIdx = afterConstraints.search(/\n\s*Follow[- ]up:/i);
    if (followUpIdx >= 0) {
      constraintsText = afterConstraints.slice(0, followUpIdx).trim();
      mainPart = `${mainPart}\n\n${afterConstraints.slice(followUpIdx).trim()}`.trim();
    } else {
      constraintsText = afterConstraints.trim();
    }
  }

  const exampleMatch = fullText.match(
    /Example\s*1:?\s*[\s\S]*?Input:?\s*([\s\S]*?)\n\s*Output:?\s*([\s\S]*?)(?=\n\s*(?:Explanation:?|Example\s*2:?|Constraints:?)|$)/i,
  );
  const sampleInput = (exampleMatch?.[1] || fallbackSampleInput || '').trim().slice(0, 4000);
  const sampleOutput = (exampleMatch?.[2] || '').trim().slice(0, 4000);

  return {
    statement: mainPart.slice(0, 11500),
    constraintsText: constraintsText.slice(0, 1800),
    sampleInput,
    sampleOutput,
  };
}

export function parseCodeforcesStatementHtml(html) {
  const block = extractBalancedTagBlock(html, /<div\b[^>]*class=["'][^"']*problem-statement[^"']*["'][^>]*>/i);
  if (!block) return null;

  const headerHtml = extractBalancedTagBlock(block, /<div\b[^>]*class=["'][^"']*header[^"']*["'][^>]*>/i);
  const timeMatch = block.match(/<div\b[^>]*class=["'][^"']*time-limit[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const memMatch = block.match(/<div\b[^>]*class=["'][^"']*memory-limit[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const inputHtml = extractBalancedTagBlock(
    block,
    /<div\b[^>]*class=["'][^"']*input-specification[^"']*["'][^>]*>/i,
  );
  const outputHtml = extractBalancedTagBlock(
    block,
    /<div\b[^>]*class=["'][^"']*output-specification[^"']*["'][^>]*>/i,
  );
  const samplesHtml = extractBalancedTagBlock(
    block,
    /<div\b[^>]*class=["'][^"']*sample-tests[^"']*["'][^>]*>/i,
  );
  const noteHtml = extractBalancedTagBlock(
    block,
    /<div\b[^>]*class=["'][^"']*note[^"']*["'][^>]*>/i,
  );

  // Extract main narrative paragraphs between header end and input/output/sample sections
  let narrativeSrc = block;
  if (headerHtml) {
    const idx = narrativeSrc.indexOf(headerHtml);
    if (idx >= 0) narrativeSrc = narrativeSrc.slice(idx + headerHtml.length);
  }
  const stopIdx = narrativeSrc.search(
    /<div\b[^>]*class=["'][^"']*(?:input-specification|output-specification|sample-tests|note)[^"']*["'][^>]*>/i,
  );
  if (stopIdx >= 0) narrativeSrc = narrativeSrc.slice(0, stopIdx);

  const statementText = htmlToReadableText(narrativeSrc);
  const noteText = noteHtml
    ? htmlToReadableText(noteHtml.replace(/<div\b[^>]*class=["'][^"']*section-title[^"']*["'][^>]*>[\s\S]*?<\/div>/i, ''))
    : '';
  const fullStatement = noteText ? `${statementText}\n\nNote:\n${noteText}` : statementText;

  const inputFormat = inputHtml
    ? htmlToReadableText(
      inputHtml.replace(/<div\b[^>]*class=["'][^"']*section-title[^"']*["'][^>]*>[\s\S]*?<\/div>/i, ''),
    )
    : '';
  const outputFormat = outputHtml
    ? htmlToReadableText(
      outputHtml.replace(/<div\b[^>]*class=["'][^"']*section-title[^"']*["'][^>]*>[\s\S]*?<\/div>/i, ''),
    )
    : '';

  const sampleInMatch = samplesHtml.match(
    /<div\b[^>]*class=["'][^"']*input[^"']*["'][^>]*>[\s\S]*?<pre[^>]*>([\s\S]*?)<\/pre>/i,
  );
  const sampleOutMatch = samplesHtml.match(
    /<div\b[^>]*class=["'][^"']*output[^"']*["'][^>]*>[\s\S]*?<pre[^>]*>([\s\S]*?)<\/pre>/i,
  );

  const timeLimit = timeMatch ? htmlToReadableText(timeMatch[1]).replace(/^time limit per test\s*/i, '') : '';
  const memoryLimit = memMatch ? htmlToReadableText(memMatch[1]).replace(/^memory limit per test\s*/i, '') : '';

  return {
    statement: fullStatement.trim().slice(0, 11500),
    input_format: inputFormat.slice(0, 3000),
    output_format: outputFormat.slice(0, 3000),
    sample_input: sampleInMatch ? htmlToReadableText(sampleInMatch[1]).slice(0, 4000) : '',
    sample_output: sampleOutMatch ? htmlToReadableText(sampleOutMatch[1]).slice(0, 4000) : '',
    limits: [timeLimit && `Time: ${timeLimit}`, memoryLimit && `Memory: ${memoryLimit}`]
      .filter(Boolean)
      .join(' · '),
  };
}

function mapCodeforcesDifficulty(rating) {
  if (!Number.isFinite(rating) || rating <= 0) return 'medium';
  if (rating <= 1100) return 'easy';
  if (rating <= 1700) return 'medium';
  return 'hard';
}

async function queryLeetCodeGraphql(query, variables, fetchImpl, signal) {
  const response = await fetchImpl(LEETCODE_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Referer': 'https://leetcode.com/problemset/',
      'User-Agent': 'OSCC-Camp-Portal/1.0',
    },
    body: JSON.stringify({ query, variables }),
    signal: signal ?? AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    throw new Error(`LeetCode lookup returned HTTP ${response.status}.`);
  }
  const payload = await response.json();
  return payload?.data || null;
}

export async function fetchLeetCodeProblem(parsed, fetchImpl = globalThis.fetch, signal) {
  let slug = parsed.kind === 'slug' ? parsed.value : '';
  if (parsed.kind === 'number') {
    const searchData = await queryLeetCodeGraphql(
      `query questionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
        questionList(categorySlug: $categorySlug, limit: $limit, skip: $skip, filters: $filters) {
          data { questionFrontendId titleSlug }
        }
      }`,
      { categorySlug: '', skip: 0, limit: 50, filters: { searchKeywords: parsed.value } },
      fetchImpl,
      signal,
    );
    const list = searchData?.questionList?.data || [];
    const exact = list.find((item) => String(item.questionFrontendId) === parsed.value);
    if (!exact?.titleSlug) {
      throw new Error(`LeetCode problem #${parsed.value} was not found.`);
    }
    slug = exact.titleSlug;
  }

  const detailData = await queryLeetCodeGraphql(
    `query questionData($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        questionFrontendId
        title
        titleSlug
        difficulty
        isPaidOnly
        content
        sampleTestCase
        topicTags { name }
      }
    }`,
    { titleSlug: slug },
    fetchImpl,
    signal,
  );
  const q = detailData?.question;
  if (!q?.title) {
    throw new Error(`LeetCode problem "${slug}" was not found.`);
  }

  const sourceUrl = `https://leetcode.com/problems/${q.titleSlug || slug}/`;
  const tags = Array.isArray(q.topicTags) ? q.topicTags.map((t) => t.name).filter(Boolean) : [];
  const diffRaw = String(q.difficulty || 'medium').toLowerCase();
  const difficulty = ['easy', 'medium', 'hard'].includes(diffRaw) ? diffRaw : 'medium';
  const problemCode = `LC-${q.questionFrontendId || slug}`.slice(0, 24).toUpperCase();

  if (q.isPaidOnly || !q.content) {
    return {
      platform: 'leetcode',
      problem_code: problemCode,
      title: String(q.title).slice(0, 140),
      difficulty,
      statement: `LeetCode #${q.questionFrontendId}: ${q.title}\n\nSource: ${sourceUrl}`,
      input_format: '',
      output_format: '',
      constraints_text: tags.length ? `LeetCode · Topics: ${tags.join(', ')}` : 'LeetCode Premium problem',
      sample_input: String(q.sampleTestCase || '').slice(0, 4000),
      sample_output: '',
      source_url: sourceUrl,
      tags,
      partial: true,
      warning:
        'This is a LeetCode Premium problem, so statement body text is locked. Title and tags were imported.',
    };
  }

  const parsedParts = splitLeetCodeContent(q.content, q.sampleTestCase || '');
  const tagLine = tags.length ? `Topics: ${tags.join(', ')}` : '';
  const constraintsCombined = [parsedParts.constraintsText, tagLine].filter(Boolean).join('\n\n');

  return {
    platform: 'leetcode',
    problem_code: problemCode,
    title: String(q.title).slice(0, 140),
    difficulty,
    statement: `${parsedParts.statement}\n\nSource: ${sourceUrl}`.trim().slice(0, 12000),
    input_format: '',
    output_format: '',
    constraints_text: constraintsCombined.slice(0, 2000),
    sample_input: parsedParts.sampleInput,
    sample_output: parsedParts.sampleOutput,
    source_url: sourceUrl,
    tags,
    partial: false,
    warning: '',
  };
}

async function loadCodeforcesCatalog(fetchImpl, cache, signal) {
  const loader = async () => {
    const res = await fetchImpl(`${CODEFORCES_API_BASE}/problemset.problems`, {
      headers: { 'User-Agent': 'OSCC-Camp-Portal/1.0' },
      signal: signal ?? AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`Codeforces API returned HTTP ${res.status}.`);
    }
    const payload = await res.json();
    const list = payload?.result?.problems;
    if (!Array.isArray(list)) {
      throw new Error('Codeforces API returned an unexpected problem list.');
    }
    const map = new Map();
    for (const item of list) {
      if (item?.contestId && item?.index) {
        map.set(`${item.contestId}:${String(item.index).toUpperCase()}`, item);
      }
    }
    return map;
  };
  if (cache?.getOrLoad) {
    const entry = await cache.getOrLoad('cf:problemset:index', loader, {
      ttlMs: 900_000,
      staleTtlMs: 300_000,
      tags: ['cp-import'],
    });
    return entry.value;
  }
  return loader();
}

export async function fetchCodeforcesProblem(parsed, { fetchImpl = globalThis.fetch, cache, signal } = {}) {
  const key = `${parsed.contestId}:${parsed.index}`;
  const sourceUrl = `https://codeforces.com/problemset/problem/${parsed.contestId}/${parsed.index}`;

  let meta = null;
  try {
    const catalog = await loadCodeforcesCatalog(fetchImpl, cache, signal);
    meta = catalog.get(key) || null;
  } catch {
    meta = null;
  }

  if (!meta) {
    const contestRes = await fetchImpl(
      `${CODEFORCES_API_BASE}/contest.standings?contestId=${parsed.contestId}&from=1&count=1&showUnofficial=true`,
      {
        headers: { 'User-Agent': 'OSCC-Camp-Portal/1.0' },
        signal: signal ?? AbortSignal.timeout(10_000),
      },
    ).catch(() => null);
    if (contestRes?.ok) {
      const contestJson = await contestRes.json().catch(() => null);
      const list = contestJson?.result?.problems || [];
      meta = list.find((p) => String(p.index).toUpperCase() === parsed.index) || null;
    }
  }

  if (!meta) {
    throw new Error(`Codeforces problem ${parsed.contestId}${parsed.index} was not found.`);
  }

  const tags = Array.isArray(meta.tags) ? meta.tags : [];
  const rating = Number(meta.rating || 0);
  const difficulty = mapCodeforcesDifficulty(rating);
  const problemCode = `CF-${parsed.contestId}${parsed.index}`.slice(0, 24);
  const metaParts = [
    `Codeforces ${parsed.contestId}${parsed.index}`,
    rating > 0 ? `Rating ${rating}` : '',
    tags.length ? `Tags: ${tags.join(', ')}` : '',
  ].filter(Boolean);

  // Respect Codeforces bot protection: one plain request, never bypass Cloudflare challenges.
  let htmlParsed = null;
  let blockedReason = '';
  try {
    const htmlRes = await fetchImpl(sourceUrl, {
      headers: {
        'User-Agent': 'OSCC-Camp-Portal/1.0',
        'Accept': 'text/html,application/xhtml+xml',
      },
      signal: signal ?? AbortSignal.timeout(8_000),
    });
    const cfMitigated = htmlRes.headers?.get?.('cf-mitigated') || '';
    if (htmlRes.ok && !cfMitigated) {
      const html = await htmlRes.text();
      htmlParsed = parseCodeforcesStatementHtml(html);
    } else if (htmlRes.status === 403 || htmlRes.status === 503 || cfMitigated) {
      blockedReason = 'Cloudflare protection prevented reading the HTML statement directly from the server.';
    }
  } catch {
    blockedReason = 'Could not reach the Codeforces HTML page cleanly.';
  }

  if (htmlParsed?.statement) {
    return {
      platform: 'codeforces',
      problem_code: problemCode,
      title: String(meta.name).slice(0, 140),
      difficulty,
      statement: `${htmlParsed.statement}\n\nSource: ${sourceUrl}`.trim().slice(0, 12000),
      input_format: htmlParsed.input_format,
      output_format: htmlParsed.output_format,
      constraints_text: [...metaParts, htmlParsed.limits].filter(Boolean).join(' · ').slice(0, 2000),
      sample_input: htmlParsed.sample_input,
      sample_output: htmlParsed.sample_output,
      source_url: sourceUrl,
      tags,
      partial: false,
      warning: '',
    };
  }

  return {
    platform: 'codeforces',
    problem_code: problemCode,
    title: String(meta.name).slice(0, 140),
    difficulty,
    statement: `Solve Codeforces problem ${parsed.contestId}${parsed.index} — ${meta.name}.\n\nProblem link: ${sourceUrl}`,
    input_format: '',
    output_format: '',
    constraints_text: metaParts.join(' · ').slice(0, 2000),
    sample_input: '',
    sample_output: '',
    source_url: sourceUrl,
    tags,
    partial: true,
    warning:
      `Imported title, rating, and tags from Codeforces API (${blockedReason || 'HTML unavailable'}). Open the Codeforces link to copy the statement and samples, or import any LeetCode # for full statement extraction.`,
  };
}

export async function importExternalCpProblem(
  platformInput,
  refInput,
  { fetchImpl = globalThis.fetch, cache, signal } = {},
) {
  const parsed = parseExternalProblemRef(platformInput, refInput);
  if (parsed.platform === 'codeforces') {
    return fetchCodeforcesProblem(parsed, { fetchImpl, cache, signal });
  }
  return fetchLeetCodeProblem(parsed, fetchImpl, signal);
}
