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
  console.log('Starting admin v2 migration (table schema alignment)...');

  // ── Advertisements: add new columns ──
  await safeAlter("ALTER TABLE advertisements ADD COLUMN name VARCHAR(255) AFTER id", 'advertisements.name');
  await safeAlter("ALTER TABLE advertisements ADD COLUMN type ENUM('banner','featured','sponsored','email','popup') DEFAULT 'banner' AFTER name", 'advertisements.type');
  await safeAlter("ALTER TABLE advertisements ADD COLUMN budget DECIMAL(10,2) DEFAULT 0 AFTER type", 'advertisements.budget');
  await safeAlter("ALTER TABLE advertisements ADD COLUMN spent DECIMAL(10,2) DEFAULT 0 AFTER budget", 'advertisements.spent');
  await safeAlter("ALTER TABLE advertisements ADD COLUMN status ENUM('draft','active','paused','completed','cancelled') DEFAULT 'draft' AFTER spent", 'advertisements.status');
  await safeAlter("ALTER TABLE advertisements ADD COLUMN targetUrl VARCHAR(500) AFTER link", 'advertisements.targetUrl');
  await safeAlter("ALTER TABLE advertisements ADD COLUMN imageUrl VARCHAR(500) AFTER targetUrl", 'advertisements.imageUrl');
  await safeAlter("ALTER TABLE advertisements ADD COLUMN createdBy VARCHAR(36) AFTER imageUrl", 'advertisements.createdBy');
  await safeAlter("ALTER TABLE advertisements ADD COLUMN updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER createdBy", 'advertisements.updatedAt');

  // ── Subscriptions: modernize schema ──
  await safeAlter("ALTER TABLE subscriptions ADD COLUMN hotelId VARCHAR(36) AFTER id", 'subscriptions.hotelId');
  await safeAlter("ALTER TABLE subscriptions ADD COLUMN monthlyPrice DECIMAL(10,2) DEFAULT 0 AFTER price", 'subscriptions.monthlyPrice');
  await safeAlter("ALTER TABLE subscriptions ADD COLUMN nextBillingDate DATETIME AFTER endDate", 'subscriptions.nextBillingDate');
  await safeAlter("ALTER TABLE subscriptions ADD COLUMN cancelledAt DATETIME AFTER nextBillingDate", 'subscriptions.cancelledAt');
  await safeAlter("ALTER TABLE subscriptions ADD COLUMN updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP", 'subscriptions.updatedAt');

  // Copy price to monthlyPrice where monthlyPrice is 0
  try {
    await pool.query('UPDATE subscriptions SET monthlyPrice = price WHERE monthlyPrice = 0 AND price > 0');
    console.log('  OK: copied price to monthlyPrice');
  } catch (e) { console.error('  FAIL: migrate price', e.message); }

  // Extend status enum to include past_due
  try {
    await pool.query("ALTER TABLE subscriptions MODIFY COLUMN status ENUM('active','cancelled','expired','past_due') DEFAULT 'active'");
    console.log('  OK: subscriptions.status extended');
  } catch (e) {
    if (e.code === 'ER_DUP_FIELDNAME') console.log('  EXISTS: subscriptions.status extended');
    else console.error('  FAIL: subscriptions.status', e.message);
  }

  // Copy userId to hotelId using hotels table lookup (if possible)
  try {
    await pool.query(`UPDATE subscriptions s SET s.hotelId = (SELECT h.id FROM hotels h WHERE h.ownerId = s.userId LIMIT 1) WHERE s.hotelId IS NULL`);
    console.log('  OK: copied userId to hotelId where possible');
  } catch (e) { console.error('  FAIL: migrate userId->hotelId', e.message); }

  console.log('Admin v2 migration complete.');
  await pool.end();
}

migrate().catch(err => { console.error('Migration failed:', err); process.exit(1); });
