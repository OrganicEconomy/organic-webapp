import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { deployApp } from './deploy-app.mjs';
import { git } from './git.mjs';
import { createSandbox } from './support/sandbox.mjs';

describe('deployApp', () => {
  let sandbox;

  function deployBuild(files) {
    deployApp({
      webappDir: sandbox.webappDir,
      siteRepositoryDir: sandbox.siteRepositoryDir,
      buildApp: sandbox.buildThatProduces(files),
    });
  }

  function assertPreviousAppIsKept() {
    assert.ok(existsSync(join(sandbox.siteRepositoryDir, 'app', 'main-OLD.js')));
  }

  beforeEach(() => {
    sandbox = createSandbox();
  });

  afterEach(() => {
    sandbox.dispose();
  });

  it('should publish the new build in the app folder and remove the previous one', () => {
    deployBuild({
      'index.html': '<script src="main-NEW.js"></script>',
      'main-NEW.js': 'new build',
    });

    assert.deepEqual(sandbox.publishedFilesIn('app'), ['app/index.html', 'app/main-NEW.js']);
  });

  it('should publish the files of the build even when the site repository ignores them', () => {
    deployBuild({ 'index.html': 'new build', 'main.js.map': 'source map' });

    assert.deepEqual(sandbox.publishedFilesIn('app'), ['app/index.html', 'app/main.js.map']);
  });

  it('should publish even when the main branch of the site repository has no upstream', () => {
    git(sandbox.siteRepositoryDir, 'branch', '--unset-upstream');

    deployBuild({ 'index.html': 'new build' });

    assert.deepEqual(sandbox.publishedFilesIn('app'), ['app/index.html']);
  });

  it('should give the previous app back to the site repository when the commit fails', () => {
    sandbox.rejectCommitsOfSite();

    assert.throws(
      () => deployBuild({ 'index.html': 'new build', 'main-NEW.js': 'new build' }),
      /Could not commit the app, the previous one was restored.*pre-commit rejected by the test/s,
    );

    assert.equal(git(sandbox.siteRepositoryDir, 'status', '--porcelain'), '');
    assertPreviousAppIsKept();
    assert.ok(!existsSync(join(sandbox.siteRepositoryDir, 'app', 'main-NEW.js')));
  });

  it('should say what to do when the app is committed but the push is refused', () => {
    sandbox.rejectPushesToSite();

    assert.throws(
      () => deployBuild({ 'index.html': 'new build' }),
      /committed in .*pages but not pushed: run "git push origin main" there.*pre-receive rejected by the test/s,
    );

    assert.deepEqual(sandbox.publishedFilesIn('app'), ['app/index.html', 'app/main-OLD.js']);
  });

  it('should leave the other files of the site untouched', () => {
    const cnameBefore = sandbox.publishedContentOf('CNAME');
    const homePageBefore = sandbox.publishedContentOf('index.html');

    deployBuild({ 'index.html': 'new build' });

    assert.equal(sandbox.publishedContentOf('CNAME'), cnameBefore);
    assert.equal(sandbox.publishedContentOf('index.html'), homePageBefore);
  });

  it('should name the commit after the webapp version it was built from', () => {
    deployBuild({ 'index.html': 'new build' });

    assert.equal(sandbox.lastPublishedMessage(), `update webapp (${sandbox.webappVersion()})`);
  });

  it('should not commit anything when the build is already published', () => {
    deployBuild({ 'index.html': 'same build' });
    const commitCountAfterFirstDeploy = sandbox.publishedCommitCount();

    deployBuild({ 'index.html': 'same build' });

    assert.equal(sandbox.publishedCommitCount(), commitCountAfterFirstDeploy);
  });

  it('should refuse to deploy when the site repository has uncommitted changes', () => {
    sandbox.writeFiles(sandbox.siteRepositoryDir, { 'index.html': 'edited by hand' });

    assert.throws(
      () => deployBuild({ 'index.html': 'new build' }),
      /pages has uncommitted changes/,
    );
  });

  it('should refuse to deploy when the webapp has uncommitted changes', () => {
    sandbox.writeFiles(sandbox.webappDir, { 'package.json': '{"edited": true}' });

    assert.throws(
      () => deployBuild({ 'index.html': 'new build' }),
      /webapp has uncommitted changes/,
    );
  });

  it('should refuse to deploy when the site repository is not on the main branch', () => {
    git(sandbox.siteRepositoryDir, 'switch', '--create', 'feature');

    assert.throws(
      () => deployBuild({ 'index.html': 'new build' }),
      /pages is on branch feature, not main/,
    );
  });

  it('should refuse to deploy when the webapp is not on the main branch', () => {
    git(sandbox.webappDir, 'switch', '--create', 'feature');

    assert.throws(
      () => deployBuild({ 'index.html': 'new build' }),
      /webapp is on branch feature, not main/,
    );
  });

  it('should refuse to deploy when the site repository is behind origin', () => {
    sandbox.publishFromElsewhere('pages', { 'blog.html': 'a new post' });

    assert.throws(
      () => deployBuild({ 'index.html': 'new build' }),
      /pages is not in sync with origin\/main \(0 ahead, 1 behind\)/,
    );
  });

  it('should refuse to deploy when the webapp has diverged from origin', () => {
    sandbox.writeFiles(sandbox.webappDir, { 'local.txt': 'not pushed' });
    git(sandbox.webappDir, 'add', '.');
    git(sandbox.webappDir, 'commit', '-m', 'local commit');
    sandbox.publishFromElsewhere('webapp', { 'first.txt': 'pushed elsewhere' });
    sandbox.publishFromElsewhere('webapp', { 'second.txt': 'pushed elsewhere too' });

    assert.throws(
      () => deployBuild({ 'index.html': 'new build' }),
      /webapp is not in sync with origin\/main \(1 ahead, 2 behind\)/,
    );
  });

  it('should refuse to deploy when the site repository has a commit that is not pushed', () => {
    sandbox.writeFiles(sandbox.siteRepositoryDir, { 'draft.html': 'not pushed' });
    git(sandbox.siteRepositoryDir, 'add', '.');
    git(sandbox.siteRepositoryDir, 'commit', '-m', 'local commit');

    assert.throws(
      () => deployBuild({ 'index.html': 'new build' }),
      /pages is not in sync with origin\/main \(1 ahead, 0 behind\)/,
    );
  });

  it('should refuse to deploy when the site repository is not cloned next to the webapp', () => {
    const missingRepositoryDir = join(sandbox.siteRepositoryDir, '..', 'not-cloned');

    assert.throws(
      () =>
        deployApp({
          webappDir: sandbox.webappDir,
          siteRepositoryDir: missingRepositoryDir,
          buildApp: sandbox.buildThatProduces({ 'index.html': 'new build' }),
        }),
      /No git repository found at .*not-cloned: clone not-cloned there first/,
    );
  });

  it('should keep the published app when the build leaves no index.html', () => {
    assert.throws(() => deployBuild({}), /The build left no index\.html in/);

    assertPreviousAppIsKept();
  });

  it('should not build the app when a repository is not ready to publish', () => {
    sandbox.writeFiles(sandbox.siteRepositoryDir, { 'index.html': 'edited by hand' });
    let hasBuildStarted = false;

    assert.throws(
      () =>
        deployApp({
          webappDir: sandbox.webappDir,
          siteRepositoryDir: sandbox.siteRepositoryDir,
          buildApp: () => {
            hasBuildStarted = true;
          },
        }),
      /pages has uncommitted changes/,
    );

    assert.equal(hasBuildStarted, false);
  });

  it('should let the error of a failing build through and keep the published app', () => {
    const failingBuild = () => {
      throw new Error('build exploded');
    };

    assert.throws(
      () =>
        deployApp({
          webappDir: sandbox.webappDir,
          siteRepositoryDir: sandbox.siteRepositoryDir,
          buildApp: failingBuild,
        }),
      /build exploded/,
    );

    assertPreviousAppIsKept();
  });
});
