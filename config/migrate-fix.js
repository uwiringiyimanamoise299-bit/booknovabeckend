const pool = require('./database');

async function safeAlter(sql, label) {
  try { await pool.query(sql); console.log(`  OK: ${label}`); } catch (e) {
    if (e.code === 'ER_DUP_FIELDNAME' || e.code === 'ER_DUP_KEYNAME') console.log(`  EXISTS: ${label}`);
    else console.error(`  FAIL: ${label} - ${e.message}`);
  }
}

async function migrate() {
  console.log('Starting fix migration...');

  await safeAlter(`ALTER TABLE housekeeping MODIFY COLUMN roomId VARCHAR(36) NULL`, 'housekeeping.roomId nullable');

  await safeAlter(`ALTER TABLE employees ADD COLUMN department VARCHAR(100)`, 'employees.department');

  console.log('Fix migration complete.');
  await pool.end();
}

migrate().catch(err => { console.error('Migration failed:', err); process.exit(1); });
