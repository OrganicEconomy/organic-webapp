import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deployApp } from './deploy-app.mjs';

const webappDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const siteRepositoryDir = join(webappDir, '..', 'OrganicEconomy.github.io');

try {
  deployApp({ webappDir, siteRepositoryDir });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
