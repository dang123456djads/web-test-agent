import fs from 'fs';
import readline from 'readline';
import crypto from 'crypto';

async function extract() {
  const fileStream = fs.createReadStream('C:/Users/AD/.gemini/antigravity-ide/brain/c9b491a6-8a82-46ae-9f28-796b2311e3d6/.system_generated/logs/transcript_full.jsonl');
  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity
  });

  let lineNum = 0;
  for await (const line of rl) {
    lineNum++;
    if (lineNum === 390 || lineNum === 429 || lineNum === 430) {
      console.log(`=== LINE ${lineNum} ===`);
      const parsed = JSON.parse(line);
      console.log('Tool calls or content:');
      if (parsed.tool_calls) {
        console.log(JSON.stringify(parsed.tool_calls, null, 2));
      } else if (parsed.content) {
        console.log(typeof parsed.content === 'string' ? parsed.content.substring(0, 500) : parsed.content);
      }
    }
  }
}

extract();
