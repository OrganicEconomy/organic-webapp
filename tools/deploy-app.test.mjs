import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { deployApp } from './deploy-app.mjs';
import { git } from './git.mjs';
import { createSandbox } from './support/sandbox.mjs';

describe('deployApp', () => {
  let sandbox;

  function deployBuildOf(files) {
    deployApp({
      webappDir: sandbox.webappDir,
      pagesDir: sandbox.pagesDir,
      buildApp: sandbox.buildProducing(files),
    });
  }

  beforeEach(() => {
    sandbox = createSandbox();
  });

  afterEach(() => {
    sandbox.dispose();
  });

  it('should publish the new build in the app folder and remove the previous one', () => {
    deployBuildOf({
      'index.html': '<script src="main-NEW.js"></script>',
      'main-NEW.js': 'new build',
    });

    assert.deepEqual(sandbox.publishedFilesIn('app'), ['app/index.html', 'app/main-NEW.js']);
  });

  it('should leave the other files of the site untouched', () => {
    deployBuildOf({ 'index.html': 'new build' });

    assert.deepEqual(sandbox.publishedFilesIn('CNAME'), ['CNAME']);
    assert.deepEqual(sandbox.publishedFilesIn('index.html'), ['index.html']);
  });

  it('should name the commit after the webapp version it was built from', () => {
    deployBuildOf({ 'index.html': 'new build' });

    assert.equal(sandbox.lastPublishedMessage(), `update webapp (${sandbox.webappVersion()})`);
  });

  it('should not commit anything when the build is already published', () => {
    deployBuildOf({ 'index.html': 'same build' });
    const commitCountAfterFirstDeploy = sandbox.publishedCommitCount();

    deployBuildOf({ 'index.html': 'same build' });

    assert.equal(sandbox.publishedCommitCount(), commitCountAfterFirstDeploy);
  });

  it('should refuse to deploy when the site repository has uncommitted changes', () => {
    sandbox.writeFiles(sandbox.pagesDir, { 'index.html': 'edited by hand' });

    assert.throws(
      () => deployBuildOf({ 'index.html': 'new build' }),
      /pages has uncommitted changes/,
    );
  });

  it('should refuse to deploy when the webapp has uncommitted changes', () => {
    sandbox.writeFiles(sandbox.webappDir, { 'package.json': '{"edited": true}' });

    assert.throws(
      () => deployBuildOf({ 'index.html': 'new build' }),
      /webapp has uncommitted changes/,
    );
  });

  it('should refuse to deploy when the site repository is not on the main branch', () => {
    git(sandbox.pagesDir, 'switch', '--create', 'feature');

    assert.throws(
      () => deployBuildOf({ 'index.html': 'new build' }),
      /pages is on branch feature, not main/,
    );
  });

  it('should refuse to deploy when the webapp is not on the main branch', () => {
    git(sandbox.webappDir, 'switch', '--create', 'feature');

    assert.throws(
      () => deployBuildOf({ 'index.html': 'new build' }),
      /webapp is on branch feature, not main/,
    );
  });

  it('should refuse to deploy when the site repository is behind origin', () => {
    sandbox.publishFromElsewhere('pages', { 'blog.html': 'a new post' });

    assert.throws(
      () => deployBuildOf({ 'index.html': 'new build' }),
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
      () => deployBuildOf({ 'index.html': 'new build' }),
      /webapp is not in sync with origin\/main \(1 ahead, 2 behind\)/,
    );
  });

  it('should refuse to deploy when the site repository has a commit that is not pushed', () => {
    sandbox.writeFiles(sandbox.pagesDir, { 'draft.html': 'not pushed' });
    git(sandbox.pagesDir, 'add', '.');
    git(sandbox.pagesDir, 'commit', '-m', 'local commit');

    assert.throws(
      () => deployBuildOf({ 'index.html': 'new build' }),
      /pages is not in sync with origin\/main \(1 ahead, 0 behind\)/,
    );
  });

  it('should refuse to deploy when the site repository is not cloned next to the webapp', () => {
    const notClonedDir = join(sandbox.pagesDir, '..', 'not-cloned');

    assert.throws(
      () =>
        deployApp({
          webappDir: sandbox.webappDir,
          pagesDir: notClonedDir,
          buildApp: sandbox.buildProducing({ 'index.html': 'new build' }),
        }),
      /No git repository found at .*not-cloned: clone not-cloned there first/,
    );
  });

  it('should keep the published app when the build leaves no index.html', () => {
    assert.throws(() => deployBuildOf({}), /The build left no index\.html in/);

    assert.ok(existsSync(join(sandbox.pagesDir, 'app', 'main-OLD.js')));
  });

  it('should not build the app when a repository is not ready to publish', () => {
    sandbox.writeFiles(sandbox.pagesDir, { 'index.html': 'edited by hand' });
    let hasBuilt = false;

    assert.throws(() =>
      deployApp({
        webappDir: sandbox.webappDir,
        pagesDir: sandbox.pagesDir,
        buildApp: () => {
          hasBuilt = true;
        },
      }),
    );

    assert.equal(hasBuilt, false);
  });

  it('should let the error of a failing build through and keep the published app', () => {
    const failingBuild = () => {
      throw new Error('build exploded');
    };

    assert.throws(
      () =>
        deployApp({
          webappDir: sandbox.webappDir,
          pagesDir: sandbox.pagesDir,
          buildApp: failingBuild,
        }),
      /build exploded/,
    );

    assert.ok(existsSync(join(sandbox.pagesDir, 'app', 'main-OLD.js')));
  });
});
