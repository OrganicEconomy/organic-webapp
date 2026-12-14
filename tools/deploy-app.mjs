import { execSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { git } from './git.mjs';

export function buildOutputDirectory(webappDir) {
  return join(webappDir, 'dist', 'organic-webapp', 'browser');
}

function assertIsGitRepository(directory) {
  if (!existsSync(join(directory, '.git'))) {
    throw new Error(
      `No git repository found at ${directory}: clone ${basename(directory)} there first.`,
    );
  }
}

function assertHasNoUncommittedChanges(directory) {
  if (git(directory, 'status', '--porcelain') !== '') {
    throw new Error(
      `${basename(directory)} has uncommitted changes, commit or discard them first (${directory}).`,
    );
  }
}

function assertIsOnMainBranch(directory) {
  const branch = git(directory, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'main') {
    throw new Error(`${basename(directory)} is on branch ${branch}, not main (${directory}).`);
  }
}

function fetchOrigin(directory) {
  git(directory, 'fetch', 'origin');
}

function countCommitsAheadAndBehindOrigin(directory) {
  const aheadAndBehindCounts = git(
    directory,
    'rev-list',
    '--left-right',
    '--count',
    'HEAD...origin/main',
  );
  const [ahead, behind] = aheadAndBehindCounts.split(/\s+/).map(Number);
  return { ahead, behind };
}

function assertIsSyncedWithOrigin(directory) {
  const { ahead, behind } = countCommitsAheadAndBehindOrigin(directory);
  if (ahead > 0 || behind > 0) {
    throw new Error(
      `${basename(directory)} is not in sync with origin/main (${ahead} ahead, ${behind} behind): pull or push it first (${directory}).`,
    );
  }
}

function assertIsReadyToPublish(directory) {
  assertIsGitRepository(directory);
  assertHasNoUncommittedChanges(directory);
  assertIsOnMainBranch(directory);
  fetchOrigin(directory);
  assertIsSyncedWithOrigin(directory);
}

function runProductionBuild(webappDir) {
  execSync('npm run build', { cwd: webappDir, stdio: 'inherit' });
}

function assertBuildHasIndexHtml(webappDir) {
  const outputDir = buildOutputDirectory(webappDir);
  if (!existsSync(join(outputDir, 'index.html'))) {
    throw new Error(`The build left no index.html in ${outputDir}, the published app was kept.`);
  }
}

function replaceAppWithBuild({ webappDir, siteRepositoryDir }) {
  const appDir = join(siteRepositoryDir, 'app');
  rmSync(appDir, { recursive: true, force: true });
  cpSync(buildOutputDirectory(webappDir), appDir, { recursive: true });
}

function stageApp(siteRepositoryDir) {
  git(siteRepositoryDir, 'add', '--force', 'app');
}

function hasStagedChanges(siteRepositoryDir) {
  return git(siteRepositoryDir, 'diff', '--cached', '--name-only') !== '';
}

function giveBackPreviousApp(siteRepositoryDir) {
  git(siteRepositoryDir, 'restore', '--staged', '--worktree', '--', 'app');
  git(siteRepositoryDir, 'clean', '-fdx', '--', 'app');
}

function commitApp({ siteRepositoryDir, webappVersion }) {
  try {
    git(siteRepositoryDir, 'commit', '-m', `update webapp (${webappVersion})`);
  } catch (error) {
    giveBackPreviousApp(siteRepositoryDir);
    throw new Error(`Could not commit the app, the previous one was restored: ${error.message}`);
  }
}

function pushApp(siteRepositoryDir) {
  try {
    git(siteRepositoryDir, 'push', 'origin', 'main');
  } catch (error) {
    throw new Error(
      `The app is committed in ${siteRepositoryDir} but not pushed: run "git push origin main" there, or "git reset --hard origin/main" to give it up. ${error.message}`,
    );
  }
}

function commitAndPushAppBuild({ webappDir, siteRepositoryDir }) {
  const webappVersion = git(webappDir, 'rev-parse', '--short', 'HEAD');
  commitApp({ siteRepositoryDir, webappVersion });
  pushApp(siteRepositoryDir);
  console.log(`Deployed webapp ${webappVersion} to ${basename(siteRepositoryDir)}.`);
}

export function deployApp({
  webappDir,
  siteRepositoryDir,
  buildApp = () => runProductionBuild(webappDir),
}) {
  assertIsReadyToPublish(webappDir);
  assertIsReadyToPublish(siteRepositoryDir);
  buildApp();
  assertBuildHasIndexHtml(webappDir);
  replaceAppWithBuild({ webappDir, siteRepositoryDir });
  stageApp(siteRepositoryDir);
  if (!hasStagedChanges(siteRepositoryDir)) {
    console.log('Nothing to deploy: the published app is already up to date.');
    return;
  }
  commitAndPushAppBuild({ webappDir, siteRepositoryDir });
}
