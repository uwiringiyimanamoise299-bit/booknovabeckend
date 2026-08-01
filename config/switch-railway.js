const fs = require('fs');
let env = fs.readFileSync('.env', 'utf8');
fs.copyFileSync('.env', '.env.localbak');

env = env
  // Comment out localhost
  .replace(/^DB_HOST=localhost/m, '# DB_HOST=localhost')
  .replace(/^DB_USER=root\nDB_PASSWORD=/m, '# DB_USER=root\n# DB_PASSWORD=')
  .replace(/^DB_NAME=booknova/m, '# DB_NAME=booknova')
  // Uncomment Railway
  .replace(/^# DB_HOST=hayabusa/m, 'DB_HOST=hayabusa')
  .replace(/^# DB_PORT=14632/m, 'DB_PORT=14632')
  .replace(/^# DB_USER=root\n# DB_PASSWORD=/m, 'DB_USER=root\nDB_PASSWORD=')
  .replace(/^# DB_NAME=railway/m, 'DB_NAME=railway');

fs.writeFileSync('.env', env);
console.log('Switched to Railway');

// Show result
console.log(fs.readFileSync('.env', 'utf8'));
