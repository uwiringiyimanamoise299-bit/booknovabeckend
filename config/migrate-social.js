const pool = require('./database');

async function safeAlter(sql, label) {
  try {
    await pool.query(sql);
    console.log(`  OK: ${label}`);
  } catch (e) {
    if (e.code === 'ER_DUP_FIELDNAME' || e.code === 'ER_DUP_KEYNAME') {
      console.log(`  EXISTS: ${label}`);
    } else {
      console.error(`  FAIL: ${label} - ${e.message}`);
    }
  }
}

async function migrate() {
  console.log('Starting social feature migration...');

  // Add missing columns to activity_feed
  await safeAlter('ALTER TABLE activity_feed ADD COLUMN hotelId VARCHAR(36)', 'activity_feed.hotelId');
  await safeAlter("ALTER TABLE activity_feed ADD COLUMN isLive BOOLEAN DEFAULT FALSE", 'activity_feed.isLive');
  await safeAlter('ALTER TABLE activity_feed ADD COLUMN liveUrl VARCHAR(500)', 'activity_feed.liveUrl');

  // Create activity_comments table if not exists
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS activity_comments (
        id VARCHAR(36) PRIMARY KEY,
        activityId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        content TEXT NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (activityId) REFERENCES activity_feed(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id)
      )
    `);
    console.log('  OK: activity_comments table');
  } catch (e) {
    console.error(`  FAIL: activity_comments - ${e.message}`);
  }

  console.log('Social migration complete.');
  await pool.end();
}

migrate().catch(err => { console.error('Migration failed:', err); process.exit(1); });
