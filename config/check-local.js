const mysql = require('mysql2/promise');
require('dotenv').config();
async function test() {
  try {
    const conn = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '3306'),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      connectTimeout: 5000
    });
    console.log('MySQL connected successfully');
    const [rows] = await conn.query('SHOW DATABASES');
    const dbs = rows.map(r => Object.values(r)[0]);
    console.log('Databases: ' + dbs.join(', '));
    const dbName = process.env.DB_NAME || 'booknova';
    if (dbs.includes(dbName)) {
      console.log('Database "' + dbName + '" EXISTS');
      await conn.query('USE `' + dbName + '`');
      const [tables] = await conn.query('SHOW TABLES');
      const tableNames = tables.map(r => Object.values(r)[0]);
      console.log('Tables (' + tableNames.length + '): ' + tableNames.join(', '));
    } else {
      console.log('Database "' + dbName + '" DOES NOT EXIST');
    }
    await conn.end();
  } catch(e) {
    console.error('MySQL connection failed: ' + e.message);
  }
}
test();
