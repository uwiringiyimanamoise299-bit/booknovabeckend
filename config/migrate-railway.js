const mysql = require('mysql2/promise');

(async () => {
  const conn = await mysql.createConnection({
    host: 'hayabusa.proxy.rlwy.net',
    port: 14632,
    user: 'root',
    password: 'CvJISugjQKjnqceRinAtIijjPDeAzYwB',
    database: 'railway',
    connectTimeout: 15000,
  });

  console.log('Connected to Railway MySQL');
  console.log('\n--- Checking Current Tables ---');
  const [tables] = await conn.query('SHOW TABLES');
  console.log(`Existing tables (${tables.length}):`);
  for (const t of tables) console.log(`  - ${Object.values(t)[0]}`);

  console.log('\n--- Running Migration ---');

  async function safe(sql, label) {
    try {
      await conn.query(sql);
      console.log(`  OK: ${label}`);
    } catch (e) {
      if (e.code === 'ER_DUP_FIELDNAME' || e.code === 'ER_DUP_KEYNAME' || e.code === 'ER_TABLE_EXISTS_ERROR') {
        console.log(`  EXISTS: ${label}`);
      } else {
        console.error(`  FAIL: ${label} - ${e.message}`);
      }
    }
  }

  function escapeEnum(val) {
    return val.replace(/'/g, "\\'");
  }

  // Add missing columns to existing tables
  await safe(`ALTER TABLE hotels ADD COLUMN category VARCHAR(50) DEFAULT 'hotel'`, 'hotels.category');
  await safe(`ALTER TABLE hotels ADD COLUMN hotelType VARCHAR(50) DEFAULT 'standard'`, 'hotels.hotelType');
  await safe(`ALTER TABLE hotels ADD COLUMN facilities JSON`, 'hotels.facilities');
  await safe(`ALTER TABLE hotels ADD COLUMN services JSON`, 'hotels.services');
  await safe(`ALTER TABLE hotels ADD COLUMN province VARCHAR(100)`, 'hotels.province');
  await safe(`ALTER TABLE hotels ADD COLUMN district VARCHAR(100)`, 'hotels.district');
  await safe(`ALTER TABLE hotels ADD COLUMN cell VARCHAR(100)`, 'hotels.cell');
  await safe(`ALTER TABLE hotels ADD COLUMN sector VARCHAR(100)`, 'hotels.sector');
  await safe(`ALTER TABLE hotels ADD COLUMN village VARCHAR(100)`, 'hotels.village');
  await safe(`ALTER TABLE hotels ADD COLUMN googleMapUrl VARCHAR(500)`, 'hotels.googleMapUrl');
  await safe(`ALTER TABLE hotels ADD COLUMN businessRegNo VARCHAR(100)`, 'hotels.businessRegNo');
  await safe(`ALTER TABLE hotels ADD COLUMN hotelLicense VARCHAR(255)`, 'hotels.hotelLicense');
  await safe(`ALTER TABLE hotels ADD COLUMN taxNumber VARCHAR(100)`, 'hotels.taxNumber');
  await safe(`ALTER TABLE hotels ADD COLUMN ownerIdCard VARCHAR(255)`, 'hotels.ownerIdCard');
  await safe(`ALTER TABLE hotels ADD COLUMN companyLogo VARCHAR(500)`, 'hotels.companyLogo');
  await safe(`ALTER TABLE hotels ADD COLUMN status ENUM('pending_verification','pending_review','active','rejected','changes_requested') DEFAULT 'pending_verification'`, 'hotels.status');
  await safe(`ALTER TABLE hotels ADD COLUMN rejectionReason TEXT`, 'hotels.rejectionReason');
  await safe(`ALTER TABLE hotels ADD COLUMN logo VARCHAR(500)`, 'hotels.logo');
  await safe(`ALTER TABLE hotels ADD COLUMN shortDescription VARCHAR(500)`, 'hotels.shortDescription');
  await safe(`ALTER TABLE hotels ADD COLUMN checkInTime VARCHAR(10) DEFAULT '14:00'`, 'hotels.checkInTime');
  await safe(`ALTER TABLE hotels ADD COLUMN checkOutTime VARCHAR(10) DEFAULT '11:00'`, 'hotels.checkOutTime');
  await safe(`ALTER TABLE hotels ADD COLUMN nearbyAttractions JSON`, 'hotels.nearbyAttractions');
  await safe(`ALTER TABLE hotels ADD COLUMN followersCount INT DEFAULT 0`, 'hotels.followersCount');

  await safe(`ALTER TABLE rooms ADD COLUMN weekendPrice DECIMAL(10,2)`, 'rooms.weekendPrice');
  await safe(`ALTER TABLE rooms ADD COLUMN holidayPrice DECIMAL(10,2)`, 'rooms.holidayPrice');
  await safe(`ALTER TABLE rooms ADD COLUMN bathrooms INT DEFAULT 1`, 'rooms.bathrooms');
  await safe(`ALTER TABLE rooms ADD COLUMN videoUrl VARCHAR(500)`, 'rooms.videoUrl');
  await safe(`ALTER TABLE rooms ADD COLUMN availability JSON`, 'rooms.availability');
  await safe(`ALTER TABLE rooms ADD COLUMN maxGuests INT DEFAULT 2`, 'rooms.maxGuests');
  await safe(`ALTER TABLE rooms ADD COLUMN floor INT DEFAULT 1`, 'rooms.floor');
  await safe(`ALTER TABLE rooms ADD COLUMN view VARCHAR(100)`, 'rooms.view');

  await safe(`ALTER TABLE reviews ADD COLUMN cleanlinessRating TINYINT`, 'reviews.cleanlinessRating');
  await safe(`ALTER TABLE reviews ADD COLUMN staffRating TINYINT`, 'reviews.staffRating');
  await safe(`ALTER TABLE reviews ADD COLUMN comfortRating TINYINT`, 'reviews.comfortRating');
  await safe(`ALTER TABLE reviews ADD COLUMN foodRating TINYINT`, 'reviews.foodRating');
  await safe(`ALTER TABLE reviews ADD COLUMN valueRating TINYINT`, 'reviews.valueRating');
  await safe(`ALTER TABLE reviews ADD COLUMN locationRating TINYINT`, 'reviews.locationRating');
  await safe(`ALTER TABLE reviews ADD COLUMN isApproved BOOLEAN DEFAULT TRUE`, 'reviews.isApproved');

  await safe(`ALTER TABLE bookings ADD COLUMN escrowStatus ENUM('held','released','disputed','refunded') DEFAULT NULL`, 'bookings.escrowStatus');
  await safe(`ALTER TABLE bookings ADD COLUMN releaseDate DATETIME`, 'bookings.releaseDate');

  await safe(`ALTER TABLE users ADD COLUMN emailOtp VARCHAR(10)`, 'users.emailOtp');
  await safe(`ALTER TABLE users ADD COLUMN phoneOtp VARCHAR(10)`, 'users.phoneOtp');
  await safe(`ALTER TABLE users ADD COLUMN emailOtpExpires DATETIME`, 'users.emailOtpExpires');
  await safe(`ALTER TABLE users ADD COLUMN phoneOtpExpires DATETIME`, 'users.phoneOtpExpires');
  await safe(`ALTER TABLE users ADD COLUMN isEmailVerified BOOLEAN DEFAULT FALSE`, 'users.isEmailVerified');
  await safe(`ALTER TABLE users ADD COLUMN isPhoneVerified BOOLEAN DEFAULT FALSE`, 'users.isPhoneVerified');

  await safe(`ALTER TABLE wallets ADD COLUMN pendingBalance DECIMAL(10,2) DEFAULT 0`, 'wallets.pendingBalance');
  await safe(`ALTER TABLE wallets ADD COLUMN releasedBalance DECIMAL(10,2) DEFAULT 0`, 'wallets.releasedBalance');
  await safe(`ALTER TABLE wallets ADD COLUMN totalCommission DECIMAL(10,2) DEFAULT 0`, 'wallets.totalCommission');

  await safe(`ALTER TABLE notifications ADD COLUMN channel ENUM('email','sms','push','in_app') DEFAULT 'in_app'`, 'notifications.channel');
  await safe(`ALTER TABLE notifications ADD COLUMN data JSON`, 'notifications.data');

  // Create missing tables
  const newTables = [
    {
      name: 'escrow',
      sql: `CREATE TABLE IF NOT EXISTS escrow (
        id VARCHAR(36) PRIMARY KEY,
        bookingId VARCHAR(36) NOT NULL UNIQUE,
        hotelId VARCHAR(36) NOT NULL,
        customerId VARCHAR(36) NOT NULL,
        totalAmount DECIMAL(10,2) NOT NULL,
        commissionRate DECIMAL(5,2) DEFAULT 10.00,
        commissionAmount DECIMAL(10,2) DEFAULT 0,
        ownerAmount DECIMAL(10,2) DEFAULT 0,
        status ENUM('held','released','disputed','refunded','partial_refund') DEFAULT 'held',
        heldAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        releaseDate DATETIME,
        releasedAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'hotel_documents',
      sql: `CREATE TABLE IF NOT EXISTS hotel_documents (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        type ENUM('business_registration','hotel_license','tax_number','owner_id','company_logo') NOT NULL,
        fileUrl VARCHAR(500) NOT NULL,
        fileName VARCHAR(255),
        status ENUM('pending','approved','rejected') DEFAULT 'pending',
        adminNotes TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'platform_settings',
      sql: `CREATE TABLE IF NOT EXISTS platform_settings (
        id VARCHAR(36) PRIMARY KEY,
        settingKey VARCHAR(100) NOT NULL UNIQUE,
        settingValue TEXT,
        description VARCHAR(500),
        updatedBy VARCHAR(36),
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'withdrawals',
      sql: `CREATE TABLE IF NOT EXISTS withdrawals (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        method ENUM('mtn_momo','airtel_money','bank_transfer') NOT NULL,
        accountNumber VARCHAR(100) NOT NULL,
        accountName VARCHAR(255),
        status ENUM('pending','processing','completed','failed') DEFAULT 'pending',
        processedBy VARCHAR(36),
        processedAt DATETIME,
        failureReason TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'support_ticket_messages',
      sql: `CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id VARCHAR(36) PRIMARY KEY,
        ticketId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        message TEXT NOT NULL,
        isStaff BOOLEAN DEFAULT FALSE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'room_inventory',
      sql: `CREATE TABLE IF NOT EXISTS room_inventory (
        id VARCHAR(36) PRIMARY KEY,
        roomId VARCHAR(36) NOT NULL,
        date DATE NOT NULL,
        availableCount INT DEFAULT 1,
        price DECIMAL(10,2),
        isAvailable BOOLEAN DEFAULT TRUE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_room_date (roomId, date)
      )`
    },
    {
      name: 'employees',
      sql: `CREATE TABLE IF NOT EXISTS employees (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        userId VARCHAR(36),
        name VARCHAR(255) NOT NULL,
        position VARCHAR(100),
        department VARCHAR(100),
        email VARCHAR(255),
        phone VARCHAR(50),
        salary DECIMAL(10,2),
        hireDate DATE,
        status ENUM('active','inactive','terminated') DEFAULT 'active',
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'housekeeping',
      sql: `CREATE TABLE IF NOT EXISTS housekeeping (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        roomId VARCHAR(36),
        assignedTo VARCHAR(255),
        status ENUM('pending','in_progress','completed','inspected') DEFAULT 'pending',
        priority ENUM('low','medium','high','urgent') DEFAULT 'medium',
        notes TEXT,
        scheduledDate DATE,
        completedAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'maintenance',
      sql: `CREATE TABLE IF NOT EXISTS maintenance (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        roomId VARCHAR(36),
        title VARCHAR(255) NOT NULL,
        description TEXT,
        category VARCHAR(100),
        priority ENUM('low','medium','high','urgent') DEFAULT 'medium',
        status ENUM('reported','assigned','in_progress','completed','cancelled') DEFAULT 'reported',
        assignedTo VARCHAR(255),
        cost DECIMAL(10,2),
        reportedBy VARCHAR(36),
        completedAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'service_reservations',
      sql: `CREATE TABLE IF NOT EXISTS service_reservations (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        bookingId VARCHAR(36),
        serviceName VARCHAR(255) NOT NULL,
        description TEXT,
        price DECIMAL(10,2),
        date DATE,
        time TIME,
        status ENUM('pending','confirmed','completed','cancelled') DEFAULT 'pending',
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'subscription_plans',
      sql: `CREATE TABLE IF NOT EXISTS subscription_plans (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        price DECIMAL(10,2) NOT NULL,
        durationDays INT DEFAULT 30,
        features JSON,
        isActive BOOLEAN DEFAULT TRUE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'subscription_payments',
      sql: `CREATE TABLE IF NOT EXISTS subscription_payments (
        id VARCHAR(36) PRIMARY KEY,
        subscriptionId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        method VARCHAR(50),
        status ENUM('pending','completed','failed','refunded') DEFAULT 'pending',
        transactionId VARCHAR(255),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    },
    {
      name: 'room_date_inventory',
      sql: `CREATE TABLE IF NOT EXISTS room_date_inventory (
        id VARCHAR(36) PRIMARY KEY,
        roomId VARCHAR(36) NOT NULL,
        date DATE NOT NULL,
        isAvailable BOOLEAN DEFAULT TRUE,
        price DECIMAL(10,2),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_date_room (roomId, date)
      )`
    }
  ];

  for (const t of newTables) {
    await safe(t.sql, `${t.name} table`);
  }

  // Insert default platform settings
  try {
    await conn.query(`INSERT IGNORE INTO platform_settings (id, settingKey, settingValue, description) VALUES
      (UUID(), 'commission_per_hotel', '10', 'Commission percentage per hotel'),
      (UUID(), 'commission_per_booking', '10', 'Commission percentage per booking'),
      (UUID(), 'commission_per_room', '5', 'Commission percentage per room'),
      (UUID(), 'escrow_holding_hours', '24', 'Hours to hold funds after checkout before release'),
      (UUID(), 'platform_name', 'BookNOVA', 'Platform name')
    `);
    console.log('  OK: default platform settings');
  } catch (e) { console.error(`  FAIL: platform settings - ${e.message}`); }

  console.log('\n--- Final Table Count ---');
  const [finalTables] = await conn.query('SHOW TABLES');
  for (const t of finalTables) {
    const tname = Object.values(t)[0];
    const [cnt] = await conn.query(`SELECT COUNT(*) as c FROM \`${tname}\``);
    console.log(`  ${tname}: ${cnt[0].c} rows`);
  }

  await conn.end();
  console.log('\nMigration complete!');
})().catch(e => { console.error('Migration failed:', e); process.exit(1); });
