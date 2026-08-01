const mysql = require('mysql2/promise');

(async () => {
  const conn = await mysql.createConnection({
    host: 'hayabusa.proxy.rlwy.net',
    port: 14632,
    user: 'root',
    password: 'CvJISugjQKjnqceRinAtIijjPDeAzYwB',
    database: 'railway',
    connectTimeout: 15000,
  });

  const [tables] = await conn.query('SHOW TABLES');
  console.log(`Total tables: ${tables.length}\n`);
  for (const t of tables) {
    const tname = Object.values(t)[0];
    const [cnt] = await conn.query(`SELECT COUNT(*) as c FROM \`${tname}\``);
    console.log(`  ${tname}: ${cnt[0].c} rows`);
  }

  await conn.end();
})().catch(e => console.error('Error:', e.message));
