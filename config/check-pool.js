const pool = require('./database');
async function test() {
  try {
    const [rows] = await pool.query('SELECT 1 as ok, DATABASE() as db, VERSION() as v');
    console.log('Pool OK: ' + JSON.stringify(rows[0]));
    const [tables] = await pool.query('SHOW TABLES');
    console.log('Tables: ' + tables.map(r => Object.values(r)[0]).join(', '));
    await pool.end();
  } catch(e) {
    console.log('Pool FAIL: ' + e.message);
  }
}
test();
