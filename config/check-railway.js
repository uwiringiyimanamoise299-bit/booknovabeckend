const mysql = require('mysql2/promise');
async function test() {
  try {
    const c = await mysql.createConnection({
      host: 'hayabusa.proxy.rlwy.net',
      port: 14632,
      user: 'root',
      password: 'CvJISugjQKjnqceRinAtIijjPDeAzYwB',
      ssl: { rejectUnauthorized: false },
      connectTimeout: 10000
    });
    console.log('Connected to Railway MySQL');

    const [dbs] = await c.query('SHOW DATABASES');
    const dbList = dbs.map(r => Object.values(r)[0]);
    console.log('Databases: ' + dbList.join(', '));

    const dbName = 'railway';
    if (dbList.includes(dbName)) {
      console.log('Database "' + dbName + '" EXISTS');
      await c.query('USE `' + dbName + '`');
      const [t] = await c.query('SHOW TABLES');
      const tables = t.map(r => Object.values(r)[0]);
      console.log('Tables (' + t.length + '): ' + tables.join(', '));
    } else {
      console.log('Database "' + dbName + '" NOT found');
    }

    await c.end();
  } catch(e) {
    console.log('FAIL: ' + e.message);
  }
}
test();
