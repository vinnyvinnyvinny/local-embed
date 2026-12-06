#!/usr/bin/env node
import { Command } from 'commander';
import { loadConfig } from './config.js';
import { startServer } from './server.js';

const program = new Command();

program
  .name('embed')
  .description('Local embedding service CLI');

program
  .command('start')
  .description('Start the embedding service')
  .action(async () => {
    await startServer();
  });

program
  .command('embed <text>')
  .description('Embed a single text string — prints JSON to stdout')
  .action(async (text: string) => {
    const config = await loadConfig();
    const url = `http://127.0.0.1:${config.port}/embed`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await res.json() as unknown;
      if (!res.ok) {
        const err = data as { error?: string };
        console.error(`Error: ${err.error ?? res.statusText}`);
        process.exit(1);
      }
      console.log(JSON.stringify(data, null, 2));
    } catch (err) {
      console.error(`Cannot reach service at ${url} — is it running? (embed start)`);
      process.exit(1);
    }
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

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
