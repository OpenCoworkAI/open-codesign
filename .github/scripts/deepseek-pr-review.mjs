import {
  assertNonEmptyParsedString,
  buildCacheFriendlySystemPrompt,
  callDeepSeekJsonWithRetries,
  ensureBotSignature,
  filterUnifiedDiff,
  isLowSignalDiffPath,
  isMainModule,
  listPullRequestFiles,
  loadEventPayload,
  loadPullRequestFileExcerpts,
  loadRepoDocs,
  loadRepoDocsWithSpecs,
  printUsage,
  readTextFileIfExists,
  requireEnv,
  runGh,
  runGit,
  serializeDocs,
  truncate,
  writeTempJson,
} from './deepseek-common.mjs';

export const PR_REVIEW_DOC_SPECS = Object.freeze([
  { fallbackPaths: ['AGENTS.md', 'CLAUDE.md'], maxChars: 7000 },
  { path: '.github/PULL_REQUEST_TEMPLATE.md', maxChars: 2000 },
  { path: 'package.json', maxChars: 4000 },
]);

export function buildSystemPrompt(basePrompt, docs = []) {
  return buildCacheFriendlySystemPrompt({
    basePrompt,
    implementationNotes: [
      'You are running through DeepSeek chat completions, not Codex tools.',
      'Return ONLY valid JSON with the shape {"body":"FULL_MARKDOWN_REVIEW_BODY"}.',
      'Put every finding directly in the review body itself.',
      'Do not assume inline review comments are available.',
      'Keep the markdown body ready to post as a summary-only GitHub PR review.',
    ],
    docs,
  });
}

export function serializeFiles(files) {
  if (files.length === 0) {
    return 'No changed files metadata available.';
  }
  return files
    .map((file) => {
      const rename = file.previous_filename ? ` (renamed from ${file.previous_filename})` : '';
      const omitted = isLowSignalDiffPath(file.filename)
        ? ' [diff omitted: low-signal/generated file]'
        : '';
      return `- ${file.filename}${rename} | ${file.status} | +${file.additions}/-${file.deletions}${omitted}`;
    })
    .join('\n');
}

function buildFallbackDiffFromFiles(files) {
  const patches = files
    .filter((file) => file.patch && !isLowSignalDiffPath(file.filename))
    .map((file) => `### ${file.filename}\n${truncate(file.patch, 6000, `${file.filename} patch`)}`);
  return patches.join('\n\n');
}

export function buildPrReviewUserPrompt({
  repo,
  prNumber,
  currentHeadSha,
  isFollowUpReview,
  prMeta,
  files,
  excerpts,
  releaseContext,
  diff,
  followUpContext,
}) {
  const filteredDiff = filterUnifiedDiff(diff) || buildFallbackDiffFromFiles(files);
  return [
    `Repo: ${repo}`,
    `PR number: ${prNumber}`,
    `Current head SHA: ${currentHeadSha}`,
    `Review mode hint: ${isFollowUpReview ? 'follow-up after new commits' : 'initial'}`,
    '',
    'PR metadata:',
    JSON.stringify(prMeta, null, 2),
    '',
    'Changed files summary (full unified diff below; per-file patches omitted to avoid duplication):',
    serializeFiles(files),
    '',
    'PR head file excerpts:',
    serializeExcerpts(excerpts),
    '',
    'Release/distribution context:',
    truncate(releaseContext, 60000, 'release distribution context'),
    '',
    'Unified diff:',
    truncate(filteredDiff, 140000, 'PR diff'),
    '',
    'Follow-up context:',
    followUpContext,
  ].join('\n');
}

function serializeExcerpts(excerpts) {
  if (excerpts.length === 0) {
    return 'No PR-head file excerpts available.';
  }
  return excerpts.map((entry) => `## ${entry.path}\n${entry.content}`).join('\n\n');
}

function touchesReleasePath(files) {
  return files.some((file) => {
    const name = file.filename;
    return (
      name === '.github/workflows/release.yml' ||
      name === '.github/workflows/packaging-smoke.yml' ||
      name.startsWith('packaging/') ||
      name.startsWith('.github/releases/') ||
      name === 'CHANGELOG.md'
    );
  });
}

