#!/usr/bin/env node
// Antigravity PostToolUse hook: watches critic/QA command failures and logs a learning reminder marker.
// Always outputs {} on stdout per Antigravity PostToolUse contract.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;

try {
  const payload = raw.trim() ? JSON.parse(raw) : {};
  const cmd = String(payload?.toolCall?.args?.CommandLine || '');
  const hasErr = Boolean(payload?.error);
  const isCriticCmd = /(qa-gate\.mjs|web-qa\.mjs|art\.mjs\s+critic|writer\.mjs|mmo-qa\.mjs|dupe-fuzzer\.mjs|ui-probe\.mjs)/i.test(cmd);
  if (isCriticCmd && hasErr) {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const root = path.resolve(here, '..', '..', '..', '..');
    const markerDir = path.join(root, 'docs', 'learning');
    fs.mkdirSync(markerDir, { recursive: true });
    fs.writeFileSync(
      path.join(markerDir, '.pending-postmortem.json'),
      JSON.stringify({
        detected_at: new Date().toISOString(),
        command: cmd,
        error: String(payload.error),
        reminder: 'Critic/Gate failed. Run learn.mjs ingest (or ingest-verdict) + compile before shipping the fix.',
      }, null, 2),
      'utf8',
    );
  }
} catch {
  // Never break tool execution on hook parse error
}

process.stdout.write('{}');
