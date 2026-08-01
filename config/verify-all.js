const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

const COLUMN_RE = /\b(?:SELECT|WHERE|SET|VALUES?\s*\(|ORDER\s+BY|GROUP\s+BY|ON|AND|OR)\b[\s\S]*?/g;

(async () => {
  const conn = await mysql.createConnection({
    host: 'hayabusa.proxy.rlwy.net',
    port: 14632,
    user: 'root',
    password: 'CvJISugjQKjnqceRinAtIijjPDeAzYwB',
    database: 'railway',
    ssl: { rejectUnauthorized: false },
    connectTimeout: 15000,
  });

  const [tables] = await conn.query('SHOW TABLES');
  const tableNames = tables.map(r => Object.values(r)[0]);

  console.log(`Total tables: ${tableNames.length}\n`);

  const badTables = [];
  for (const tname of tableNames) {
    try {
      await conn.query(`SELECT COUNT(*) AS c FROM \`${tname}\``);
    } catch (e) {
      badTables.push(`${tname}: ${e.message}`);
    }
  }

  const routeDir = path.join(__dirname, '..', 'routes');
  const configDir = path.join(__dirname);
  const usedTables = new Map();

  const files = fs.readdirSync(routeDir).filter(f => f.endsWith('.js')).map(f => path.join(routeDir, f));
  files.push(path.join(__dirname, '..', 'server.js'));

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const tableRefs = content.match(/`?[a-z][a-z_]*`?(?=\s+SET\s|\s+FROM\s|\s+INTO\s|\s+UPDATE\s|\s+JOIN\s|\s+DELETE\s+FROM\s)/gi) || [];
    for (const ref of tableRefs) {
      const clean = ref.replace(/`/g, '');
      if (clean.match(/^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|VALUES|REPLACE)$/i)) continue;
      if (!usedTables.has(clean)) usedTables.set(clean, file);
    }
  }

  console.log('--- Tables referenced in routes vs DB ---');
  const missingTables = [];
  for (const [t, f] of usedTables.entries()) {
    const exists = tableNames.includes(t);
    if (!exists) missingTables.push(`${t} (in ${path.basename(f)})`);
    console.log(`  ${t}: ${exists ? 'OK' : 'MISSING'}${exists ? '' : `  [${path.basename(f)}]`}`);
  }

  if (badTables.length) {
    console.log('\n--- Tables that FAIL basic queries ---');
    for (const b of badTables) console.log(`  FAIL: ${b}`);
  }

  if (missingTables.length) {
    console.log('\nMISSING TABLES:');
    for (const m of missingTables) console.log(`  ${m}`);
  } else {
    console.log('\nAll referenced tables exist and respond.');
  }

  console.log('\n--- Row counts ---');
  for (const tname of tableNames) {
    const [cnt] = await conn.query(`SELECT COUNT(*) AS c FROM \`${tname}\``);
    console.log(`  ${tname}: ${cnt[0].c}`);
  }

  await conn.end();
  if (badTables.length || missingTables.length) process.exit(1);
})().catch(e => { console.error('Error:', e.message); process.exit(1); });