function loadReleaseContext(files) {
  if (!touchesReleasePath(files)) {
    return 'No release or distribution files changed.';
  }

  const paths = [
    '.github/workflows/release.yml',
    '.github/workflows/packaging-smoke.yml',
    'packaging/update-shas.sh',
    'packaging/README.md',
    'packaging/homebrew/Casks/open-codesign.rb',
    'packaging/scoop/bucket/open-codesign.json',
    'packaging/winget/manifests/o/OpenCoworkAI/OpenCoDesign/0.2.0/OpenCoworkAI.OpenCoDesign.yaml',
    'packaging/winget/manifests/o/OpenCoworkAI/OpenCoDesign/0.2.0/OpenCoworkAI.OpenCoDesign.installer.yaml',
    'packaging/winget/manifests/o/OpenCoworkAI/OpenCoDesign/0.2.0/OpenCoworkAI.OpenCoDesign.locale.en-US.yaml',
    'packaging/flatpak/ai.opencowork.codesign.yaml',
  ];

  const localContext = loadRepoDocs(paths, 9000);
  let releaseChecksums = '';
  try {
    releaseChecksums = runGh([
      'release',
      'download',
      'v0.2.0',
      '-R',
      'OpenCoworkAI/open-codesign',
      '--pattern',
      'SHA256SUMS.txt',
      '--output',
      '-',
    ]);
  } catch (error) {
    releaseChecksums = `Could not load v0.2.0 SHA256SUMS.txt: ${error.message}`;
  }

  let homebrew = '';
  try {
    homebrew = runGh([
      'api',
      'repos/OpenCoworkAI/homebrew-tap/contents/Casks/open-codesign.rb',
      '--jq',
      '.content',
    ]);
    homebrew = Buffer.from(homebrew, 'base64').toString('utf8');
  } catch (error) {
    homebrew = `Could not load live Homebrew tap cask: ${error.message}`;
  }

  let scoop = '';
  try {
    scoop = runGh([
      'api',
      'repos/OpenCoworkAI/scoop-bucket/contents/bucket/open-codesign.json',
      '--jq',
      '.content',
    ]);
    scoop = Buffer.from(scoop, 'base64').toString('utf8');
  } catch (error) {
    scoop = `Could not load live Scoop bucket manifest: ${error.message}`;
  }

  return [
    'Release/distribution validation context:',
    serializeDocs(localContext),
    '## GitHub Release v0.2.0 SHA256SUMS.txt',
    releaseChecksums,
    '## Live OpenCoworkAI/homebrew-tap Cask',
    homebrew,
    '## Live OpenCoworkAI/scoop-bucket manifest',
    scoop,
  ].join('\n\n');
}

function loadPullRequestDiff(prNumber, repo, prMeta) {
  try {
    return runGh(['pr', 'diff', prNumber, '-R', repo]);
  } catch (error) {
    const message = String(error?.message || error);
    if (!message.includes('diff exceeded the maximum number of files')) {
      throw error;
    }
    const baseRef = prMeta.baseRefName;
    const headRef = `refs/remotes/pull/${prNumber}/head`;
    const localDiff = runGit([
      'diff',
      '--find-renames',
      '--unified=80',
      `origin/${baseRef}...${headRef}`,
    ]);
    return [
      'GitHub PR diff API refused this large PR diff (>300 files); using local git diff.',
      localDiff,
    ].join('\n\n');
  }
}

export function resolvePrReviewTarget(env = process.env, payload = null) {
  const rawPrNumber = env.PR_NUMBER || payload?.pull_request?.number;
  const prNumber = rawPrNumber !== undefined && rawPrNumber !== null ? String(rawPrNumber).trim() : '';
  if (!/^\d+$/.test(prNumber)) {
    throw new Error(
      'Missing valid pull request number (PR_NUMBER or event payload.pull_request.number)',
    );
  }
  const repo = String(env.GITHUB_REPOSITORY || payload?.repository?.full_name || '').trim();
  if (!repo) {
    throw new Error(
      'Missing repository full name (GITHUB_REPOSITORY or event payload.repository.full_name)',
    );
  }
  const currentHeadSha = String(env.CURRENT_HEAD_SHA || payload?.pull_request?.head?.sha || '').trim();
  if (!currentHeadSha) {
    throw new Error(
      'Missing current PR head SHA (CURRENT_HEAD_SHA or event payload.pull_request.head.sha)',
    );
  }
  return { prNumber, repo, currentHeadSha };
}

