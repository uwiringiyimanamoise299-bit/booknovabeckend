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
  console.log('Starting full migration...');

  await safeAlter(`ALTER TABLE hotels ADD COLUMN category VARCHAR(50) DEFAULT 'hotel'`, 'hotels.category');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN hotelType VARCHAR(50) DEFAULT 'standard'`, 'hotels.hotelType');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN facilities JSON`, 'hotels.facilities');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN services JSON`, 'hotels.services');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN province VARCHAR(100)`, 'hotels.province');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN district VARCHAR(100)`, 'hotels.district');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN cell VARCHAR(100)`, 'hotels.cell');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN sector VARCHAR(100)`, 'hotels.sector');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN village VARCHAR(100)`, 'hotels.village');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN googleMapUrl VARCHAR(500)`, 'hotels.googleMapUrl');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN businessRegNo VARCHAR(100)`, 'hotels.businessRegNo');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN hotelLicense VARCHAR(255)`, 'hotels.hotelLicense');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN taxNumber VARCHAR(100)`, 'hotels.taxNumber');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN ownerIdCard VARCHAR(255)`, 'hotels.ownerIdCard');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN companyLogo VARCHAR(500)`, 'hotels.companyLogo');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN status ENUM('pending_verification','pending_review','active','rejected','changes_requested') DEFAULT 'pending_verification'`, 'hotels.status');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN rejectionReason TEXT`, 'hotels.rejectionReason');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN logo VARCHAR(500)`, 'hotels.logo');

  await safeAlter(`ALTER TABLE rooms ADD COLUMN weekendPrice DECIMAL(10,2)`, 'rooms.weekendPrice');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN holidayPrice DECIMAL(10,2)`, 'rooms.holidayPrice');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN bathrooms INT DEFAULT 1`, 'rooms.bathrooms');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN videoUrl VARCHAR(500)`, 'rooms.videoUrl');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN availability JSON`, 'rooms.availability');

  await safeAlter(`ALTER TABLE reviews ADD COLUMN cleanlinessRating TINYINT`, 'reviews.cleanlinessRating');
  await safeAlter(`ALTER TABLE reviews ADD COLUMN staffRating TINYINT`, 'reviews.staffRating');
  await safeAlter(`ALTER TABLE reviews ADD COLUMN comfortRating TINYINT`, 'reviews.comfortRating');
  await safeAlter(`ALTER TABLE reviews ADD COLUMN foodRating TINYINT`, 'reviews.foodRating');
  await safeAlter(`ALTER TABLE reviews ADD COLUMN valueRating TINYINT`, 'reviews.valueRating');
  await safeAlter(`ALTER TABLE reviews ADD COLUMN locationRating TINYINT`, 'reviews.locationRating');
  await safeAlter(`ALTER TABLE reviews ADD COLUMN isApproved BOOLEAN DEFAULT TRUE`, 'reviews.isApproved');

  await safeAlter(`ALTER TABLE bookings ADD COLUMN escrowStatus ENUM('held','released','disputed','refunded') DEFAULT NULL`, 'bookings.escrowStatus');
  await safeAlter(`ALTER TABLE bookings ADD COLUMN releaseDate DATETIME`, 'bookings.releaseDate');

  await safeAlter(`ALTER TABLE users ADD COLUMN emailOtp VARCHAR(10)`, 'users.emailOtp');
  await safeAlter(`ALTER TABLE users ADD COLUMN phoneOtp VARCHAR(10)`, 'users.phoneOtp');
  await safeAlter(`ALTER TABLE users ADD COLUMN emailOtpExpires DATETIME`, 'users.emailOtpExpires');
  await safeAlter(`ALTER TABLE users ADD COLUMN phoneOtpExpires DATETIME`, 'users.phoneOtpExpires');
  await safeAlter(`ALTER TABLE users ADD COLUMN isEmailVerified BOOLEAN DEFAULT FALSE`, 'users.isEmailVerified');
  await safeAlter(`ALTER TABLE users ADD COLUMN isPhoneVerified BOOLEAN DEFAULT FALSE`, 'users.isPhoneVerified');

  await safeAlter(`ALTER TABLE wallets ADD COLUMN pendingBalance DECIMAL(10,2) DEFAULT 0`, 'wallets.pendingBalance');
  await safeAlter(`ALTER TABLE wallets ADD COLUMN releasedBalance DECIMAL(10,2) DEFAULT 0`, 'wallets.releasedBalance');
  await safeAlter(`ALTER TABLE wallets ADD COLUMN totalCommission DECIMAL(10,2) DEFAULT 0`, 'wallets.totalCommission');

  await safeAlter(`ALTER TABLE disputes ADD COLUMN hotelId VARCHAR(36)`, 'disputes.hotelId');
  await safeAlter(`ALTER TABLE disputes ADD COLUMN reason ENUM('room_not_available','hotel_cancelled','wrong_room','poor_cleanliness','fraud','safety_issue','other') DEFAULT 'other'`, 'disputes.reason');
  await safeAlter(`ALTER TABLE disputes ADD COLUMN evidence JSON`, 'disputes.evidence');
  await safeAlter(`ALTER TABLE disputes ADD COLUMN resolution TEXT`, 'disputes.resolution');
  await safeAlter(`ALTER TABLE disputes ADD COLUMN refundAmount DECIMAL(10,2) DEFAULT 0`, 'disputes.refundAmount');
  await safeAlter(`ALTER TABLE disputes ADD COLUMN resolvedBy VARCHAR(36)`, 'disputes.resolvedBy');
  await safeAlter(`ALTER TABLE disputes ADD COLUMN resolvedAt DATETIME`, 'disputes.resolvedAt');

  await safeAlter(`ALTER TABLE notifications ADD COLUMN channel ENUM('email','sms','push','in_app') DEFAULT 'in_app'`, 'notifications.channel');

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hotel_documents (
        id VARCHAR(36) PRIMARY KEY,
        hotelId VARCHAR(36) NOT NULL,
        type ENUM('business_registration','hotel_license','tax_number','owner_id','company_logo') NOT NULL,
        fileUrl VARCHAR(500) NOT NULL,
        fileName VARCHAR(255),
        status ENUM('pending','approved','rejected') DEFAULT 'pending',
        adminNotes TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
      )
    `);
    console.log('  OK: hotel_documents table');
  } catch (e) { console.error(`  FAIL: hotel_documents - ${e.message}`); }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS escrow (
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
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (bookingId) REFERENCES bookings(id) ON DELETE CASCADE,
        FOREIGN KEY (hotelId) REFERENCES hotels(id),
        FOREIGN KEY (customerId) REFERENCES users(id)
      )
    `);
    console.log('  OK: escrow table');
  } catch (e) { console.error(`  FAIL: escrow - ${e.message}`); }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS withdrawals (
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
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id)
      )
    `);
    console.log('  OK: withdrawals table');
  } catch (e) { console.error(`  FAIL: withdrawals - ${e.message}`); }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS platform_settings (
        id VARCHAR(36) PRIMARY KEY,
        settingKey VARCHAR(100) NOT NULL UNIQUE,
        settingValue TEXT,
        description VARCHAR(500),
        updatedBy VARCHAR(36),
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    console.log('  OK: platform_settings table');
  } catch (e) { console.error(`  FAIL: platform_settings - ${e.message}`); }

  try {
    await pool.query(`INSERT IGNORE INTO platform_settings (id, settingKey, settingValue, description) VALUES
      (UUID(), 'commission_per_hotel', '10', 'Commission percentage per hotel'),
      (UUID(), 'commission_per_booking', '10', 'Commission percentage per booking'),
      (UUID(), 'commission_per_room', '5', 'Commission percentage per room'),
      (UUID(), 'escrow_holding_hours', '24', 'Hours to hold funds after checkout before release'),
      (UUID(), 'platform_name', 'BookNOVA', 'Platform name')
    `);
    console.log('  OK: default platform settings');
  } catch (e) { console.error(`  FAIL: platform settings - ${e.message}`); }

  console.log('Full migration complete.');
  await pool.end();
}

migrate().catch(err => { console.error('Migration failed:', err); process.exit(1); });
