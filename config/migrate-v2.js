const pool = require('./database');

async function safeAlter(sql, label) {
  try { await pool.query(sql); console.log(`  OK: ${label}`); } catch (e) {
    if (e.code === 'ER_DUP_FIELDNAME' || e.code === 'ER_DUP_KEYNAME') console.log(`  EXISTS: ${label}`);
    else console.error(`  FAIL: ${label} - ${e.message}`);
  }
}

async function migrate() {
  console.log('Starting v2 migration...');

  // Services table
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS hotel_services (
      id VARCHAR(36) PRIMARY KEY,
      hotelId VARCHAR(36) NOT NULL,
      name VARCHAR(255) NOT NULL,
      description TEXT,
      price DECIMAL(10,2) DEFAULT 0,
      image VARCHAR(500),
      video VARCHAR(500),
      category ENUM('restaurant','spa','gym','pool','conference','airport_pickup','car_rental','breakfast','lunch','dinner','bar','wedding','meeting','tour','taxi','laundry','other') DEFAULT 'other',
      isAvailable BOOLEAN DEFAULT TRUE,
      workingHours VARCHAR(100),
      maxGuests INT DEFAULT 10,
      reservationRequired BOOLEAN DEFAULT TRUE,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
    )`);
    console.log('  OK: hotel_services table');
  } catch (e) { console.error(`  FAIL: hotel_services - ${e.message}`); }

  // Service reservations
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS service_reservations (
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
    )`);
    console.log('  OK: service_reservations table');
  } catch (e) { console.error(`  FAIL: service_reservations - ${e.message}`); }

  // Room inventory - individual room instances
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS room_inventory (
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
    )`);
    console.log('  OK: room_inventory table');
  } catch (e) { console.error(`  FAIL: room_inventory - ${e.message}`); }

  // Room date inventory - per-date availability
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS room_date_inventory (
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
    )`);
    console.log('  OK: room_date_inventory table');
  } catch (e) { console.error(`  FAIL: room_date_inventory - ${e.message}`); }

  // Housekeeping
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS housekeeping (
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
    )`);
    console.log('  OK: housekeeping table');
  } catch (e) { console.error(`  FAIL: housekeeping - ${e.message}`); }

  // Maintenance
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS maintenance (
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
    )`);
    console.log('  OK: maintenance table');
  } catch (e) { console.error(`  FAIL: maintenance - ${e.message}`); }

  // Employees
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS employees (
      id VARCHAR(36) PRIMARY KEY,
      hotelId VARCHAR(36) NOT NULL,
      userId VARCHAR(36),
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255),
      phone VARCHAR(50),
      role ENUM('receptionist','manager','housekeeping','restaurant','finance','security','maintenance','other') DEFAULT 'receptionist',
      permissions JSON,
      isActive BOOLEAN DEFAULT TRUE,
      salary DECIMAL(10,2) DEFAULT 0,
      startDate DATE,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE SET NULL
    )`);
    console.log('  OK: employees table');
  } catch (e) { console.error(`  FAIL: employees - ${e.message}`); }

  // Hotel policies (enhanced)
  try {
    await pool.query(`ALTER TABLE hotel_policies ADD COLUMN isActive BOOLEAN DEFAULT TRUE`);
    console.log('  OK: hotel_policies.isActive');
  } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') console.error(`  FAIL: hotel_policies.isActive - ${e.message}`); }

  // Rooms - add new columns
  await safeAlter(`ALTER TABLE rooms ADD COLUMN roomNumber VARCHAR(20)`, 'rooms.roomNumber');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN floor INT DEFAULT 1`, 'rooms.floor');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN smokingAllowed BOOLEAN DEFAULT FALSE`, 'rooms.smokingAllowed');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN petFriendly BOOLEAN DEFAULT FALSE`, 'rooms.petFriendly');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN accessibleRoom BOOLEAN DEFAULT FALSE`, 'rooms.accessibleRoom');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN totalQuantity INT DEFAULT 1`, 'rooms.totalQuantity');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN roomStatus ENUM('available','booked','maintenance','blocked','hidden') DEFAULT 'available'`, 'rooms.roomStatus');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN currentDiscount DECIMAL(5,2) DEFAULT 0`, 'rooms.currentDiscount');
  await safeAlter(`ALTER TABLE rooms ADD COLUMN tourUrl VARCHAR(500)`, 'rooms.tourUrl');

  // Bookings - add check-in/out tracking
  await safeAlter(`ALTER TABLE bookings ADD COLUMN actualCheckIn DATETIME`, 'bookings.actualCheckIn');
  await safeAlter(`ALTER TABLE bookings ADD COLUMN actualCheckOut DATETIME`, 'bookings.actualCheckOut');
  await safeAlter(`ALTER TABLE bookings ADD COLUMN inventoryId VARCHAR(36)`, 'bookings.inventoryId');
  await safeAlter(`ALTER TABLE bookings ADD COLUMN serviceReservationId VARCHAR(36)`, 'bookings.serviceReservationId');

  // Hotels - add more fields
  await safeAlter(`ALTER TABLE hotels ADD COLUMN cancellationPolicy TEXT`, 'hotels.cancellationPolicy');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN totalRooms INT DEFAULT 0`, 'hotels.totalRooms');
  await safeAlter(`ALTER TABLE hotels ADD COLUMN description360 TEXT`, 'hotels.description360');

  console.log('v2 migration complete.');
  await pool.end();
}

migrate().catch(err => { console.error('Migration failed:', err); process.exit(1); });
