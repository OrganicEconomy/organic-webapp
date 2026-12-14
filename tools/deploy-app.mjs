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

function assertIsInSyncWithOrigin(directory) {
  git(directory, 'fetch', 'origin');
  const counts = git(directory, 'rev-list', '--left-right', '--count', 'HEAD...origin/main');
  const [ahead, behind] = counts.split(/\s+/).map(Number);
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

function hasAppChanged(pagesDir) {
  return git(pagesDir, 'status', '--porcelain', '--', 'app') !== '';
}

function commitAndPushApp({ webappDir, pagesDir }) {
  const webappVersion = git(webappDir, 'rev-parse', '--short', 'HEAD');
  git(pagesDir, 'add', 'app');
  git(pagesDir, 'commit', '-m', `update webapp (${webappVersion})`);
  git(pagesDir, 'push');
  console.log(`Deployed webapp ${webappVersion} to ${basename(pagesDir)}.`);
}

export function deployApp({ webappDir, pagesDir, buildApp = () => buildProductionApp(webappDir) }) {
  assertIsReadyToPublish(webappDir);
  assertIsReadyToPublish(pagesDir);
  buildApp();
  assertBuildHasAnEntryPoint(webappDir);
  replaceAppWithBuild({ webappDir, pagesDir });
  if (!hasAppChanged(pagesDir)) {
    console.log('Nothing to deploy: the published app is already up to date.');
    return;
  }
  commitAndPushApp({ webappDir, pagesDir });
}