async function main() {
  const apiKey = requireEnv('DEEPSEEK_API_KEY');
  const baseUrl = requireEnv('DEEPSEEK_BASE_URL');
  const model = requireEnv('DEEPSEEK_MODEL');
  const effort = process.env.DEEPSEEK_EFFORT || 'high';
  const payload = process.env.GITHUB_EVENT_PATH ? loadEventPayload() : null;
  const { prNumber, repo, currentHeadSha } = resolvePrReviewTarget(process.env, payload);
  const latestBotReviewId = process.env.LATEST_BOT_REVIEW_ID || '';
  const latestBotReviewCommit = process.env.LATEST_BOT_REVIEW_COMMIT || '';
  const isFollowUpReview = process.env.IS_FOLLOW_UP_REVIEW === 'true';

  const prompt = readTextFileIfExists('.github/prompts/codex-pr-review.md');
  if (!prompt) {
    throw new Error('Missing .github/prompts/codex-pr-review.md');
  }

  const prMeta = JSON.parse(
    runGh([
      'pr',
      'view',
      prNumber,
      '-R',
      repo,
      '--json',
      'number,title,body,labels,author,additions,deletions,changedFiles,headRefOid,baseRefName,headRefName,url',
    ]),
  );
  const files = listPullRequestFiles(repo, prNumber);
  const diff = loadPullRequestDiff(prNumber, repo, prMeta);
  const docs = loadRepoDocsWithSpecs(PR_REVIEW_DOC_SPECS);
  const excerpts = loadPullRequestFileExcerpts(
    prNumber,
    files.map((file) => file.filename),
    8,
    5000,
  );
  const releaseContext = loadReleaseContext(files);

  let followUpContext = 'None.';
  if (isFollowUpReview && latestBotReviewId) {
    const review = runGh(['api', `repos/${repo}/pulls/${prNumber}/reviews/${latestBotReviewId}`]);
    const reviewComments = runGh([
      'api',
      `repos/${repo}/pulls/${prNumber}/reviews/${latestBotReviewId}/comments`,
    ]);
    let compareDiff = '';
    if (latestBotReviewCommit && latestBotReviewCommit !== currentHeadSha) {
      compareDiff = filterUnifiedDiff(
        runGh([
          'api',
          '-H',
          'Accept: application/vnd.github.v3.diff',
          `repos/${repo}/compare/${latestBotReviewCommit}...${currentHeadSha}`,
        ]),
      );
    }
    followUpContext = [
      'Previous bot review:',
      truncate(review, 8000, 'previous review'),
      'Previous bot review comments:',
      truncate(reviewComments, 8000, 'previous review comments'),
      compareDiff
        ? `Compare diff since previous review:\n${truncate(compareDiff, 24000, 'compare diff')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  const systemPrompt = buildSystemPrompt(prompt, docs);
  const userPrompt = buildPrReviewUserPrompt({
    repo,
    prNumber,
    currentHeadSha,
    isFollowUpReview,
    prMeta,
    files,
    excerpts,
    releaseContext,
    diff,
    followUpContext,
  });

  const { parsed, usage } = await callDeepSeekJsonWithRetries({
    apiKey,
    baseUrl,
    model,
    effort,
    systemPrompt,
    userPrompt,
    // Review reasoning and final JSON share the output budget; keep recovery bounded.
    maxTokens: 16_384,
    maxRetryTokens: 32_768,
  });

  const body = ensureBotSignature(assertNonEmptyParsedString(parsed, 'body'));
  const liveHeadSha = runGh([
    'pr',
    'view',
    prNumber,
    '-R',
    repo,
    '--json',
    'headRefOid',
    '-q',
    '.headRefOid',
  ]);
  if (liveHeadSha !== currentHeadSha) {
    console.log(`PR head moved from ${currentHeadSha} to ${liveHeadSha}; skipping stale review.`);
    return;
  }

  const reviewPayload = writeTempJson('deepseek-pr-review', {
    event: 'COMMENT',
    commit_id: currentHeadSha,
    body,
  });
  runGh([
    'api',
    `repos/${repo}/pulls/${prNumber}/reviews`,
    '--method',
    'POST',
    '--input',
    reviewPayload,
  ]);
  printUsage('DeepSeek PR review', usage);
}

if (isMainModule(import.meta.url)) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
  });
}
