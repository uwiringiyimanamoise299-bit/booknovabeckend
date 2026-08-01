const mysql = require('mysql2/promise');
const fs = require('fs');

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
  let out = '';
  for (const t of tables) {
    const tname = Object.values(t)[0];
    const [cols] = await conn.query('SHOW COLUMNS FROM `' + tname + '`');
    out += '\n### ' + tname + '\n';
    for (const c of cols) {
      out += `  ${c.Field} | ${c.Type} | ${c.Key ? c.Key : ''} | ${c.Null === 'YES' ? 'NULL' : 'NOT NULL'} | ${c.Default !== null ? 'DEF:' + c.Default : ''}\n`;
    }
  }
  fs.writeFileSync('schema-dump.txt', out);
  console.log('Schema dumped to schema-dump.txt');
  await conn.end();
})().catch(e => { console.error('Error:', e.message); process.exit(1); });
