const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

const ADMIN_MOMO_NUMBERS = {
  airtel_money: { number: '+250795552517', operator: 'Airtel Money', name: 'Uwiringiyimana Moise' },
  mtn_momo: { number: '07334359071', operator: 'MTN Mobile Money', name: 'Uwiringiyimana Moise' },
};

const PAYMENT_APPROVED_STATUS = {
  completed: { label: 'Accepted', color: 'green' },
  pending: { label: 'Pending', color: 'amber' },
  failed: { label: 'Rejected', color: 'red' },
};

// POST /payments/initiate - Create payment record (no auto-confirm, awaits admin verification)
router.post('/initiate', authenticate, async (req, res, next) => {
  try {
    const { bookingId, method, amount } = req.body;
    if (!bookingId || !method) return res.status(400).json({ error: 'bookingId and method are required' });

    const [bookings] = await pool.query('SELECT * FROM bookings WHERE id = ? AND userId = ?', [bookingId, req.user.id]);
    if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });

    const paymentAmount = amount || bookings[0].totalPrice + bookings[0].taxes;
    const id = uuidv4();
    const transactionId = 'TXN' + Date.now().toString(36).toUpperCase();

    await pool.query(
      'INSERT INTO payments (id, bookingId, userId, amount, method, status, transactionId) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, bookingId, req.user.id, paymentAmount, method, 'pending', transactionId]
    );

    const adminNumber = ADMIN_MOMO_NUMBERS[method];

    res.status(201).json({
      payment: { id, transactionId, amount: paymentAmount, method, status: 'pending' },
      adminNumber,
      message: `Send ${paymentAmount} RWF to ${adminNumber.name} via ${adminNumber.operator} at ${adminNumber.number}. Then submit the transaction reference below.`
    });
  } catch (err) { next(err); }
});

// POST /payments/submit-proof - Customer submits payment proof after paying admin
router.post('/submit-proof', authenticate, async (req, res, next) => {
  try {
    const { bookingId, transactionReference, phoneUsed } = req.body;
    if (!bookingId || !transactionReference) {
      return res.status(400).json({ error: 'bookingId and transactionReference are required' });
    }

    const [payments] = await pool.query(
      'SELECT * FROM payments WHERE bookingId = ? AND userId = ? ORDER BY createdAt DESC LIMIT 1',
      [bookingId, req.user.id]
    );
    if (payments.length === 0) return res.status(404).json({ error: 'No payment found for this booking' });

    const payment = payments[0];
    if (payment.status !== 'pending') {
      return res.status(400).json({ error: `Payment already ${payment.status}` });
    }

    const metadata = {
      transactionReference,
      phoneUsed: phoneUsed || '',
      submittedAt: new Date().toISOString(),
    };

    await pool.query(
      'UPDATE payments SET metadata = ?, transactionId = ? WHERE id = ?',
      [JSON.stringify(metadata), transactionReference, payment.id]
    );

    await pool.query(
      'UPDATE bookings SET paymentStatus = ? WHERE id = ?',
      ['pending', bookingId]
    );

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), req.user.id, 'payment', 'Payment Proof Submitted',
        `Your payment reference ${transactionReference} has been submitted. Waiting for admin confirmation.`,
        JSON.stringify({ bookingId, paymentId: payment.id })]
    );

    // Notify all admins
    const [admins] = await pool.query('SELECT id FROM users WHERE role = ?', ['admin']);
    for (const admin of admins) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
        [uuidv4(), admin.id, 'payment', 'New Payment Pending Confirmation',
          `A customer has submitted payment proof. Review and confirm the payment.`,
          JSON.stringify({ bookingId, paymentId: payment.id, userId: req.user.id })]
      );
    }

    res.json({ message: 'Payment proof submitted. Waiting for admin confirmation.', paymentId: payment.id });
  } catch (err) { next(err); }
});

