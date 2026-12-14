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
  const counts = git(directory, 'rev-list', '--left-right', '--count', 'HEAD...origin/main');
  const [ahead, behind] = counts.split(/\s+/).map(Number);
  return { ahead, behind };
}

function assertIsInSyncWithOrigin(directory) {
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
  assertIsInSyncWithOrigin(directory);
}

function buildProductionApp(webappDir) {
  execSync('npm run build', { cwd: webappDir, stdio: 'inherit' });
}

function assertBuildHasAnEntryPoint(webappDir) {
  const outputDir = buildOutputDirectory(webappDir);
  if (!existsSync(join(outputDir, 'index.html'))) {
    throw new Error(`The build left no index.html in ${outputDir}, the published app was kept.`);
  }
}

function replaceAppWithBuild({ webappDir, pagesDir }) {
  const appDir = join(pagesDir, 'app');
  rmSync(appDir, { recursive: true, force: true });
  cpSync(buildOutputDirectory(webappDir), appDir, { recursive: true });
}

function stageApp(pagesDir) {
  git(pagesDir, 'add', '--force', 'app');
}

function hasStagedChanges(pagesDir) {
  return git(pagesDir, 'diff', '--cached', '--name-only') !== '';
}

function giveBackPreviousApp(pagesDir) {
  git(pagesDir, 'restore', '--staged', '--worktree', '--', 'app');
  git(pagesDir, 'clean', '-fdx', '--', 'app');
}

function commitApp({ pagesDir, webappVersion }) {
  try {
    git(pagesDir, 'commit', '-m', `update webapp (${webappVersion})`);
  } catch (error) {
    giveBackPreviousApp(pagesDir);
    throw new Error(`Could not commit the app, the previous one was restored: ${error.message}`);
  }
}

function pushApp(pagesDir) {
  try {
    git(pagesDir, 'push', 'origin', 'main');
  } catch (error) {
    throw new Error(
      `The app is committed in ${pagesDir} but not pushed: run "git push origin main" there, or "git reset --hard origin/main" to give it up. ${error.message}`,
    );
  }
}

function commitAndPushApp({ webappDir, pagesDir }) {
  const webappVersion = git(webappDir, 'rev-parse', '--short', 'HEAD');
  commitApp({ pagesDir, webappVersion });
  pushApp(pagesDir);
  console.log(`Deployed webapp ${webappVersion} to ${basename(pagesDir)}.`);
}

export function deployApp({ webappDir, pagesDir, buildApp = () => buildProductionApp(webappDir) }) {
  assertIsReadyToPublish(webappDir);
  assertIsReadyToPublish(pagesDir);
  buildApp();
  assertBuildHasAnEntryPoint(webappDir);
  replaceAppWithBuild({ webappDir, pagesDir });
  stageApp(pagesDir);
  if (!hasStagedChanges(pagesDir)) {
    console.log('Nothing to deploy: the published app is already up to date.');
    return;
  }
  commitAndPushApp({ webappDir, pagesDir });
}
