const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.post('/create', authenticate, async (req, res, next) => {
  try {
    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ error: 'bookingId is required' });

    const [bookings] = await pool.query(
      `SELECT b.*, h.ownerId, h.name as hotelName FROM bookings b
       INNER JOIN hotels h ON b.hotelId = h.id WHERE b.id = ?`, [bookingId]
    );
    if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });

    const [existing] = await pool.query('SELECT id FROM escrow WHERE bookingId = ?', [bookingId]);
    if (existing.length > 0) return res.status(400).json({ error: 'Escrow already exists for this booking' });

    const booking = bookings[0];
    const totalAmount = parseFloat(booking.totalPrice) + parseFloat(booking.taxes || 0);

    const [settings] = await pool.query("SELECT settingValue FROM platform_settings WHERE settingKey = 'commission_per_booking'");
    const commissionRate = settings.length > 0 ? parseFloat(settings[0].settingValue) : 10;
    const commissionAmount = totalAmount * (commissionRate / 100);
    const ownerAmount = totalAmount - commissionAmount;

    const [holdingSettings] = await pool.query("SELECT settingValue FROM platform_settings WHERE settingKey = 'escrow_holding_hours'");
    const holdingHours = holdingSettings.length > 0 ? parseInt(holdingSettings[0].settingValue) : 24;
    const releaseDate = new Date(Date.now() + holdingHours * 60 * 60 * 1000);

    const id = uuidv4();
    await pool.query(
      `INSERT INTO escrow (id, bookingId, hotelId, customerId, totalAmount, commissionRate, commissionAmount, ownerAmount, status, releaseDate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'held', ?)`,
      [id, bookingId, booking.hotelId, booking.userId, totalAmount, commissionRate, commissionAmount, ownerAmount, releaseDate]
    );

    await pool.query('UPDATE bookings SET escrowStatus = ?, releaseDate = ? WHERE id = ?', ['held', releaseDate, bookingId]);

    if (booking.ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), booking.ownerId, 'escrow', 'Funds Held in Escrow',
         `Payment of ${totalAmount} for booking #${booking.bookingNumber} is now held in escrow. Funds will be released after the holding period.`,
         JSON.stringify({ bookingId, escrowId: id }), 'in_app']
      );
    }

    res.status(201).json({ escrow: { id, totalAmount, commissionRate, commissionAmount, ownerAmount, releaseDate } });
  } catch (err) { next(err); }
});

router.get('/owner', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [escrows] = await pool.query(
      `SELECT e.*, b.bookingNumber, b.checkIn, b.checkOut, b.status as bookingStatus,
              h.name as hotelName, u.name as customerName
       FROM escrow e
       INNER JOIN bookings b ON e.bookingId = b.id
       INNER JOIN hotels h ON e.hotelId = h.id
       LEFT JOIN users u ON e.customerId = u.id
       WHERE h.ownerId = ?
       ORDER BY e.createdAt DESC`, [req.user.id]
    );
    res.json({ escrows });
  } catch (err) { next(err); }
});

router.get('/admin', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status } = req.query;
    let where = '1=1';
    let params = [];
    if (status) { where = 'e.status = ?'; params.push(status); }

    const [escrows] = await pool.query(
      `SELECT e.*, b.bookingNumber, b.checkIn, b.checkOut,
              h.name as hotelName, h.ownerId, owner.name as ownerName,
              u.name as customerName, u.email as customerEmail
       FROM escrow e
       INNER JOIN bookings b ON e.bookingId = b.id
       INNER JOIN hotels h ON e.hotelId = h.id
       LEFT JOIN users owner ON h.ownerId = owner.id
       LEFT JOIN users u ON e.customerId = u.id
       WHERE ${where} ORDER BY e.createdAt DESC`, params
    );
    res.json({ escrows });
  } catch (err) { next(err); }
});

router.post('/release/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [escrows] = await pool.query('SELECT * FROM escrow WHERE id = ?', [req.params.id]);
    if (escrows.length === 0) return res.status(404).json({ error: 'Escrow not found' });

    const escrow = escrows[0];
    if (escrow.status !== 'held') return res.status(400).json({ error: `Escrow is ${escrow.status}, not held` });

    await pool.query('UPDATE escrow SET status = ?, releasedAt = NOW() WHERE id = ?', ['released', req.params.id]);
    await pool.query('UPDATE bookings SET escrowStatus = ? WHERE id = ?', ['released', escrow.bookingId]);

    const [wallet] = await pool.query('SELECT id FROM wallets WHERE userId = ?', [escrow.hotelId]);
    const [hotel] = await pool.query('SELECT ownerId FROM hotels WHERE id = ?', [escrow.hotelId]);

    if (hotel.length > 0 && hotel[0].ownerId) {
      let [ownerWallet] = await pool.query('SELECT id FROM wallets WHERE userId = ?', [hotel[0].ownerId]);
      if (ownerWallet.length === 0) {
        const wId = uuidv4();
        await pool.query('INSERT INTO wallets (id, userId, balance, currency) VALUES (?, ?, ?, ?)', [wId, hotel[0].ownerId, 0, 'USD']);
        ownerWallet = [{ id: wId }];
      }

      await pool.query(
        'UPDATE wallets SET balance = balance + ?, releasedBalance = releasedBalance + ? WHERE id = ?',
        [escrow.ownerAmount, escrow.ownerAmount, ownerWallet[0].id]
      );

      await pool.query(
        'INSERT INTO wallet_transactions (id, walletId, type, amount, description) VALUES (?, ?, ?, ?, ?)',
        [uuidv4(), ownerWallet[0].id, 'credit', escrow.ownerAmount,
         `Escrow release for booking #${escrow.bookingId} - after commission deduction of ${escrow.commissionAmount}`]
      );

      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), hotel[0].ownerId, 'payment_released', 'Payment Released!',
         `Your payment of ${escrow.ownerAmount} has been released to your wallet. Commission deducted: ${escrow.commissionAmount}.`,
         JSON.stringify({ escrowId: req.params.id, amount: escrow.ownerAmount }), 'in_app']
      );
    }

    res.json({ message: 'Escrow released', ownerAmount: escrow.ownerAmount, commission: escrow.commissionAmount });
  } catch (err) { next(err); }
});

router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const [escrows] = await pool.query(
      `SELECT e.*, b.bookingNumber, b.checkIn, b.checkOut, b.status as bookingStatus,
              h.name as hotelName, u.name as customerName
       FROM escrow e
       INNER JOIN bookings b ON e.bookingId = b.id
       INNER JOIN hotels h ON e.hotelId = h.id
       LEFT JOIN users u ON e.customerId = u.id
       WHERE e.id = ?`, [req.params.id]
    );
    if (escrows.length === 0) return res.status(404).json({ error: 'Escrow not found' });
    res.json({ escrow: escrows[0] });
  } catch (err) { next(err); }
});

module.exports = router;
