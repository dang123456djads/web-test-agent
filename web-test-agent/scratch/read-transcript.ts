import * as fs from 'fs';
import * as readline from 'readline';

async function main() {
  const fileStream = fs.createReadStream('C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/logs/transcript_full.jsonl');
  const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });
  for await (const line of rl) {
    const obj = JSON.parse(line);
    if (obj.step_index === 1137) {
      console.log(`\n=== STEP 1137 RESPONSE ===\n`);
      console.log(obj.content);
    }
  }
}
main();