// GET /payments/admin/pending - Admin views all pending payments
router.get('/admin/pending', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [payments] = await pool.query(
      `SELECT p.*, b.bookingNumber, b.totalPrice, b.taxes, b.nights, b.checkIn, b.checkOut,
              b.guests, b.specialRequests, b.status as bookingStatus, b.paymentStatus,
              u.name as userName, u.email as userEmail, u.phone as userPhone,
              h.name as hotelName, h.city as hotelCity, h.country as hotelCountry, h.ownerId, h.id as hotelId,
              h.phone as hotelPhone, h.email as hotelEmail,
              owner.name as ownerName, owner.phone as ownerPhone, owner.email as ownerEmail,
              r.name as roomName, r.type as roomType, r.bedType, r.price as roomPrice
       FROM payments p
       INNER JOIN bookings b ON p.bookingId = b.id
       INNER JOIN users u ON p.userId = u.id
       INNER JOIN hotels h ON b.hotelId = h.id
       LEFT JOIN users owner ON h.ownerId = owner.id
       LEFT JOIN rooms r ON b.roomId = r.id
       WHERE p.status = 'pending'
       ORDER BY p.createdAt ASC`
    );

    for (const p of payments) {
      if (p.metadata && typeof p.metadata === 'string') {
        try { p.metadata = JSON.parse(p.metadata); } catch { p.metadata = {}; }
      }
      p.hasOwner = p.ownerId !== null;
    }

    res.json({ payments });
  } catch (err) { next(err); }
});

