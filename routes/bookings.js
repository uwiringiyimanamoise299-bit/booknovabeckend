const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

const generateBookingNumber = () => 'BN' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 5).toUpperCase();

const toLocalDateStr = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const getDateRange = (startStr, endStr) => {
  const dates = [];
  const parse = (v) => {
    if (typeof v === 'string') { const [y, m, d] = v.split('T')[0].split('-').map(Number); return [y, m - 1, d]; }
    const dt = new Date(v); return [dt.getFullYear(), dt.getMonth(), dt.getDate()];
  };
  const [sy, sm, sd] = parse(startStr);
  const [ey, em, ed] = parse(endStr);
  const cur = new Date(sy, sm, sd);
  const end = new Date(ey, em, ed);
  while (cur < end) {
    dates.push(toLocalDateStr(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
};

// POST /bookings - Create a booking
router.post('/', authenticate, async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { hotelId, roomId, checkIn, checkOut, guests, specialRequests, paymentMethod } = req.body;
    if (!hotelId || !roomId || !checkIn || !checkOut) {
      return res.status(400).json({ error: 'hotelId, roomId, checkIn, and checkOut are required' });
    }

    await conn.beginTransaction();

    const [rooms] = await conn.query('SELECT * FROM rooms WHERE id = ? AND hotelId = ? FOR UPDATE', [roomId, hotelId]);
    if (rooms.length === 0) { await conn.rollback(); return res.status(404).json({ error: 'Room not found' }); }
    if (!rooms[0].isAvailable) { await conn.rollback(); return res.status(400).json({ error: 'Room not available' }); }

    const room = rooms[0];
    const roomPrice = parseFloat(room.price) || 0;
    const roomTaxes = parseFloat(room.taxes) || 0;
    const nights = Math.max(1, Math.ceil((new Date(checkOut) - new Date(checkIn)) / (1000 * 60 * 60 * 24)));
    const totalPrice = roomPrice * nights;
    const taxes = roomTaxes * nights || totalPrice * 0.1;

    const dates = getDateRange(checkIn, checkOut);

    if (dates.length > 0) {
      const [conflicts] = await conn.query(
        `SELECT roomId, DATE_FORMAT(inventoryDate, '%Y-%m-%d') as inventoryDate FROM room_date_inventory
         WHERE roomId = ? AND DATE_FORMAT(inventoryDate, '%Y-%m-%d') IN (${dates.map(() => '?').join(',')}) AND status = 'booked'`,
        [roomId, ...dates]
      );
      if (conflicts.length > 0) {
        await conn.rollback();
        return res.status(400).json({ error: 'Room is not available for the selected dates', bookedDates: conflicts.map(c => c.inventoryDate) });
      }
    }

    let inventoryId = null;
    try {
      const [availableUnits] = await conn.query(
        "SELECT id FROM room_inventory WHERE roomId = ? AND status = 'available' LIMIT 1",
        [roomId]
      );
      if (availableUnits.length > 0) {
        inventoryId = availableUnits[0].id;
        await conn.query('UPDATE room_inventory SET status = ?, currentBookingId = ?, currentGuestId = ? WHERE id = ?',
          ['booked', 'pending', req.user.id, inventoryId]);
      }
    } catch {}

    const id = uuidv4();
    const bookingNumber = generateBookingNumber();
    const guestInfo = JSON.stringify(guests || { adults: 2, children: 0, rooms: 1 });

    await conn.query(
      `INSERT INTO bookings (id, bookingNumber, userId, hotelId, roomId, inventoryId, checkIn, checkOut, guests, nights, totalPrice, taxes, status, paymentStatus, paymentMethod, specialRequests) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending', ?, ?)`,
      [id, bookingNumber, req.user.id, hotelId, roomId, inventoryId, checkIn, checkOut, guestInfo, nights, totalPrice, taxes, paymentMethod || 'mtn_momo', specialRequests || null]
    );

    for (const date of dates) {
      await conn.query(
        `INSERT INTO room_date_inventory (id, roomId, inventoryDate, status, bookingId, lockedBy, lockExpiry)
         VALUES (?, ?, ?, 'booked', ?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))
         ON DUPLICATE KEY UPDATE status = 'booked', bookingId = VALUES(bookingId), lockedBy = VALUES(lockedBy)`,
        [uuidv4(), roomId, date + ' 00:00:00', id, req.user.id]
      );
    }

    await conn.query('UPDATE rooms SET availableCount = GREATEST(0, availableCount - 1) WHERE id = ?', [roomId]);

    await conn.commit();

    await pool.query('INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)', [
      uuidv4(), req.user.id, 'booking', 'Booking Created',
      `Your booking #${bookingNumber} has been created. Please complete payment via mobile money.`,
      JSON.stringify({ bookingId: id })
    ]);

    try {
      const [hotel] = await pool.query('SELECT ownerId, name as hotelName FROM hotels WHERE id = ?', [hotelId]);
      if (hotel.length > 0 && hotel[0].ownerId) {
        const [customer] = await pool.query('SELECT name FROM users WHERE id = ?', [req.user.id]);
        const customerName = customer.length > 0 ? customer[0].name : 'A customer';
        await pool.query(
          'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
          [uuidv4(), hotel[0].ownerId, 'booking', 'New Booking',
           `${customerName} booked a room at ${hotel[0].hotelName} for ${nights} night(s) starting ${checkIn}.`,
           JSON.stringify({ bookingId: id, hotelId })]
        );
      }
    } catch {}

    const [booking] = await pool.query(
      `SELECT b.*, h.name as hotelName, h.coverImage as hotelImage, h.city as hotelCity,
              r.name as roomName, r.type as roomType
       FROM bookings b
       LEFT JOIN hotels h ON b.hotelId = h.id
       LEFT JOIN rooms r ON b.roomId = r.id
       WHERE b.id = ?`, [id]
    );
    res.status(201).json({ booking: booking[0] });
  } catch (err) {
    try { await conn.rollback(); } catch {}
    next(err);
  } finally {
    conn.release();
  }
});

// GET /bookings - Get user bookings
router.get('/', authenticate, async (req, res, next) => {
  try {
    const { page = 1, limit = 10, status } = req.query;
    const offset = (page - 1) * limit;
    let where = 'b.userId = ?';
    let params = [req.user.id];

    if (status) { where += ' AND b.status = ?'; params.push(status); }

    const [bookings] = await pool.query(
      `SELECT b.*, h.name as hotelName, h.coverImage as hotelImage, h.city as hotelCity, r.name as roomName FROM bookings b LEFT JOIN hotels h ON b.hotelId = h.id LEFT JOIN rooms r ON b.roomId = r.id WHERE ${where} ORDER BY b.createdAt DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );

    for (const b of bookings) {
      if (b.guests && typeof b.guests === 'string') {
        try { b.guests = JSON.parse(b.guests); } catch { b.guests = {}; }
      }
      if (b.guests && typeof b.guests === 'object' && !Array.isArray(b.guests)) { /* ok */ }
      else if (Array.isArray(b.guests)) { b.guests = {}; }
    }

    const [count] = await pool.query(`SELECT COUNT(*) as total FROM bookings b WHERE ${where}`, params);
    res.json({ bookings, total: count[0].total });
  } catch (err) { next(err); }
});

// GET /bookings/:id
router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const [bookings] = await pool.query(
      `SELECT b.*, h.name as hotelName, h.coverImage as hotelImage, h.address as hotelAddress, h.city as hotelCity, h.country as hotelCountry, h.phone as hotelPhone, h.email as hotelEmail, r.name as roomName, r.type as roomType, r.bedType, r.amenities as roomAmenities FROM bookings b LEFT JOIN hotels h ON b.hotelId = h.id LEFT JOIN rooms r ON b.roomId = r.id WHERE b.id = ? AND b.userId = ?`,
      [req.params.id, req.user.id]
    );
    if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });

    const booking = bookings[0];
    if (booking.guests && typeof booking.guests === 'string') booking.guests = JSON.parse(booking.guests);
    if (booking.roomAmenities && typeof booking.roomAmenities === 'string') booking.roomAmenities = JSON.parse(booking.roomAmenities);

    res.json({ booking });
  } catch (err) { next(err); }
});

// POST /bookings/:id/cancel
router.post('/:id/cancel', authenticate, async (req, res, next) => {
  try {
    const [bookings] = await pool.query('SELECT * FROM bookings WHERE id = ? AND userId = ?', [req.params.id, req.user.id]);
    if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });

    const booking = bookings[0];
    if (['cancelled', 'refunded', 'checked_out'].includes(booking.status)) {
      return res.status(400).json({ error: `Cannot cancel a ${booking.status} booking` });
    }

    await pool.query('UPDATE bookings SET status = ?, paymentStatus = ? WHERE id = ?', ['cancelled', booking.paymentStatus === 'paid' ? 'refunded' : 'pending', req.params.id]);
    await pool.query('UPDATE rooms SET availableCount = availableCount + 1 WHERE id = ?', [booking.roomId]);

    // Unlock dates in date inventory
    const cancelDates = getDateRange(booking.checkIn, booking.checkOut);
    if (cancelDates.length > 0) {
      await pool.query(
        `UPDATE room_date_inventory SET status = 'available', bookingId = NULL, lockedBy = NULL, lockExpiry = NULL
         WHERE roomId = ? AND DATE_FORMAT(inventoryDate, '%Y-%m-%d') IN (${cancelDates.map(() => '?').join(',')}) AND bookingId = ?`,
        [booking.roomId, ...cancelDates, req.params.id]
      );
    }

    // Release inventory unit
    if (booking.inventoryId) {
      await pool.query('UPDATE room_inventory SET status = ?, currentBookingId = NULL, currentGuestId = NULL WHERE id = ?',
        ['available', booking.inventoryId]);
    }

    await pool.query('INSERT INTO notifications (id, userId, type, title, message) VALUES (?, ?, ?, ?, ?)', [
      uuidv4(), req.user.id, 'booking', 'Booking Cancelled', `Your booking #${booking.bookingNumber} has been cancelled.`
    ]);

    // Notify hotel owner
    try {
      const [hotel] = await pool.query('SELECT ownerId, name as hotelName FROM hotels WHERE id = ?', [booking.hotelId]);
      if (hotel.length > 0 && hotel[0].ownerId) {
        await pool.query(
          'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
          [uuidv4(), hotel[0].ownerId, 'booking', 'Booking Cancelled', `A booking at ${hotel[0].hotelName} (#${booking.bookingNumber}) has been cancelled.`, JSON.stringify({ bookingId: booking.id })]
        );
      }
    } catch {}

    res.json({ message: 'Booking cancelled successfully' });
  } catch (err) { next(err); }
});

