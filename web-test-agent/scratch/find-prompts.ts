import fs from 'fs';
import readline from 'readline';

async function search() {
  const fileStream = fs.createReadStream('C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/logs/transcript_full.jsonl');
  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity
  });

  let lineNum = 0;
  for await (const line of rl) {
    lineNum++;
    if (line.includes('d305a037') || line.includes('rq1-slice1-v1.2') || line.includes('rq1-slice1-v1.3')) {
      console.log(`Line ${lineNum}: length ${line.length}`);
      // Find occurrences of getSystemPrompt
      const idx = line.indexOf('getSystemPrompt');
      if (idx !== -1) {
        console.log(`  Found getSystemPrompt at index ${idx}`);
        console.log('  Snippet:', line.substring(Math.max(0, idx - 100), Math.min(line.length, idx + 500)));
      }
    }
  }
}

search();
