const pool = require('./database');

async function safeAlter(sql, label) {
  try {
    await pool.query(sql);
    console.log(`  OK: ${label}`);
  } catch (e) {
    if (e.code === 'ER_DUP_FIELDNAME' || e.code === 'ER_DUP_KEYNAME' || e.code === 'ER_TABLE_EXISTS_ERROR') {
      console.log(`  EXISTS: ${label}`);
    } else {
      console.error(`  FAIL: ${label} - ${e.message}`);
    }
  }
}

async function migrate() {
  console.log('Starting admin migration...');

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS support_tickets (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        subject VARCHAR(255) NOT NULL,
        description TEXT,
        category ENUM('booking','payment','account','technical','other') DEFAULT 'other',
        status ENUM('open','in_progress','resolved','closed') DEFAULT 'open',
        priority ENUM('low','medium','high','urgent') DEFAULT 'medium',
        assignedTo VARCHAR(36),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        resolvedAt DATETIME,
        closedAt DATETIME,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    console.log('  OK: support_tickets table');
  } catch (e) { console.error(`  FAIL: support_tickets - ${e.message}`); }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id VARCHAR(36) PRIMARY KEY,
        ticketId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        message TEXT NOT NULL,
        isAdminReply BOOLEAN DEFAULT FALSE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (ticketId) REFERENCES support_tickets(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id)
      )
    `);
    console.log('  OK: support_ticket_messages table');
  } catch (e) { console.error(`  FAIL: support_ticket_messages - ${e.message}`); }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS subscriptions (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        plan ENUM('free','pro','enterprise') DEFAULT 'free',
        status ENUM('active','cancelled','expired','past_due') DEFAULT 'active',
        monthlyPrice DECIMAL(10,2) DEFAULT 0,
        startDate DATETIME DEFAULT CURRENT_TIMESTAMP,
        endDate DATETIME,
        nextBillingDate DATETIME,
        cancelledAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
      )
    `);
    console.log('  OK: subscriptions table');
  } catch (e) { console.error(`  FAIL: subscriptions - ${e.message}`); }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS subscription_plans (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(50) NOT NULL UNIQUE,
        price DECIMAL(10,2) DEFAULT 0,
        period VARCHAR(20) DEFAULT 'month',
        description TEXT,
        maxRooms INT DEFAULT 10,
        commissionRate DECIMAL(5,2) DEFAULT 5.00,
        features JSON,
        isPopular BOOLEAN DEFAULT FALSE,
        isActive BOOLEAN DEFAULT TRUE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('  OK: subscription_plans table');
  } catch (e) { console.error(`  FAIL: subscription_plans - ${e.message}`); }

  try {
    await pool.query(`INSERT IGNORE INTO subscription_plans (id, name, price, period, description, maxRooms, commissionRate, features, isPopular) VALUES
      (UUID(), 'free', 0, 'forever', 'For hotels just getting started', 10, 5.00, '["Up to 10 rooms listed","Basic analytics","Email support","5% booking commission","Standard listing"]', FALSE),
      (UUID(), 'pro', 49, 'month', 'For growing hotels', 50, 3.00, '["Up to 50 rooms listed","Advanced analytics","Priority support","3% booking commission","Featured listing","Marketing tools","Custom branding"]', TRUE),
      (UUID(), 'enterprise', 199, 'month', 'For hotel chains', 999, 1.00, '["Unlimited rooms","Full analytics suite","24/7 dedicated support","1% booking commission","Premium featured listing","Advanced marketing","Custom API access","White-label option","Account manager"]', FALSE)
    `);
    console.log('  OK: default subscription plans');
  } catch (e) { console.error(`  FAIL: subscription plans seed - ${e.message}`); }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS advertisements (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36),
        name VARCHAR(255) NOT NULL,
        type ENUM('banner','featured','sponsored','email','popup') DEFAULT 'banner',
        budget DECIMAL(10,2) DEFAULT 0,
        spent DECIMAL(10,2) DEFAULT 0,
        impressions INT DEFAULT 0,
        clicks INT DEFAULT 0,
        status ENUM('draft','active','paused','completed','cancelled') DEFAULT 'draft',
        startDate DATETIME,
        endDate DATETIME,
        targetUrl VARCHAR(500),
        imageUrl VARCHAR(500),
        createdBy VARCHAR(36),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE SET NULL,
        FOREIGN KEY (createdBy) REFERENCES users(id)
      )
    `);
    console.log('  OK: advertisements table');
  } catch (e) { console.error(`  FAIL: advertisements - ${e.message}`); }

  // Hotel likes table
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hotel_likes (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        hotelId VARCHAR(36) NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_like (userId, hotelId),
        FOREIGN KEY (userId) REFERENCES users(id),
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
      )
    `);
    console.log('  OK: hotel_likes table');
  } catch (e) { console.error(`  FAIL: hotel_likes - ${e.message}`); }

  // Add likesCount column to hotels
  await safeAlter('ALTER TABLE hotels ADD COLUMN likesCount INT DEFAULT 0', 'hotels.likesCount');

  console.log('Admin migration complete.');
  await pool.end();
}

migrate().catch(err => { console.error('Migration failed:', err); process.exit(1); });