// POST /bookings/:id/check-in
router.post('/:id/check-in', authenticate, async (req, res, next) => {
  try {
    const [bookings] = await pool.query('SELECT * FROM bookings WHERE id = ?', [req.params.id]);
    if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });

    const booking = bookings[0];
    if (!['confirmed', 'pending'].includes(booking.status)) {
      return res.status(400).json({ error: `Cannot check in a ${booking.status} booking` });
    }

    await pool.query('UPDATE bookings SET status = ?, actualCheckIn = NOW() WHERE id = ?', ['checked_in', req.params.id]);
    if (booking.inventoryId) {
      await pool.query('UPDATE room_inventory SET status = ? WHERE id = ?', ['checked_in', booking.inventoryId]);
    }

    // Notify hotel owner
    try {
      const [hotel] = await pool.query('SELECT ownerId, name as hotelName FROM hotels WHERE id = ?', [booking.hotelId]);
      if (hotel.length > 0 && hotel[0].ownerId) {
        await pool.query(
          'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
          [uuidv4(), hotel[0].ownerId, 'booking', 'Guest Checked In', `A guest has checked in at ${hotel[0].hotelName}.`, JSON.stringify({ bookingId: booking.id })]
        );
      }
    } catch {}

    res.json({ message: 'Checked in successfully' });
  } catch (err) { next(err); }
});

