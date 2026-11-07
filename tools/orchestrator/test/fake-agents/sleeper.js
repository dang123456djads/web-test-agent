'use strict';
// Fake agent that never finishes: the runner must kill it at the timeout.
const fs = require('fs');
fs.writeFileSync('sleeper.pid', String(process.pid));
setInterval(() => {}, 1000);
