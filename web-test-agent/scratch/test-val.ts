function parseTestData(testData?: string, requirement?: string): { hasValidCredentials: boolean; allowedValues: string[] } {
  const allowedValues = new Set<string>();
  const combined = `${testData || ''} ${requirement || ''}`.trim();
  if (!combined) {
    return { hasValidCredentials: false, allowedValues: [] };
  }

  // 1. Extract email addresses
  const emails = combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const email of emails) allowedValues.add(email.trim());

  // 2. Extract key: value or key=value patterns (e.g. username: student, password: Password123, user: foo, pass: bar)
  const kvRegex = /(?:username|user|email|password|pass|pwd|account|login)\s*[:=]\s*([^\s,;/\n]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = kvRegex.exec(combined)) !== null) {
    if (match[1]) allowedValues.add(match[1].trim());
  }

  // 3. Extract tokens from slash or comma or newline delimited patterns, e.g. "valid: admin@example.com / password123"
  if (testData) {
    const cleaned = testData.replace(/^(?:valid|credentials?|happy path)\s*[:=]\s*/i, '');
    const tokens = cleaned.split(/[\/,;\n]+/).map((t) => t.trim()).filter(Boolean);
    for (const t of tokens) {
      const kv = t.match(/^(?:username|user|email|password|pass|pwd)\s*[:=]\s*(.+)$/i);
      if (kv && kv[1]) {
        allowedValues.add(kv[1].trim());
      } else if (t.length > 0 && !/^(valid|credentials?)$/i.test(t)) {
        allowedValues.add(t);
      }
    }
  }

  const valuesArray = Array.from(allowedValues).filter((v) => v.length > 0);
  return {
    hasValidCredentials: valuesArray.length > 0,
    allowedValues: valuesArray,
  };
}

const testInputs = [
  "valid: admin@example.com / password123",
  "username: student, password: Password123",
  "admin@example.com, secret",
  "valid: testuser / testpass",
  "",
  undefined,
];

for (const input of testInputs) {
  const parsed = parseTestData(input, "User logs in");
  console.log(`Input: "${input}" =>`, parsed);
}