// POST /bookings/:id/check-out
router.post('/:id/check-out', authenticate, async (req, res, next) => {
  try {
    const [bookings] = await pool.query('SELECT * FROM bookings WHERE id = ?', [req.params.id]);
    if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });

    const booking = bookings[0];
    if (booking.status !== 'checked_in') {
      return res.status(400).json({ error: `Cannot check out a ${booking.status} booking` });
    }

    await pool.query('UPDATE bookings SET status = ?, actualCheckOut = NOW() WHERE id = ?', ['checked_out', req.params.id]);

    if (booking.inventoryId) {
      await pool.query('UPDATE room_inventory SET status = ?, currentBookingId = NULL, currentGuestId = NULL WHERE id = ?',
        ['available', booking.inventoryId]);
    }

    await pool.query('UPDATE rooms SET availableCount = availableCount + 1 WHERE id = ?', [booking.roomId]);

    // Update date inventory to checked_out (released for new bookings)
    const dates = getDateRange(booking.checkIn, booking.checkOut);
    if (dates.length > 0) {
      await pool.query(
        `UPDATE room_date_inventory SET status = 'available', bookingId = NULL, lockedBy = NULL, lockExpiry = NULL
         WHERE roomId = ? AND DATE_FORMAT(inventoryDate, '%Y-%m-%d') IN (${dates.map(() => '?').join(',')}) AND bookingId = ?`,
        [booking.roomId, ...dates, req.params.id]
      );
    }

    // Create housekeeping task
    try {
      await pool.query(
        'INSERT INTO housekeeping (id, hotelId, roomId, status, type, priority, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), booking.hotelId, booking.roomId, 'pending', 'checkout_clean', 'high', `Guest checked out from booking #${booking.bookingNumber}`]
      );
    } catch {}

    await pool.query('INSERT INTO notifications (id, userId, type, title, message) VALUES (?, ?, ?, ?, ?)', [
      uuidv4(), booking.userId, 'booking', 'Checked Out', `You have been checked out from booking #${booking.bookingNumber}. Thank you for staying with us!`
    ]);

    // Notify hotel owner
    try {
      const [hotel] = await pool.query('SELECT ownerId, name as hotelName FROM hotels WHERE id = ?', [booking.hotelId]);
      if (hotel.length > 0 && hotel[0].ownerId) {
        await pool.query(
          'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
          [uuidv4(), hotel[0].ownerId, 'booking', 'Guest Checked Out', `A guest has checked out from ${hotel[0].hotelName}.`, JSON.stringify({ bookingId: booking.id })]
        );
      }
    } catch {}

    res.json({ message: 'Checked out successfully' });
  } catch (err) { next(err); }
});

