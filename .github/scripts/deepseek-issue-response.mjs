import {
  assertNonEmptyParsedString,
  buildCacheFriendlySystemPrompt,
  callDeepSeekJsonWithRetries,
  ensureBotSignature,
  isMainModule,
  loadEventPayload,
  loadRepoDocsWithSpecs,
  printUsage,
  readTextFileIfExists,
  requireEnv,
  runGh,
  searchRepoSnippets,
  writeTempJson,
} from './deepseek-common.mjs';

export const ISSUE_RESPONSE_DOC_SPECS = Object.freeze([
  { fallbackPaths: ['AGENTS.md', 'CLAUDE.md'], maxChars: 6000 },
  { path: 'README.md', maxChars: 3500 },
  { path: 'package.json', maxChars: 4000 },
]);

export function buildSystemPrompt(basePrompt, docs = []) {
  return buildCacheFriendlySystemPrompt({
    basePrompt,
    implementationNotes: [
      'You are running through DeepSeek chat completions, not Codex tools.',
      'Return ONLY valid JSON with the shape {"body":"FULL_MARKDOWN_ISSUE_COMMENT"}.',
      'Keep the comment ready to post directly to GitHub.',
      'If you cite code or docs, cite only lines that appear in the supplied repo snippets.',
    ],
    docs,
  });
}

export function buildIssueResponseUserPrompt({
  repo,
  issueNumber,
  eventName,
  currentComment,
  issue,
  searchSnippets,
}) {
  return [
    `Repo: ${repo}`,
    `Issue number: ${issueNumber}`,
    `GitHub event: ${eventName}`,
    currentComment
      ? `Current human follow-up comment:\n${JSON.stringify(currentComment, null, 2)}`
      : 'Current human follow-up comment: none; this is an initial issue response.',
    '',
    'Issue metadata:',
    JSON.stringify(issue, null, 2),
    '',
    'Repository search snippets:',
    searchSnippets.length > 0 ? searchSnippets.join('\n') : 'No relevant repo snippets found.',
  ].join('\n');
}

async function main() {
  const apiKey = requireEnv('DEEPSEEK_API_KEY');
  const baseUrl = requireEnv('DEEPSEEK_BASE_URL');
  const model = requireEnv('DEEPSEEK_MODEL');
  const effort = process.env.DEEPSEEK_EFFORT || 'high';
  const payload = loadEventPayload();
  const issueNumber = String(payload.issue.number);
  const repo = payload.repository.full_name;
  const eventName = process.env.GITHUB_EVENT_NAME || 'unknown';
  const currentComment = payload.comment
    ? {
        id: payload.comment.id,
        author: payload.comment.user?.login || null,
        createdAt: payload.comment.created_at,
        body: payload.comment.body || '',
      }
    : null;

  const prompt = readTextFileIfExists('.github/prompts/issue-auto-response.md');
  if (!prompt) {
    throw new Error('Missing .github/prompts/issue-auto-response.md');
  }

  const issue = JSON.parse(
    runGh([
      'issue',
      'view',
      issueNumber,
      '-R',
      repo,
      '--json',
      'number,title,body,labels,author,url,comments',
    ]),
  );
  const docs = loadRepoDocsWithSpecs(ISSUE_RESPONSE_DOC_SPECS);
  const searchInput = [issue.title, issue.body || '', currentComment?.body || ''].join('\n');
  const searchSnippets = searchRepoSnippets(searchInput, 50);

  const systemPrompt = buildSystemPrompt(prompt, docs);
  const userPrompt = buildIssueResponseUserPrompt({
    repo,
    issueNumber,
    eventName,
    currentComment,
    issue,
    searchSnippets,
  });

  const { parsed, usage } = await callDeepSeekJsonWithRetries({
    apiKey,
    baseUrl,
    model,
    effort,
    systemPrompt,
    userPrompt,
  });

  const body = ensureBotSignature(assertNonEmptyParsedString(parsed, 'body'));
  const commentPayload = writeTempJson('deepseek-issue-comment', { body });
  runGh([
    'api',
    `repos/${repo}/issues/${issueNumber}/comments`,
    '--method',
    'POST',
    '--input',
    commentPayload,
  ]);
  printUsage('DeepSeek issue response', usage);
}

if (isMainModule(import.meta.url)) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
  });
}
