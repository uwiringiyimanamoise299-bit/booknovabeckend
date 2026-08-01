const mysql = require('mysql2/promise');
require('dotenv').config();

async function createDatabase() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  });

  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME || 'booknova'}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  console.log('Database created/verified.');
  await conn.end();
}

async function createTables() {
  const pool = require('./database');

  const users = `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(50),
    avatar VARCHAR(500),
    role ENUM('user','hotel_owner','admin') DEFAULT 'user',
    isVerified BOOLEAN DEFAULT FALSE,
    verificationToken VARCHAR(255),
    resetPasswordToken VARCHAR(255),
    resetPasswordExpires DATETIME,
    refreshToken VARCHAR(255),
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`;

  const hotels = `CREATE TABLE IF NOT EXISTS hotels (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) NOT NULL UNIQUE,
    description TEXT,
    shortDescription VARCHAR(500),
    starRating INT DEFAULT 3,
    rating DECIMAL(2,1) DEFAULT 0,
    reviewCount INT DEFAULT 0,
    address VARCHAR(500),
    city VARCHAR(100),
    country VARCHAR(100),
    latitude DECIMAL(10,8),
    longitude DECIMAL(11,8),
    coverImage VARCHAR(500),
    amenities JSON,
    ownerId VARCHAR(36),
    isFeatured BOOLEAN DEFAULT FALSE,
    isVerified BOOLEAN DEFAULT FALSE,
    startingPrice DECIMAL(10,2) DEFAULT 0,
    discount DECIMAL(5,2) DEFAULT 0,
    virtualTourUrl VARCHAR(500),
    videoUrl VARCHAR(500),
    website VARCHAR(500),
    phone VARCHAR(50),
    email VARCHAR(255),
    checkInTime VARCHAR(10) DEFAULT '14:00',
    checkOutTime VARCHAR(10) DEFAULT '11:00',
    nearbyAttractions JSON,
    followersCount INT DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (ownerId) REFERENCES users(id) ON DELETE SET NULL
  )`;

  const hotelImages = `CREATE TABLE IF NOT EXISTS hotel_images (
    id VARCHAR(36) PRIMARY KEY,
    hotelId VARCHAR(36) NOT NULL,
    url VARCHAR(500) NOT NULL,
    alt VARCHAR(255),
    type ENUM('exterior','interior','room','amenity','dining','spa') DEFAULT 'interior',
    FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
  )`;

  const hotelPolicies = `CREATE TABLE IF NOT EXISTS hotel_policies (
    id VARCHAR(36) PRIMARY KEY,
    hotelId VARCHAR(36) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    category ENUM('cancellation','check_in','check_out','children','pets','smoking','payment','other') DEFAULT 'other',
    FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
  )`;

  const rooms = `CREATE TABLE IF NOT EXISTS rooms (
    id VARCHAR(36) PRIMARY KEY,
    hotelId VARCHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    type VARCHAR(100),
    size INT,
    capacity INT DEFAULT 2,
    bedType VARCHAR(100),
    bathroom VARCHAR(100),
    price DECIMAL(10,2) NOT NULL,
    discount DECIMAL(5,2) DEFAULT 0,
    taxes DECIMAL(10,2) DEFAULT 0,
    amenities JSON,
    isAvailable BOOLEAN DEFAULT TRUE,
    availableCount INT DEFAULT 1,
    maxGuests INT DEFAULT 2,
    floor INT DEFAULT 1,
    view VARCHAR(100),
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
  )`;

  const roomImages = `CREATE TABLE IF NOT EXISTS room_images (
    id VARCHAR(36) PRIMARY KEY,
    roomId VARCHAR(36) NOT NULL,
    url VARCHAR(500) NOT NULL,
    alt VARCHAR(255),
    type ENUM('exterior','interior','room','amenity','dining','spa') DEFAULT 'room',
    FOREIGN KEY (roomId) REFERENCES rooms(id) ON DELETE CASCADE
  )`;

  const bookings = `CREATE TABLE IF NOT EXISTS bookings (
    id VARCHAR(36) PRIMARY KEY,
    bookingNumber VARCHAR(20) NOT NULL UNIQUE,
    userId VARCHAR(36) NOT NULL,
    hotelId VARCHAR(36) NOT NULL,
    roomId VARCHAR(36) NOT NULL,
    checkIn DATE NOT NULL,
    checkOut DATE NOT NULL,
    guests JSON,
    nights INT DEFAULT 1,
    totalPrice DECIMAL(10,2) NOT NULL,
    taxes DECIMAL(10,2) DEFAULT 0,
    discount DECIMAL(10,2) DEFAULT 0,
    status ENUM('pending','confirmed','checked_in','checked_out','cancelled','refunded') DEFAULT 'pending',
    paymentStatus ENUM('pending','paid','partial','failed','refunded') DEFAULT 'pending',
    paymentMethod VARCHAR(50),
    specialRequests TEXT,
    qrCode VARCHAR(500),
    invoiceUrl VARCHAR(500),
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (userId) REFERENCES users(id),
    FOREIGN KEY (hotelId) REFERENCES hotels(id),
    FOREIGN KEY (roomId) REFERENCES rooms(id)
  )`;

  const reviews = `CREATE TABLE IF NOT EXISTS reviews (
    id VARCHAR(36) PRIMARY KEY,
    userId VARCHAR(36) NOT NULL,
    hotelId VARCHAR(36) NOT NULL,
    bookingId VARCHAR(36),
    rating INT NOT NULL,
    title VARCHAR(255),
    comment TEXT,
    pros TEXT,
    cons TEXT,
    images JSON,
    videos JSON,
    helpfulCount INT DEFAULT 0,
    ownerReply TEXT,
    ownerReplyDate DATETIME,
    isVerified BOOLEAN DEFAULT FALSE,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (userId) REFERENCES users(id),
    FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE,
    FOREIGN KEY (bookingId) REFERENCES bookings(id) ON DELETE SET NULL
  )`;

  const payments = `CREATE TABLE IF NOT EXISTS payments (
    id VARCHAR(36) PRIMARY KEY,
    bookingId VARCHAR(36) NOT NULL,
    userId VARCHAR(36) NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    method VARCHAR(50) NOT NULL,
    status ENUM('pending','completed','failed','refunded') DEFAULT 'pending',
    transactionId VARCHAR(255),
    metadata JSON,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (bookingId) REFERENCES bookings(id),
    FOREIGN KEY (userId) REFERENCES users(id)
  )`;

  const wallets = `CREATE TABLE IF NOT EXISTS wallets (
    id VARCHAR(36) PRIMARY KEY,
    userId VARCHAR(36) NOT NULL UNIQUE,
    balance DECIMAL(10,2) DEFAULT 0,
    currency VARCHAR(10) DEFAULT 'USD',
    FOREIGN KEY (userId) REFERENCES users(id)
  )`;

  const walletTransactions = `CREATE TABLE IF NOT EXISTS wallet_transactions (
    id VARCHAR(36) PRIMARY KEY,
    walletId VARCHAR(36) NOT NULL,
    type ENUM('credit','debit') NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    description VARCHAR(500),
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (walletId) REFERENCES wallets(id)
  )`;

  const hotelFollows = `CREATE TABLE IF NOT EXISTS hotel_follows (
    id VARCHAR(36) PRIMARY KEY,
    userId VARCHAR(36) NOT NULL,
    hotelId VARCHAR(36) NOT NULL,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_follow (userId, hotelId),
    FOREIGN KEY (userId) REFERENCES users(id),
    FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
  )`;

  const notifications = `CREATE TABLE IF NOT EXISTS notifications (
    id VARCHAR(36) PRIMARY KEY,
    userId VARCHAR(36) NOT NULL,
    type VARCHAR(50),
    title VARCHAR(255) NOT NULL,
    message TEXT,
    data JSON,
    isRead BOOLEAN DEFAULT FALSE,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
  )`;

  const messages = `CREATE TABLE IF NOT EXISTS messages (
    id VARCHAR(36) PRIMARY KEY,
    senderId VARCHAR(36) NOT NULL,
    receiverId VARCHAR(36) NOT NULL,
    content TEXT NOT NULL,
    isRead BOOLEAN DEFAULT FALSE,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (senderId) REFERENCES users(id),
    FOREIGN KEY (receiverId) REFERENCES users(id)
  )`;

  const destinations = `CREATE TABLE IF NOT EXISTS destinations (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    country VARCHAR(100),
    image VARCHAR(500),
    hotelCount INT DEFAULT 0,
    description TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`;

  const deals = `CREATE TABLE IF NOT EXISTS deals (
    id VARCHAR(36) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    discount DECIMAL(5,2) NOT NULL,
    hotelId VARCHAR(36),
    validFrom DATETIME,
    validTo DATETIME,
    code VARCHAR(50),
    image VARCHAR(500),
    FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE SET NULL
  )`;

  const activityFeed = `CREATE TABLE IF NOT EXISTS activity_feed (
    id VARCHAR(36) PRIMARY KEY,
    type ENUM('post','promotion','story','reel','video','live','discount','event','service','price_drop','flash_sale') DEFAULT 'post',
    businessId VARCHAR(36) NOT NULL,
    hotelId VARCHAR(36),
    title VARCHAR(255),
    content TEXT,
    image VARCHAR(500),
    video VARCHAR(500),
    link VARCHAR(500),
    isLive BOOLEAN DEFAULT FALSE,
    liveUrl VARCHAR(500),
    likesCount INT DEFAULT 0,
    commentsCount INT DEFAULT 0,
    sharesCount INT DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (businessId) REFERENCES users(id) ON DELETE CASCADE
  )`;

  const activityLikes = `CREATE TABLE IF NOT EXISTS activity_likes (
    id VARCHAR(36) PRIMARY KEY,
    activityId VARCHAR(36) NOT NULL,
    userId VARCHAR(36) NOT NULL,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_like (activityId, userId),
    FOREIGN KEY (activityId) REFERENCES activity_feed(id) ON DELETE CASCADE,
    FOREIGN KEY (userId) REFERENCES users(id)
  )`;

  const activityComments = `CREATE TABLE IF NOT EXISTS activity_comments (
    id VARCHAR(36) PRIMARY KEY,
    activityId VARCHAR(36) NOT NULL,
    userId VARCHAR(36) NOT NULL,
    content TEXT NOT NULL,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (activityId) REFERENCES activity_feed(id) ON DELETE CASCADE,
    FOREIGN KEY (userId) REFERENCES users(id)
  )`;

  const businessFollows = `CREATE TABLE IF NOT EXISTS business_follows (
    id VARCHAR(36) PRIMARY KEY,
    followerId VARCHAR(36) NOT NULL,
    businessId VARCHAR(36) NOT NULL,
    isMuted BOOLEAN DEFAULT FALSE,
    isBlocked BOOLEAN DEFAULT FALSE,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_biz_follow (followerId, businessId),
    FOREIGN KEY (followerId) REFERENCES users(id),
    FOREIGN KEY (businessId) REFERENCES users(id)
  )`;

  const subscriptions = `CREATE TABLE IF NOT EXISTS subscriptions (
    id VARCHAR(36) PRIMARY KEY,
    userId VARCHAR(36) NOT NULL,
    plan VARCHAR(50) DEFAULT 'free',
    status ENUM('active','cancelled','expired') DEFAULT 'active',
    startDate DATETIME DEFAULT CURRENT_TIMESTAMP,
    endDate DATETIME,
    price DECIMAL(10,2) DEFAULT 0,
    FOREIGN KEY (userId) REFERENCES users(id)
  )`;

  const advertisements = `CREATE TABLE IF NOT EXISTS advertisements (
    id VARCHAR(36) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    content TEXT,
    image VARCHAR(500),
    link VARCHAR(500),
    hotelId VARCHAR(36),
    placement VARCHAR(50) DEFAULT 'banner',
    startDate DATETIME,
    endDate DATETIME,
    isActive BOOLEAN DEFAULT TRUE,
    clicks INT DEFAULT 0,
    impressions INT DEFAULT 0,
    FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE SET NULL
  )`;

  const disputes = `CREATE TABLE IF NOT EXISTS disputes (
    id VARCHAR(36) PRIMARY KEY,
    userId VARCHAR(36) NOT NULL,
    bookingId VARCHAR(36),
    subject VARCHAR(255) NOT NULL,
    description TEXT,
    status ENUM('open','in_progress','resolved','closed') DEFAULT 'open',
    priority ENUM('low','medium','high','urgent') DEFAULT 'medium',
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (userId) REFERENCES users(id),
    FOREIGN KEY (bookingId) REFERENCES bookings(id) ON DELETE SET NULL
  )`;

  const supportTickets = `CREATE TABLE IF NOT EXISTS support_tickets (
    id VARCHAR(36) PRIMARY KEY,
    userId VARCHAR(36) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    description TEXT,
    status ENUM('open','in_progress','resolved','closed') DEFAULT 'open',
    priority ENUM('low','medium','high') DEFAULT 'medium',
    category VARCHAR(100),
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (userId) REFERENCES users(id)
  )`;

  const tables = [
    users, hotels, hotelImages, hotelPolicies, rooms, roomImages,
    bookings, reviews, payments, wallets, walletTransactions,
    hotelFollows, notifications, messages, destinations, deals,
    activityFeed, activityLikes, activityComments, businessFollows, subscriptions,
    advertisements, disputes, supportTickets
  ];

  for (const sql of tables) {
    await pool.query(sql);
  }

  console.log('All tables created successfully.');
  await pool.end();
}

(async () => {
  try {
    await createDatabase();
    await createTables();
    console.log('Database setup complete!');
    process.exit(0);
  } catch (err) {
    console.error('Database setup failed:', err);
    process.exit(1);
  }
})();
