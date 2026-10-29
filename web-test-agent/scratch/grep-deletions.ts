import * as fs from 'fs';
import * as path from 'path';

const dirsToSearch = ['src', 'tests', 'experiments', 'data', 'web/src', 'scratch'];
const deletePatterns = [/\bunlink\b/, /\brmSync\b/, /\brmdir\b/, /\brimraf\b/, /\bfs\.promises\.rm\b/, /\bfs\.rm\b/];

function walk(dir: string): string[] {
  let results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const full = path.join(dir, file);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      if (file !== 'node_modules' && file !== '.git' && file !== 'dist') {
        results = results.concat(walk(full));
      }
    } else if (file.endsWith('.ts') || file.endsWith('.js') || file.endsWith('.json')) {
      results.push(full);
    }
  }
  return results;
}

console.log('=== SEARCHING FOR FILE DELETION CALLS ===');
let foundAny = false;
for (const d of dirsToSearch) {
  const files = walk(d);
  for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      for (const pat of deletePatterns) {
        if (pat.test(line)) {
          console.log(`${f}:${idx + 1}: ${line.trim()}`);
          foundAny = true;
          break;
        }
      }
    });
  }
}

if (!foundAny) {
  console.log('No deletion calls found in searched directories.');
}