// GET /payments/admin/all - Admin views all payments
router.get('/admin/all', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const offset = (page - 1) * limit;
    let where = '1=1';
    let params = [];

    if (status) { where += ' AND p.status = ?'; params.push(status); }

    const [payments] = await pool.query(
      `SELECT p.*, b.bookingNumber, b.totalPrice, b.taxes, b.nights, b.checkIn, b.checkOut,
              b.guests, b.specialRequests, b.status as bookingStatus,
              u.name as userName, u.email as userEmail, u.phone as userPhone,
              h.name as hotelName, h.city as hotelCity, h.country as hotelCountry,
              h.phone as hotelPhone, h.email as hotelEmail,
              owner.name as ownerName, owner.phone as ownerPhone, owner.email as ownerEmail,
              r.name as roomName, r.type as roomType, r.bedType, r.price as roomPrice
       FROM payments p
       INNER JOIN bookings b ON p.bookingId = b.id
       INNER JOIN users u ON p.userId = u.id
       INNER JOIN hotels h ON b.hotelId = h.id
       LEFT JOIN users owner ON h.ownerId = owner.id
       LEFT JOIN rooms r ON b.roomId = r.id
       WHERE ${where}
       ORDER BY p.createdAt DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );

    for (const p of payments) {
      if (p.metadata && typeof p.metadata === 'string') {
        try { p.metadata = JSON.parse(p.metadata); } catch { p.metadata = {}; }
      }
      p.hasOwner = p.ownerId !== null;
    }

    const [count] = await pool.query('SELECT COUNT(*) as total FROM payments p WHERE ' + where, params);
    res.json({ payments, total: count[0].total });
  } catch (err) { next(err); }
});

// POST /payments/admin/confirm/:id - Admin confirms a payment
router.post('/admin/confirm/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [payments] = await pool.query('SELECT * FROM payments WHERE id = ?', [req.params.id]);
    if (payments.length === 0) return res.status(404).json({ error: 'Payment not found' });

    const payment = payments[0];
    if (payment.status !== 'pending') {
      return res.status(400).json({ error: `Payment already ${payment.status}` });
    }

    await pool.query('UPDATE payments SET status = ? WHERE id = ?', ['completed', payment.id]);
    await pool.query('UPDATE bookings SET status = ?, paymentStatus = ? WHERE id = ?', ['confirmed', 'paid', payment.bookingId]);

    // Credit owner wallet directly
    const [bookings] = await pool.query('SELECT * FROM bookings WHERE id = ?', [payment.bookingId]);
    if (bookings.length > 0) {
      const booking = bookings[0];
      const [settings] = await pool.query('SELECT settingValue FROM platform_settings WHERE settingKey = ?', ['commission_per_booking']);
      const commissionRate = parseFloat(settings.length > 0 ? settings[0].settingValue : '10');
      const totalAmount = parseFloat(booking.totalPrice) + parseFloat(booking.taxes || 0);
      const commissionAmount = totalAmount * (commissionRate / 100);
      const ownerAmount = totalAmount - commissionAmount;

      const [hotel] = await pool.query('SELECT ownerId FROM hotels WHERE id = ?', [booking.hotelId]);
      if (hotel.length > 0 && hotel[0].ownerId) {
        const ownerId = hotel[0].ownerId;
        let [wallet] = await pool.query('SELECT * FROM wallets WHERE userId = ?', [ownerId]);
        if (wallet.length === 0) {
          const wId = uuidv4();
          await pool.query('INSERT INTO wallets (id, userId, balance, currency) VALUES (?, ?, ?, ?)', [wId, ownerId, 0, 'USD']);
          wallet = [{ id: wId, balance: 0 }];
        }

        await pool.query(
          'UPDATE wallets SET balance = balance + ?, pendingBalance = pendingBalance + ?, releasedBalance = releasedBalance + ?, totalCommission = totalCommission + ? WHERE id = ?',
          [ownerAmount, 0, ownerAmount, commissionAmount, wallet[0].id]
        );

        await pool.query(
          'INSERT INTO wallet_transactions (id, walletId, type, amount, description) VALUES (?, ?, ?, ?, ?)',
          [uuidv4(), wallet[0].id, 'credit', ownerAmount, `Payment received for booking ${booking.bookingNumber} (${commissionRate}% commission deducted)`]
        );
      }
    }

    // Notify customer
    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), payment.userId, 'payment', 'Payment Accepted',
        `Your payment has been accepted by admin. Your booking is now confirmed!`,
        JSON.stringify({ bookingId: payment.bookingId, paymentId: payment.id })]
    );

    // Notify hotel owner
    const [hotel] = await pool.query('SELECT ownerId FROM hotels h INNER JOIN bookings b ON b.hotelId = h.id WHERE b.id = ?', [payment.bookingId]);
    if (hotel.length > 0 && hotel[0].ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
        [uuidv4(), hotel[0].ownerId, 'payment', 'Payment Accepted - Booking Confirmed',
          `Payment has been accepted. A booking is now confirmed for your hotel.`,
          JSON.stringify({ bookingId: payment.bookingId, paymentId: payment.id })]
      );
    }

    const [booking] = await pool.query(
      'SELECT b.*, h.name as hotelName, h.ownerId FROM bookings b INNER JOIN hotels h ON b.hotelId = h.id WHERE b.id = ?',
      [payment.bookingId]
    );

    res.json({ message: 'Payment accepted. Booking confirmed.', booking: booking[0], payment: { ...payment, status: 'completed' } });
  } catch (err) { next(err); }
});

// POST /payments/admin/reject/:id - Admin rejects a payment
router.post('/admin/reject/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { reason } = req.body;
    const [payments] = await pool.query('SELECT * FROM payments WHERE id = ?', [req.params.id]);
    if (payments.length === 0) return res.status(404).json({ error: 'Payment not found' });

    const payment = payments[0];
    if (payment.status !== 'pending') {
      return res.status(400).json({ error: `Payment already ${payment.status}` });
    }

    await pool.query(`UPDATE payments SET status = ?, metadata = JSON_SET(COALESCE(metadata, '{}'), '$.rejectReason', ?) WHERE id = ?`, ['failed', reason || null, payment.id]);
    await pool.query('UPDATE bookings SET paymentStatus = ? WHERE id = ?', ['failed', payment.bookingId]);

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), payment.userId, 'payment', 'Payment Rejected',
        `Your payment was rejected${reason ? ': ' + reason : '. Please contact support.'}`,
        JSON.stringify({ bookingId: payment.bookingId, paymentId: payment.id })]
    );

    // Notify hotel owner
    const [hotel] = await pool.query('SELECT ownerId FROM hotels h INNER JOIN bookings b ON b.hotelId = h.id WHERE b.id = ?', [payment.bookingId]);
    if (hotel.length > 0 && hotel[0].ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
        [uuidv4(), hotel[0].ownerId, 'payment', 'Payment Rejected - Booking Affected',
          `A customer's payment for your hotel has been rejected${reason ? ': ' + reason : ''}.`,
          JSON.stringify({ bookingId: payment.bookingId, paymentId: payment.id })]
      );
    }

    res.json({ message: 'Payment rejected.', payment: { ...payment, status: 'failed' } });
  } catch (err) { next(err); }
});

