import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildOutputDirectory } from '../deploy-app.mjs';
import { git } from '../git.mjs';

const PAGES_FILES = {
  '.gitignore': '*.map\n',
  CNAME: 'economie-organique.fr\n',
  'index.html': '<h1>the site</h1>',
  'app/index.html': '<script src="main-OLD.js"></script>',
  'app/main-OLD.js': 'old build',
};

const WEBAPP_FILES = {
  '.gitignore': '/dist\n',
  'package.json': '{}',
};

export function createSandbox() {
  const root = mkdtempSync(join(tmpdir(), 'deploy-sandbox-'));
  const pages = createRepository(root, 'pages', PAGES_FILES);
  const webapp = createRepository(root, 'webapp', WEBAPP_FILES);

  const repositories = { pages, webapp };

  return {
    webappDir: webapp.workDir,
    siteRepositoryDir: pages.workDir,
    publishFromElsewhere: (name, files) =>
      publishFromAnotherClone(root, repositories[name].originDir, files),
    buildThatProduces: (files) => () => writeFiles(buildOutputDirectory(webapp.workDir), files),
    writeFiles,
    rejectCommitsOfSite: () => installFailingHook(join(pages.workDir, '.git'), 'pre-commit'),
    rejectPushesToSite: () => installFailingHook(pages.originDir, 'pre-receive'),
    publishedFilesIn: (folder) => listPublishedFiles(pages.originDir, folder),
    publishedContentOf: (file) => git(pages.originDir, 'show', `main:${file}`),
    lastPublishedMessage: () => git(pages.originDir, 'log', '-1', '--format=%s', 'main'),
    publishedCommitCount: () => Number(git(pages.originDir, 'rev-list', '--count', 'main')),
    webappVersion: () => git(webapp.workDir, 'rev-parse', '--short', 'HEAD'),
    dispose: () => rmSync(root, { recursive: true, force: true }),
  };
}

function installFailingHook(gitDir, hookName) {
  const hookPath = join(gitDir, 'hooks', hookName);
  writeFileSync(hookPath, `#!/bin/sh\necho "${hookName} rejected by the test" >&2\nexit 1\n`);
  chmodSync(hookPath, 0o755);
}

function listPublishedFiles(originDir, folder) {
  const names = git(originDir, 'ls-tree', '-r', '--name-only', 'main', '--', folder);
  return names.split('\n').filter(Boolean);
}

function publishFromAnotherClone(root, originDir, files) {
  const cloneDir = mkdtempSync(join(root, 'other-clone-'));
  git(root, 'clone', originDir, cloneDir);
  configureIdentity(cloneDir);
  writeFiles(cloneDir, files);
  git(cloneDir, 'add', '.');
  git(cloneDir, 'commit', '-m', 'commit from elsewhere');
  git(cloneDir, 'push');
}

function configureIdentity(workDir) {
  git(workDir, 'config', 'user.name', 'Test');
  git(workDir, 'config', 'user.email', 'test@example.com');
}

function cloneEmptyOrigin(root, name) {
  const originDir = join(root, `${name}-origin.git`);
  const workDir = join(root, name);
  git(root, 'init', '--bare', '--initial-branch=main', originDir);
  git(root, 'clone', originDir, workDir);
  configureIdentity(workDir);
  git(workDir, 'switch', '-C', 'main');
  return { originDir, workDir };
}

function createRepository(root, name, files) {
  const { originDir, workDir } = cloneEmptyOrigin(root, name);
  writeFiles(workDir, files);
  git(workDir, 'add', '.');
  git(workDir, 'commit', '-m', 'initial commit');
  git(workDir, 'push', '--set-upstream', 'origin', 'main');
  return { originDir, workDir };
}

function writeFiles(directory, files) {
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(directory, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}
