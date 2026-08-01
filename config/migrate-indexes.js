const pool = require('./database');

const indexes = [
  // Hotels - most frequently searched
  `CREATE INDEX IF NOT EXISTS idx_hotels_city ON hotels(city)`,
  `CREATE INDEX IF NOT EXISTS idx_hotels_owner ON hotels(ownerId)`,
  `CREATE INDEX IF NOT EXISTS idx_hotels_featured ON hotels(isFeatured)`,
  `CREATE INDEX IF NOT EXISTS idx_hotels_status ON hotels(status)`,
  `CREATE INDEX IF NOT EXISTS idx_hotels_rating ON hotels(rating)`,
  `CREATE INDEX IF NOT EXISTS idx_hotels_created ON hotels(createdAt)`,

  // Rooms - filtered by hotel
  `CREATE INDEX IF NOT EXISTS idx_rooms_hotel ON rooms(hotelId)`,
  `CREATE INDEX IF NOT EXISTS idx_rooms_hotel_available ON rooms(hotelId, isAvailable)`,
  `CREATE INDEX IF NOT EXISTS idx_rooms_available ON rooms(isAvailable)`,

  // Bookings - filtered by user, hotel, status
  `CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(userId)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_hotel ON bookings(hotelId)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_status_hotel ON bookings(status, hotelId)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_payment ON bookings(paymentStatus)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_created ON bookings(createdAt)`,

  // Payments - filtered by booking, user, status
  `CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(bookingId)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(userId)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(createdAt)`,

  // Messages - conversations
  `CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(senderId)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_receiver ON messages(receiverId)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(createdAt)`,

  // Notifications - per user
  `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(userId)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(isRead)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(createdAt)`,

  // Reviews - per hotel
  `CREATE INDEX IF NOT EXISTS idx_reviews_hotel ON reviews(hotelId)`,
  `CREATE INDEX IF NOT EXISTS idx_reviews_user ON reviews(userId)`,
  `CREATE INDEX IF NOT EXISTS idx_reviews_created ON reviews(createdAt)`,

  // Hotel images
  `CREATE INDEX IF NOT EXISTS idx_hotel_images_hotel ON hotel_images(hotelId)`,

  // Hotel policies
  `CREATE INDEX IF NOT EXISTS idx_hotel_policies_hotel ON hotel_policies(hotelId)`,

  // Room images
  `CREATE INDEX IF NOT EXISTS idx_room_images_room ON room_images(roomId)`,

  // Withdrawals - filtered by user, status
  `CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(userId)`,
  `CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status)`,
  `CREATE INDEX IF NOT EXISTS idx_withdrawals_created ON withdrawals(createdAt)`,

  // Hotel services
  `CREATE INDEX IF NOT EXISTS idx_hotel_services_hotel ON hotel_services(hotelId)`,

  // Hotel documents
  `CREATE INDEX IF NOT EXISTS idx_hotel_documents_hotel ON hotel_documents(hotelId)`,

  // Room inventory - filtered by hotel, room
  `CREATE INDEX IF NOT EXISTS idx_room_inventory_hotel ON room_inventory(hotelId)`,
  `CREATE INDEX IF NOT EXISTS idx_room_inventory_room ON room_inventory(roomId)`,

  // Deals - filtered by hotel
  `CREATE INDEX IF NOT EXISTS idx_deals_hotel ON deals(hotelId)`,

  // Escrow - filtered by hotel
  `CREATE INDEX IF NOT EXISTS idx_escrow_hotel ON escrow(hotelId)`,
];

(async () => {
  try {
    for (const sql of indexes) {
      try {
        await pool.query(sql);
        console.log(`  OK: ${sql.split('ON ')[1] || sql}`);
      } catch {
        // MySQL 5.x doesn't support IF NOT EXISTS for indexes
        // Try without IF NOT EXISTS and ignore duplicate key errors
        try {
          const idxNameMatch = sql.match(/`?idx_\w+`?/);
          const idxName = idxNameMatch ? idxNameMatch[0].replace(/`/g, '') : '';
          const tableName = sql.match(/ON\s+`?(\w+)`?/)[1];
          const colsMatch = sql.match(/\(([^)]+)\)/);
          const cols = colsMatch ? colsMatch[1] : '';
          await pool.query(`CREATE INDEX \`${idxName}\` ON \`${tableName}\`(${cols})`);
          console.log(`  OK: ${tableName}.(${cols})`);
        } catch (e) {
          if (e.code === 'ER_DUP_KEYNAME') {
            console.log(`  EXISTS: ${tableName}.(${cols || ''})`);
          } else {
            console.error(`  FAIL: ${e.message}`);
          }
        }
      }
    }
    console.log('Index migration complete.');
  } catch (err) {
    console.error('Migration failed:', err);
  } finally {
    await pool.end();
  }
})();
