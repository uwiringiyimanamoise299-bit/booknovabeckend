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
  console.log('--- Creating missing tables ---');

  const tables = [
    {
      name: 'activity_views',
      sql: `CREATE TABLE IF NOT EXISTS activity_views (
        id VARCHAR(36) PRIMARY KEY,
        activityId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_view (activityId, userId),
        FOREIGN KEY (activityId) REFERENCES activity_feed(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id)
      )`,
    },
    {
      name: 'hotel_likes',
      sql: `CREATE TABLE IF NOT EXISTS hotel_likes (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        hotelId VARCHAR(36) NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_like (userId, hotelId),
        FOREIGN KEY (userId) REFERENCES users(id),
        FOREIGN KEY (hotelId) REFERENCES hotels(id) ON DELETE CASCADE
      )`,
    },
    {
      name: 'hotel_services',
      sql: `CREATE TABLE IF NOT EXISTS hotel_services (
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
      )`,
    },
  ];

  for (const t of tables) {
    try {
      await conn.query(t.sql);
      console.log(`  OK: ${t.name} table created`);
    } catch (e) {
      if (e.code === 'ER_TABLE_EXISTS_ERROR') {
        console.log(`  EXISTS: ${t.name}`);
      } else {
        console.error(`  FAIL: ${t.name} - ${e.message}`);
      }
    }
  }

  const [final] = await conn.query('SHOW TABLES');
  console.log(`\nTotal tables now: ${final.length}`);
  for (const t of final) {
    const tname = Object.values(t)[0];
    console.log(`  ${tname}`);
  }

  await conn.end();
  console.log('\nMigration complete!');
})().catch(e => { console.error('Migration failed:', e.message); process.exit(1); });