// GET /bookings/:id/invoice
router.get('/:id/invoice', authenticate, async (req, res, next) => {
  try {
    const [bookings] = await pool.query(
      `SELECT b.*, h.name as hotelName, h.address as hotelAddress, r.name as roomName FROM bookings b LEFT JOIN hotels h ON b.hotelId = h.id LEFT JOIN rooms r ON b.roomId = r.id WHERE b.id = ? AND b.userId = ?`,
      [req.params.id, req.user.id]
    );
    if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });

    const b = bookings[0];
    const invoice = {
      invoiceNumber: `INV-${b.bookingNumber}`,
      bookingNumber: b.bookingNumber,
      hotel: b.hotelName,
      room: b.roomName,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      nights: b.nights,
      pricePerNight: (b.totalPrice / b.nights).toFixed(2),
      subtotal: b.totalPrice.toFixed(2),
      taxes: b.taxes.toFixed(2),
      discount: b.discount.toFixed(2),
      total: (b.totalPrice + b.taxes - b.discount).toFixed(2),
      status: b.paymentStatus,
      date: b.createdAt,
    };

    res.json({ invoice });
  } catch (err) { next(err); }
});

// GET /bookings/admin/all - Admin views all bookings (for monitoring)
router.get('/admin/all', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, paymentStatus } = req.query;
    const offset = (page - 1) * limit;
    let where = '1=1';
    let params = [];

    if (status) { where += ' AND b.status = ?'; params.push(status); }
    if (paymentStatus) { where += ' AND b.paymentStatus = ?'; params.push(paymentStatus); }

    const [bookings] = await pool.query(
      `SELECT b.*, u.name as userName, u.email as userEmail, u.phone as userPhone,
              h.name as hotelName, h.ownerId, owner.name as ownerName, owner.phone as ownerPhone
       FROM bookings b
       INNER JOIN users u ON b.userId = u.id
       INNER JOIN hotels h ON b.hotelId = h.id
       LEFT JOIN users owner ON h.ownerId = owner.id
       WHERE ${where}
       ORDER BY b.createdAt DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );

    for (const b of bookings) {
      if (b.guests && typeof b.guests === 'string') {
        try { b.guests = JSON.parse(b.guests); } catch { b.guests = {}; }
      }
      b.hasOwner = b.ownerId !== null;
    }

    const [count] = await pool.query('SELECT COUNT(*) as total FROM bookings b WHERE ' + where, params);
    res.json({ bookings, total: count[0].total });
  } catch (err) { next(err); }
});

module.exports = router;
