// What is new in web/ since the desktop and mobile apps were last brought up to date.
//   node scripts/web-sync.mjs                  list the new web commits and changed files for both apps
//   node scripts/web-sync.mjs desktop          only one app
//   node scripts/web-sync.mjs --mark desktop   record that the app now matches the latest web commit
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(root, 'scripts', 'web-sync.json');
const APPS = ['desktop', 'mobile'];
const WATCH = ['web/src', 'web/public'];
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

const state = JSON.parse(readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const mark = args.includes('--mark');
const names = args.filter((a) => a !== '--mark');
const bad = names.filter((n) => !APPS.includes(n));
if (bad.length || (mark && !names.length)) {
  console.error(`Usage: node scripts/web-sync.mjs [--mark] [${APPS.join('|')}]`);
  process.exit(1);
}
if (git('status', '--porcelain', '--', ...WATCH)) console.log('Note: web/ has uncommitted changes, which are not counted here.\n');

for (const app of names.length ? names : APPS) {
  if (mark) {
    state[app] = { commit: git('log', '-1', '--format=%H', '--', ...WATCH), date: new Date().toISOString().slice(0, 10) };
    console.log(`${app}: marked as matching web ${state[app].commit.slice(0, 7)}`);
    continue;
  }
  const range = `${state[app].commit}..HEAD`;
  const log = git('log', '--reverse', '--format=  %h %cs %s', range, '--', ...WATCH);
  if (!log) {
    console.log(`${app}: up to date with web ${state[app].commit.slice(0, 7)}\n`);
    continue;
  }
  console.log(`${app}: ${log.split('\n').length} web commit(s) to port since ${state[app].commit.slice(0, 7)}\n${log}\n`);
  console.log(`${git('diff', '--stat=120', range, '--', ...WATCH)}\n`);
}
if (mark) writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
