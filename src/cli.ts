#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';
import type { Keys } from './access-level.js';
import { loadConfig } from './config.js';
import { startServer } from './server.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8')) as { version: string; name: string };

const program = new Command();

function withKey({ apiKey, readApiKey }: Keys): Record<string, string> {
  const key = apiKey ?? readApiKey;
  return key ? { authorization: `Bearer ${key}` } : {};
}

program
  .name('embed')
  .description('Local Embedding Service CLI')
  .version(pkg.version);

program
  .command('start')
  .description('Start the embedding service')
  .action(async () => {
    await startServer();
  });

program
  .command('version')
  .description('Show version')
  .action(() => {
    console.log(`${pkg.name} v${pkg.version}`);
  });

program
  .command('health')
  .description('Check if the service is running')
  .action(async () => {
    const config = await loadConfig();
    const url = `http://127.0.0.1:${config.port}/health`;
    try {
      const res = await fetch(url);
      const data = await res.json() as unknown;
      console.log(JSON.stringify(data, null, 2));
      if (!res.ok) process.exit(1);
    } catch {
      console.error(`Service unreachable at ${url}`);
      process.exit(1);
    }
  });

program
  .command('models')
  .description('List known models and download status')
  .action(async () => {
    const config = await loadConfig();
    const url = `http://127.0.0.1:${config.port}/models`;
    try {
      const res = await fetch(url, { headers: withKey(config) });
      const data = await res.json() as Array<{ name: string; downloaded: boolean; is_default: boolean; size_mb: number }>;
      if (!res.ok) {
        console.error('Error fetching models:', JSON.stringify(data));
        process.exit(1);
      }
      for (const m of data) {
        const status = m.downloaded ? '✓ downloaded' : '✗ not downloaded';
        const def = m.is_default ? ' (default)' : '';
        console.log(`  ${m.name}${def}  ${status}  ~${m.size_mb}MB`);
      }
    } catch {
      console.error(`Service unreachable at ${url}`);
      process.exit(1);
    }
  });

program
  .command('pull <model>')
  .description('Download a model (polls until complete)')
  .action(async (modelName: string) => {
    const config = await loadConfig();
    const baseUrl = `http://127.0.0.1:${config.port}`;

    // Trigger pull
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/models/${modelName}/pull`, { method: 'POST', headers: withKey(config) });
    } catch {
      console.error(`Service unreachable at ${baseUrl}`);
      process.exit(1);
    }

    if (res.status === 404) {
      console.error(`Unknown model: ${modelName}`);
      process.exit(1);
    }
    if (res.status === 409) {
      console.log(`Download already in progress for ${modelName}`);
    } else if (res.status !== 202) {
      const body = await res.json() as { error?: string };
      console.error(`Pull failed: ${body.error ?? res.statusText}`);
      process.exit(1);
    } else {
      console.log(`Downloading ${modelName} …`);
    }

    // Poll GET /models until the download finishes or fails
    const start = Date.now();
    const TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
    while (Date.now() - start < TIMEOUT_MS) {
      await new Promise(r => setTimeout(r, 2000));
      try {
        const modelsRes = await fetch(`${baseUrl}/models`, { headers: withKey(config) });
        const models = await modelsRes.json() as Array<{
          name: string; downloaded: boolean; downloading: boolean; download_error: string | null;
        }>;
        const m = models.find(x => x.name === modelName);
        if (m && !m.downloading) {
          if (m.downloaded && !m.download_error) {
            console.log(`\n✓ ${modelName} downloaded`);
            return;
          }
          console.error(`\nDownload failed: ${m.download_error ?? 'it stopped before finishing'}`);
          process.exit(1);
        }
        process.stdout.write('.');
      } catch {
        // Service may be restarting
      }
    }
    console.error(`\nTimed out waiting for ${modelName} to download`);
    process.exit(1);
  });

program
  .command('embed <text>')
  .description('Embed a single text string — prints JSON to stdout')
  .option('-t, --task <task>', 'task type (search_document, search_query, classification, clustering)', 'search_document')
  .option('-d, --dimensions <n>', 'output dimensions (64, 128, 256, 512, 768)', '768')
  .action(async (text: string, opts: { task: string; dimensions: string }) => {
    const config = await loadConfig();
    const url = `http://127.0.0.1:${config.port}/embed`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...withKey(config) },
        body: JSON.stringify({ text, task: opts.task, dimensions: Number(opts.dimensions) }),
      });
      const data = await res.json() as unknown;
      if (!res.ok) {
        const err = data as { error?: string };
        console.error(`Error: ${err.error ?? res.statusText}`);
        process.exit(1);
      }
      console.log(JSON.stringify(data, null, 2));
    } catch {
      console.error(`Cannot reach service at ${url} — is it running? (embed start)`);
      process.exit(1);
    }
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
