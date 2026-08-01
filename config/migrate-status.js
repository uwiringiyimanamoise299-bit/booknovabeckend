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
  console.log('Starting status/stories migration...');

  // Add expiresAt column to activity_feed for 24h auto-expiry
  await safeAlter('ALTER TABLE activity_feed ADD COLUMN expiresAt DATETIME', 'activity_feed.expiresAt');

  // Set expiresAt = createdAt + 24h for existing story-type posts
  await pool.query("UPDATE activity_feed SET expiresAt = DATE_ADD(createdAt, INTERVAL 24 HOUR) WHERE type = 'story'");

  // Create activity_views table
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS activity_views (
        id VARCHAR(36) PRIMARY KEY,
        activityId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_view (activityId, userId),
        FOREIGN KEY (activityId) REFERENCES activity_feed(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id)
      )
    `);
    console.log('  OK: activity_views table');
  } catch (e) { console.error(`  FAIL: activity_views - ${e.message}`); }

  console.log('Status migration complete.');
  await pool.end();
}

migrate().catch(err => { console.error('Migration failed:', err); process.exit(1); });
