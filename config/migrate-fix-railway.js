const mysql = require('mysql2/promise');

(async () => {
  const conn = await mysql.createConnection({
    host: 'hayabusa.proxy.rlwy.net',
    port: 14632,
    user: 'root',
    password: 'CvJISugjQKjnqceRinAtIijjPDeAzYwB',
    database: 'railway',
    ssl: { rejectUnauthorized: false },
    connectTimeout: 15000,
  });

  console.log('Connected to Railway MySQL');

  async function safe(sql, label) {
    try {
      await conn.query(sql);
      console.log(`  OK: ${label}`);
      return true;
    } catch (e) {
      if (e.code === 'ER_DUP_FIELDNAME' || e.code === 'ER_DUP_KEYNAME' || e.code === 'ER_TABLE_EXISTS_ERROR' || e.code === 'ER_DUP_ENTRY') {
        console.log(`  EXISTS: ${label}`);
        return false;
      }
      console.error(`  FAIL: ${label} - ${e.message}`);
      return false;
    }
  }

  console.log('\n--- Step 1: Add missing columns to existing tables ---');

  // activity_feed
  await safe('ALTER TABLE activity_feed ADD COLUMN expiresAt DATETIME', 'activity_feed.expiresAt');

  // users
  await safe('ALTER TABLE users ADD COLUMN isActive BOOLEAN DEFAULT TRUE', 'users.isActive');

  // hotels
  await safe('ALTER TABLE hotels ADD COLUMN likesCount INT DEFAULT 0', 'hotels.likesCount');
  await safe('ALTER TABLE hotels ADD COLUMN totalRooms INT DEFAULT 0', 'hotels.totalRooms');
  await safe('ALTER TABLE hotels ADD COLUMN cancellationPolicy TEXT', 'hotels.cancellationPolicy');
  await safe('ALTER TABLE hotels ADD COLUMN description360 TEXT', 'hotels.description360');

  // rooms
  await safe(`ALTER TABLE rooms ADD COLUMN totalQuantity INT DEFAULT 1`, 'rooms.totalQuantity');
  await safe(`ALTER TABLE rooms ADD COLUMN roomNumber VARCHAR(20)`, 'rooms.roomNumber');
  await safe(`ALTER TABLE rooms ADD COLUMN roomStatus ENUM('available','booked','maintenance','blocked','hidden') DEFAULT 'available'`, 'rooms.roomStatus');
  await safe(`ALTER TABLE rooms ADD COLUMN smokingAllowed BOOLEAN DEFAULT FALSE`, 'rooms.smokingAllowed');
  await safe(`ALTER TABLE rooms ADD COLUMN petFriendly BOOLEAN DEFAULT FALSE`, 'rooms.petFriendly');
  await safe(`ALTER TABLE rooms ADD COLUMN accessibleRoom BOOLEAN DEFAULT FALSE`, 'rooms.accessibleRoom');
  await safe(`ALTER TABLE rooms ADD COLUMN currentDiscount DECIMAL(5,2) DEFAULT 0`, 'rooms.currentDiscount');
  await safe(`ALTER TABLE rooms ADD COLUMN tourUrl VARCHAR(500)`, 'rooms.tourUrl');

  // bookings
  await safe('ALTER TABLE bookings ADD COLUMN inventoryId VARCHAR(36)', 'bookings.inventoryId');
  await safe('ALTER TABLE bookings ADD COLUMN actualCheckIn DATETIME', 'bookings.actualCheckIn');
  await safe('ALTER TABLE bookings ADD COLUMN actualCheckOut DATETIME', 'bookings.actualCheckOut');
  await safe('ALTER TABLE bookings ADD COLUMN serviceReservationId VARCHAR(36)', 'bookings.serviceReservationId');

  // disputes
  await safe('ALTER TABLE disputes ADD COLUMN hotelId VARCHAR(36)', 'disputes.hotelId');
  await safe(`ALTER TABLE disputes ADD COLUMN reason ENUM('room_not_available','hotel_cancelled','wrong_room','poor_cleanliness','fraud','safety_issue','other') DEFAULT 'other'`, 'disputes.reason');
  await safe('ALTER TABLE disputes ADD COLUMN evidence JSON', 'disputes.evidence');
  await safe('ALTER TABLE disputes ADD COLUMN resolution TEXT', 'disputes.resolution');
  await safe('ALTER TABLE disputes ADD COLUMN refundAmount DECIMAL(10,2) DEFAULT 0', 'disputes.refundAmount');
  await safe('ALTER TABLE disputes ADD COLUMN resolvedBy VARCHAR(36)', 'disputes.resolvedBy');
  await safe('ALTER TABLE disputes ADD COLUMN resolvedAt DATETIME', 'disputes.resolvedAt');

  // support_tickets
  await safe('ALTER TABLE support_tickets ADD COLUMN assignedTo VARCHAR(36)', 'support_tickets.assignedTo');
  await safe('ALTER TABLE support_tickets ADD COLUMN resolvedAt DATETIME', 'support_tickets.resolvedAt');
  await safe('ALTER TABLE support_tickets ADD COLUMN closedAt DATETIME', 'support_tickets.closedAt');

  // support_ticket_messages
  await safe('ALTER TABLE support_ticket_messages ADD COLUMN isAdminReply BOOLEAN DEFAULT FALSE', 'support_ticket_messages.isAdminReply');

  // hotel_policies
  await safe('ALTER TABLE hotel_policies ADD COLUMN isActive BOOLEAN DEFAULT TRUE', 'hotel_policies.isActive');

  console.log('\n--- Step 2: Rebuild incompatible empty tables (routes use newer schema) ---');

  const rebuilds = [
    {
      name: 'room_inventory',
      drop: 'DROP TABLE IF EXISTS room_inventory',
      sql: `CREATE TABLE IF NOT EXISTS room_inventory (
        id VARCHAR(36) PRIMARY KEY,
        roomId VARCHAR(36) NOT NULL,
        hotelId VARCHAR(36) NOT NULL,
        roomNumber VARCHAR(20) NOT NULL,
        floor INT DEFAULT 1,
        status ENUM('available','booked','checked_in','checked_out','cleaning','maintenance','blocked','out_of_service') DEFAULT 'available',
        cleaningStatus ENUM('dirty','cleaning','inspection','ready') DEFAULT 'ready',
        maintenanceStatus ENUM('none','reported','in_progress','completed') DEFAULT 'none',
        currentBookingId VARCHAR(36),
        currentGuestId VARCHAR(36),
        isHidden BOOLEAN DEFAULT FALSE,
        notes TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (roomId) REFERENCES rooms(id) ON DELETE CASCADE,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
      )`
    },
    {
      name: 'room_date_inventory',
      drop: 'DROP TABLE IF EXISTS room_date_inventory',
      sql: `CREATE TABLE IF NOT EXISTS room_date_inventory (
        id VARCHAR(36) PRIMARY KEY,
        roomId VARCHAR(36) NOT NULL,
        inventoryDate DATE NOT NULL,
        status ENUM('available','booked','maintenance','blocked','holiday') DEFAULT 'available',
        price DECIMAL(10,2),
        bookingId VARCHAR(36),
        lockedBy VARCHAR(36),
        lockExpiry DATETIME,
        UNIQUE KEY unique_room_date (roomId, inventoryDate),
        FOREIGN KEY (roomId) REFERENCES rooms(id) ON DELETE CASCADE
      )`
    },
    {
      name: 'housekeeping',
      drop: 'DROP TABLE IF EXISTS housekeeping',
      sql: `CREATE TABLE IF NOT EXISTS housekeeping (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        inventoryId VARCHAR(36),
        roomId VARCHAR(36) NOT NULL,
        assignedTo VARCHAR(36),
        status ENUM('pending','in_progress','completed','inspection','failed') DEFAULT 'pending',
        type ENUM('checkout_clean','stayover','deep_clean','turnover','inspection') DEFAULT 'turnover',
        priority ENUM('low','normal','high','urgent') DEFAULT 'normal',
        notes TEXT,
        scheduledAt DATETIME,
        startedAt DATETIME,
        completedAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE,
        FOREIGN KEY (roomId) REFERENCES rooms(id) ON DELETE CASCADE
      )`
    },
    {
      name: 'maintenance',
      drop: 'DROP TABLE IF EXISTS maintenance',
      sql: `CREATE TABLE IF NOT EXISTS maintenance (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        roomId VARCHAR(36),
        inventoryId VARCHAR(36),
        title VARCHAR(255) NOT NULL,
        description TEXT,
        category ENUM('plumbing','electrical','hvac','furniture','appliance','structural','other') DEFAULT 'other',
        priority ENUM('low','normal','high','urgent') DEFAULT 'normal',
        status ENUM('reported','acknowledged','in_progress','completed','cancelled') DEFAULT 'reported',
        estimatedCost DECIMAL(10,2) DEFAULT 0,
        actualCost DECIMAL(10,2) DEFAULT 0,
        reportedBy VARCHAR(36),
        assignedTo VARCHAR(36),
        reportedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        completedAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
      )`
    },
    {
      name: 'employees',
      drop: 'DROP TABLE IF EXISTS employees',
      sql: `CREATE TABLE IF NOT EXISTS employees (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        userId VARCHAR(36),
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        phone VARCHAR(50),
        role ENUM('receptionist','manager','housekeeping','restaurant','finance','security','maintenance','other') DEFAULT 'receptionist',
        department VARCHAR(100),
        permissions JSON,
        isActive BOOLEAN DEFAULT TRUE,
        salary DECIMAL(10,2) DEFAULT 0,
        startDate DATE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE SET NULL
      )`
    },
    {
      name: 'advertisements',
      drop: 'DROP TABLE IF EXISTS advertisements',
      sql: `CREATE TABLE IF NOT EXISTS advertisements (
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
      )`
    },
    {
      name: 'subscriptions',
      drop: 'DROP TABLE IF EXISTS subscriptions',
      sql: `CREATE TABLE IF NOT EXISTS subscriptions (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        userId VARCHAR(36),
        plan VARCHAR(50) DEFAULT 'Free',
        status ENUM('active','cancelled','expired','past_due') DEFAULT 'active',
        monthlyPrice DECIMAL(10,2) DEFAULT 0,
        startDate DATETIME DEFAULT CURRENT_TIMESTAMP,
        endDate DATETIME,
        nextBillingDate DATETIME,
        cancelledAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
      )`
    },
    {
      name: 'subscription_plans',
      drop: 'DROP TABLE IF EXISTS subscription_plans',
      sql: `CREATE TABLE IF NOT EXISTS subscription_plans (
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
      )`
    },
    {
      name: 'subscription_payments',
      drop: 'DROP TABLE IF EXISTS subscription_payments',
      sql: `CREATE TABLE IF NOT EXISTS subscription_payments (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36),
        ownerId VARCHAR(36),
        planId VARCHAR(36),
        planName VARCHAR(50),
        amount DECIMAL(10,2) NOT NULL,
        method VARCHAR(50),
        status ENUM('pending','submitted','completed','failed','refunded') DEFAULT 'pending',
        transactionId VARCHAR(255),
        metadata JSON,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE SET NULL
      )`
    },
    {
      name: 'service_reservations',
      drop: 'DROP TABLE IF EXISTS service_reservations',
      sql: `CREATE TABLE IF NOT EXISTS service_reservations (
        id VARCHAR(36) PRIMARY KEY,
        serviceId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        bookingId VARCHAR(36),
        reservationDate DATE NOT NULL,
        reservationTime TIME,
        guests INT DEFAULT 1,
        notes TEXT,
        status ENUM('pending','confirmed','cancelled','completed') DEFAULT 'pending',
        totalAmount DECIMAL(10,2) DEFAULT 0,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (serviceId) REFERENCES hotel_services(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id)
      )`
    },
  ];

  for (const t of rebuilds) {
    await safe(t.drop, `${t.name} dropped`);
    await safe(t.sql, `${t.name} recreated`);
  }

  console.log('\n--- Step 3: Seed default subscription plans ---');
  try {
    await conn.query(`INSERT IGNORE INTO subscription_plans (id, name, price, period, description, maxRooms, commissionRate, features, isPopular) VALUES
      (UUID(), 'free', 0, 'forever', 'For hotels just getting started', 10, 5.00, '["Up to 10 rooms listed","Basic analytics","Email support","5% booking commission","Standard listing"]', FALSE),
      (UUID(), 'pro', 49, 'month', 'For growing hotels', 50, 3.00, '["Up to 50 rooms listed","Advanced analytics","Priority support","3% booking commission","Featured listing","Marketing tools","Custom branding"]', TRUE),
      (UUID(), 'enterprise', 199, 'month', 'For hotel chains', 999, 1.00, '["Unlimited rooms","Full analytics suite","24/7 dedicated support","1% booking commission","Premium featured listing","Advanced marketing","Custom API access","White-label option","Account manager"]', FALSE)
    `);
    console.log('  OK: default subscription plans seeded');
  } catch (e) { console.error(`  FAIL: plans seed - ${e.message}`); }

  console.log('\n--- Final table count ---');
  const [tables] = await conn.query('SHOW TABLES');
  console.log(`Total tables: ${tables.length}`);
  for (const t of tables) {
    const tname = Object.values(t)[0];
    const [cnt] = await conn.query(`SELECT COUNT(*) as c FROM \`${tname}\``);
    console.log(`  ${tname}: ${cnt[0].c} rows`);
  }

  await conn.end();
  console.log('\nMigration complete!');
})().catch(e => { console.error('Migration failed:', e.message); process.exit(1); });
