import * as dotenv from 'dotenv';
dotenv.config();

import https from 'https';

async function listModels() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('No GEMINI_API_KEY found');
    process.exit(1);
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;

  https.get(url, (res) => {
    let data = '';
    res.on('data', (chunk) => { data += chunk; });
    res.on('end', () => {
      if (res.statusCode !== 200) {
        console.error(`HTTP ${res.statusCode}: ${data}`);
        return;
      }
      const parsed = JSON.parse(data);
      const models = parsed.models || [];
      console.log(`Total models returned: ${models.length}`);

      const flashModels = models.filter((m: any) =>
        m.name?.toLowerCase().includes('flash') ||
        m.displayName?.toLowerCase().includes('flash')
      );

      console.log(`\nModels containing "flash" (${flashModels.length}):`);
      for (const m of flashModels) {
        console.log(`- name: ${m.name}`);
        console.log(`  displayName: ${m.displayName}`);
        console.log(`  version: ${m.version}`);
        console.log(`  description: ${m.description?.substring(0, 100)}...`);
        console.log(`  supportedGenerationMethods: ${JSON.stringify(m.supportedGenerationMethods)}`);
      }

      console.log('\n--- ALL MODEL NAMES ---');
      for (const m of models) {
        console.log(m.name);
      }
    });
  }).on('error', (err) => {
    console.error('Request error:', err);
  });
}

listModels();
