const mysql = require('mysql2/promise');

const host = 'hayabusa.proxy.rlwy.net';
const port = 14632;

const passwords = [
  'CvJISUgJQKSugjQKjnqceRinAtIijjPDeAzYwB',  // from user URL
  'CvJISugjQKjnqceRinAtIijjPDeAzYwB',          // from .env
];

const usernames = ['root', 'default', 'mysql'];
const databases = ['railyway', 'railway', 'booknova'];

async function test() {
  for (const pwd of passwords) {
    for (const ssl of [undefined, { rejectUnauthorized: false }]) {
      for (const user of usernames) {
        try {
          const conn = await mysql.createConnection({
            host, port, user, password: pwd,
            ssl, connectTimeout: 10000
          });
          const [r] = await conn.query('SELECT VERSION() as v, CURRENT_USER() as u');
          console.log(`✓ SUCCESS: ${user} / ${pwd.substring(0,10)}..., SSL=${!!ssl}`);
          console.log(`  Version: ${r[0].v}, User: ${r[0].u}`);

          const [dbs] = await conn.query('SHOW DATABASES');
          console.log('  Databases:');
          for (const d of dbs) console.log(`    - ${Object.values(d)[0]}`);

          // Check if our database exists
          for (const db of databases) {
            try {
              await conn.query(`USE \`${db}\``);
              const [tables] = await conn.query('SHOW TABLES');
              console.log(`  Tables in ${db} (${tables.length}):`);
              for (const t of tables) console.log(`    - ${Object.values(t)[0]}`);
            } catch (e) {
              console.log(`  DB ${db}: ${e.message}`);
            }
          }

          await conn.end();
          process.exit(0);
        } catch (e) {
          // skip
        }
      }
    }
  }
  console.log('None worked');
}

test().catch(e => { console.error('Fatal:', e); process.exit(1); });