// GET /payments/verify/:transactionId
router.get('/verify/:transactionId', authenticate, async (req, res, next) => {
  try {
    const [payments] = await pool.query(
      'SELECT * FROM payments WHERE (transactionId = ? OR JSON_EXTRACT(metadata, "$.transactionReference") = ?) AND userId = ?',
      [req.params.transactionId, req.params.transactionId, req.user.id]
    );
    if (payments.length === 0) return res.status(404).json({ error: 'Transaction not found' });
    res.json({ payment: payments[0] });
  } catch (err) { next(err); }
});

// GET /payments/methods - Only mobile money methods with admin numbers
router.get('/methods', (req, res) => {
  res.json({
    methods: [
      { id: 'mtn_momo', name: 'MTN Mobile Money', icon: 'smartphone', color: '#FFCC00', adminNumber: '07334359071', recipientName: 'Uwiringiyimana Moise' },
      { id: 'airtel_money', name: 'Airtel Money', icon: 'smartphone', color: '#FF0000', adminNumber: '+250795552517', recipientName: 'Uwiringiyimana Moise' },
    ]
  });
});

// GET /payments/by-booking/:bookingId - Customer checks payment status
router.get('/by-booking/:bookingId', authenticate, async (req, res, next) => {
  try {
    const [payments] = await pool.query(
      'SELECT * FROM payments WHERE bookingId = ? AND userId = ? ORDER BY createdAt DESC LIMIT 1',
      [req.params.bookingId, req.user.id]
    );
    if (payments.length === 0) return res.status(404).json({ error: 'No payment found' });

    const payment = payments[0];
    if (payment.metadata && typeof payment.metadata === 'string') {
      try { payment.metadata = JSON.parse(payment.metadata); } catch { payment.metadata = {}; }
    }

    // Get admin numbers for the method
    const adminNumber = ADMIN_MOMO_NUMBERS[payment.method] || null;
    const statusLabel = PAYMENT_APPROVED_STATUS[payment.status] || { label: payment.status, color: 'gray' };

    res.json({ payment, adminNumber, statusLabel });
  } catch (err) { next(err); }
});

// GET /payments/my-transactions - Customer views their payment history
router.get('/my-transactions', authenticate, async (req, res, next) => {
  try {
    const [payments] = await pool.query(
      `SELECT p.*, b.bookingNumber, b.checkIn, b.checkOut, h.name as hotelName,
              r.name as roomName
       FROM payments p
       INNER JOIN bookings b ON p.bookingId = b.id
       INNER JOIN hotels h ON b.hotelId = h.id
       LEFT JOIN rooms r ON b.roomId = r.id
       WHERE p.userId = ?
       ORDER BY p.createdAt DESC`, [req.user.id]
    );

    for (const p of payments) {
      if (p.metadata && typeof p.metadata === 'string') {
        try { p.metadata = JSON.parse(p.metadata); } catch { p.metadata = {}; }
      }
      const adminInfo = ADMIN_MOMO_NUMBERS[p.method];
      p.recipientName = adminInfo ? adminInfo.name : null;
      p.recipientNumber = adminInfo ? adminInfo.number : null;
      p.statusLabel = PAYMENT_APPROVED_STATUS[p.status] || { label: p.status, color: 'gray' };
    }

    res.json({ payments });
  } catch (err) { next(err); }
});

// GET /payments/owner/history - Hotel owner views payment status for their hotels
router.get('/owner/history', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [payments] = await pool.query(
      `SELECT p.*, b.bookingNumber, b.status as bookingStatus, b.paymentStatus,
              u.name as customerName, u.email as customerEmail, u.phone as customerPhone,
              h.name as hotelName, r.name as roomName
       FROM payments p
       INNER JOIN bookings b ON p.bookingId = b.id
       INNER JOIN users u ON p.userId = u.id
       INNER JOIN hotels h ON b.hotelId = h.id
       LEFT JOIN rooms r ON b.roomId = r.id
       WHERE h.ownerId = ?
       ORDER BY p.createdAt DESC`, [req.user.id]
    );

    for (const p of payments) {
      if (p.metadata && typeof p.metadata === 'string') {
        try { p.metadata = JSON.parse(p.metadata); } catch { p.metadata = {}; }
      }
      p.statusLabel = PAYMENT_APPROVED_STATUS[p.status] || { label: p.status, color: 'gray' };
    }

    res.json({ payments });
  } catch (err) { next(err); }
});

module.exports = router;
