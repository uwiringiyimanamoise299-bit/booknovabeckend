const pool = require('./config/database');

async function test() {
  try {
    const [rows] = await pool.query('SELECT VERSION()');
    console.log('Connected! Version:', rows[0]['VERSION()']);
    process.exit(0);
  } catch (err) {
    console.error('Connection failed:', err.message);
    process.exit(1);
  }
}

test();
