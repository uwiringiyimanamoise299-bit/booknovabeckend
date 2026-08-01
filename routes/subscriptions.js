const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

const ADMIN_MOMO_NUMBERS = {
  airtel_money: { number: '+250795552517', operator: 'Airtel Money', name: 'Uwiringiyimana Moise' },
  mtn_momo: { number: '07334359071', operator: 'MTN Mobile Money', name: 'Uwiringiyimana Moise' },
};

const COMMISSION_TIERS = [
  { minRooms: 0, maxRooms: 100, name: 'Free', price: 0, label: '0 FRW/month', color: 'bg-green-100 text-green-700' },
  { minRooms: 101, maxRooms: 500, name: 'Standard', price: 60000, label: '60,000 FRW/month', color: 'bg-blue-100 text-blue-700' },
  { minRooms: 501, maxRooms: Infinity, name: 'Premium', price: 100000, label: '100,000 FRW/month', color: 'bg-amber-100 text-amber-700' },
];

function getTierByRoomCount(totalRooms) {
  const num = Number(totalRooms) || 0;
  for (const tier of COMMISSION_TIERS) {
    if (num >= tier.minRooms && num <= tier.maxRooms) return tier;
  }
  return COMMISSION_TIERS[0];
}

router.get('/plans', async (req, res, next) => {
  try {
    const [plans] = await pool.query(
      'SELECT * FROM subscription_plans WHERE isActive = TRUE ORDER BY price ASC'
    );
    for (const p of plans) {
      if (p.features && typeof p.features === 'string') {
        try { p.features = JSON.parse(p.features); } catch { p.features = []; }
      }
    }
    res.json({ plans });
  } catch (err) { next(err); }
});

router.get('/admin', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status } = req.query;
    let where = '1=1';
    let params = [];
    if (status) { where += ' AND s.status = ?'; params.push(status); }

    const [subscriptions] = await pool.query(
      `SELECT s.*, h.name as hotelName, h.coverImage as hotelImage, h.totalRooms
       FROM subscriptions s
       LEFT JOIN hotels h ON s.hotelId = h.id
       WHERE ${where} ORDER BY s.startDate DESC`, params
    );

    const [revenue] = await pool.query(
      `SELECT COALESCE(SUM(monthlyPrice), 0) as totalMRR
       FROM subscriptions WHERE status = 'active'`
    );

    const [planCounts] = await pool.query(
      `SELECT plan, COUNT(*) as count FROM subscriptions WHERE status = 'active' GROUP BY plan`
    );
    const counts = {};
    planCounts.forEach(c => { counts[c.plan] = c.count; });

    const [tierCounts] = await pool.query(`
      SELECT
        CASE
          WHEN h.totalRooms IS NULL OR h.totalRooms <= 100 THEN 'Free'
          WHEN h.totalRooms <= 500 THEN 'Standard'
          ELSE 'Premium'
        END as tier,
        COUNT(*) as count
      FROM subscriptions s
      JOIN hotels h ON s.hotelId = h.id
      WHERE s.status = 'active'
      GROUP BY tier
    `);
    const tierStats = {};
    tierCounts.forEach(c => { tierStats[c.tier] = c.count; });

    res.json({ subscriptions, totalMRR: revenue[0].totalMRR, planCounts: counts, tierStats });
  } catch (err) { next(err); }
});

router.get('/admin/tiers', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    res.json({ tiers: COMMISSION_TIERS });
  } catch (err) { next(err); }
});

router.post('/admin/assign', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { hotelId } = req.body;
    if (!hotelId) return res.status(400).json({ error: 'hotelId is required' });

    const [hotel] = await pool.query('SELECT id, name, ownerId, totalRooms FROM hotels WHERE id = ?', [hotelId]);
    if (hotel.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    const hotelData = hotel[0];
    const tier = getTierByRoomCount(hotelData.totalRooms);
    const tierName = tier.name;
    const tierPrice = tier.price;

    const [existing] = await pool.query(
      'SELECT * FROM subscriptions WHERE hotelId = ? AND status = "active"', [hotelId]
    );
    if (existing.length > 0) {
      await pool.query(
        'UPDATE subscriptions SET plan = ?, monthlyPrice = ?, updatedAt = NOW() WHERE id = ?',
        [tierName, tierPrice, existing[0].id]
      );
    } else {
      const id = uuidv4();
      const nextBilling = new Date();
      nextBilling.setMonth(nextBilling.getMonth() + 1);
      await pool.query(
        'INSERT INTO subscriptions (id, hotelId, userId, plan, monthlyPrice, nextBillingDate, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, hotelId, hotelData.ownerId, tierName, tierPrice, nextBilling, 'active']
      );
    }

    if (hotelData.ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
        [uuidv4(), hotelData.ownerId, 'subscription', 'Commission Tier Assigned',
         `Your hotel "${hotelData.name}" has been assigned the "${tierName}" tier (${tierPrice === 0 ? 'Free' : tierPrice.toLocaleString() + ' FRW/month'}).`,
         JSON.stringify({ hotelId, tier: tierName })]
      );
    }

    res.json({ message: 'Commission tier assigned.', tier: tierName, price: tierPrice });
  } catch (err) { next(err); }
});

router.get('/admin/plans', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [plans] = await pool.query('SELECT * FROM subscription_plans ORDER BY price ASC');
    for (const p of plans) {
      if (p.features && typeof p.features === 'string') {
        try { p.features = JSON.parse(p.features); } catch { p.features = []; }
      }
    }
    res.json({ plans });
  } catch (err) { next(err); }
});

router.get('/admin/all-hotels', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [hotels] = await pool.query(
      `SELECT h.id, h.name, h.city, h.country, h.status, h.coverImage, h.totalRooms, u.name as ownerName,
              s.plan, s.status as subStatus, s.monthlyPrice
       FROM hotels h
       LEFT JOIN users u ON h.ownerId = u.id
       LEFT JOIN subscriptions s ON h.id = s.hotelId
       ORDER BY h.name ASC`
    );
    const enriched = hotels.map(h => {
      const tier = getTierByRoomCount(h.totalRooms);
      return { ...h, tierName: tier.name, tierPrice: tier.price, tierLabel: tier.label };
    });
    res.json({ hotels: enriched });
  } catch (err) { next(err); }
});

router.get('/admin/subscription-payments', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status } = req.query;
    let where = '1=1';
    let params = [];
    if (status) { where += ' AND p.status = ?'; params.push(status); }

    const [payments] = await pool.query(
      `SELECT p.*, h.name as hotelName, h.coverImage as hotelImage, u.name as ownerName, u.email as ownerEmail
       FROM subscription_payments p
       LEFT JOIN hotels h ON p.hotelId = h.id
       LEFT JOIN users u ON p.ownerId = u.id
       WHERE ${where}
       ORDER BY p.createdAt DESC`, params
    );

    for (const p of payments) {
      if (p.metadata && typeof p.metadata === 'string') {
        try { p.metadata = JSON.parse(p.metadata); } catch { p.metadata = {}; }
      }
    }

    res.json({ payments });
  } catch (err) { next(err); }
});

router.get('/tiers', async (req, res, next) => {
  try {
    res.json({ tiers: COMMISSION_TIERS });
  } catch (err) { next(err); }
});

router.get('/my', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [hotels] = await pool.query('SELECT id, name, totalRooms FROM hotels WHERE ownerId = ?', [req.user.id]);
    if (hotels.length === 0) return res.json({ subscription: null, hotels: [] });

    const hotelIds = hotels.map(h => h.id);
    const placeholders = hotelIds.map(() => '?').join(',');

    const [subscriptions] = await pool.query(
      `SELECT s.*, h.name as hotelName, h.coverImage as hotelImage, h.status as hotelStatus, h.id as hotelId, h.totalRooms
       FROM subscriptions s
       RIGHT JOIN hotels h ON s.hotelId = h.id
       WHERE h.ownerId = ?
       ORDER BY h.createdAt DESC`, [req.user.id]
    );

    const enriched = subscriptions.map(s => {
      const tier = getTierByRoomCount(s.totalRooms);
      return { ...s, tierName: tier.name, tierPrice: tier.price, tierLabel: tier.label };
    });

    const [pendingPayments] = await pool.query(
      `SELECT * FROM subscription_payments
       WHERE hotelId IN (${placeholders}) AND status = 'pending'
       ORDER BY createdAt DESC`, hotelIds
    );

    res.json({ subscriptions: enriched, pendingPayments, tiers: COMMISSION_TIERS });
  } catch (err) { next(err); }
});

router.post('/subscribe', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { hotelId, method } = req.body;
    if (!hotelId) return res.status(400).json({ error: 'hotelId is required' });

    const [hotel] = await pool.query('SELECT id, name, ownerId, totalRooms FROM hotels WHERE id = ? AND ownerId = ?', [hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Hotel not found or not owned by you' });

    const hotelData = hotel[0];
    const tier = getTierByRoomCount(hotelData.totalRooms);
    if (tier.price === 0) return res.status(400).json({ error: 'Your hotel is on the Free tier. No payment needed.' });

    const paymentId = uuidv4();
    const transactionId = 'SUB' + Date.now().toString(36).toUpperCase();

    await pool.query(
      `INSERT INTO subscription_payments (id, hotelId, ownerId, planId, planName, amount, method, status, transactionId)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [paymentId, hotelId, req.user.id, null, tier.name, tier.price, method || 'mtn_momo', 'pending', transactionId]
    );

    const adminNumber = ADMIN_MOMO_NUMBERS[method] || ADMIN_MOMO_NUMBERS.mtn_momo;

    res.status(201).json({
      payment: { id: paymentId, transactionId, amount: tier.price, method, status: 'pending' },
      tier: tier.name,
      adminNumber,
      message: `Send ${tier.price.toLocaleString()} FRW to ${adminNumber.name} via ${adminNumber.operator} at ${adminNumber.number}. Then submit the transaction reference.`
    });
  } catch (err) { next(err); }
});

router.post('/submit-payment', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { paymentId, transactionReference, phoneUsed } = req.body;
    if (!paymentId || !transactionReference) {
      return res.status(400).json({ error: 'paymentId and transactionReference are required' });
    }

    const [payments] = await pool.query(
      'SELECT sp.*, h.name as hotelName FROM subscription_payments sp LEFT JOIN hotels h ON sp.hotelId = h.id WHERE sp.id = ? AND sp.ownerId = ?',
      [paymentId, req.user.id]
    );
    if (payments.length === 0) return res.status(404).json({ error: 'Payment not found' });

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
      'UPDATE subscription_payments SET metadata = ?, transactionId = ?, status = ? WHERE id = ?',
      [JSON.stringify(metadata), transactionReference, 'submitted', payment.id]
    );

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), req.user.id, 'subscription', 'Payment Proof Submitted',
       `Your subscription payment reference ${transactionReference} has been submitted. Waiting for admin confirmation.`,
       JSON.stringify({ paymentId: payment.id, hotelId: payment.hotelId })]
    );

    const [admins] = await pool.query('SELECT id FROM users WHERE role = ?', ['admin']);
    for (const admin of admins) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
        [uuidv4(), admin.id, 'subscription', 'New Subscription Payment Pending',
         `Hotel "${payment.hotelName}" has submitted subscription payment proof. Review and confirm.`,
         JSON.stringify({ paymentId: payment.id, hotelId: payment.hotelId, ownerId: req.user.id })]
      );
    }

    res.json({ message: 'Payment proof submitted. Waiting for admin confirmation.', paymentId: payment.id });
  } catch (err) { next(err); }
});

router.post('/admin/confirm-payment/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [payments] = await pool.query('SELECT * FROM subscription_payments WHERE id = ?', [req.params.id]);
    if (payments.length === 0) return res.status(404).json({ error: 'Payment not found' });

    const payment = payments[0];
    if (payment.status !== 'submitted') {
      return res.status(400).json({ error: `Payment already ${payment.status}` });
    }

    await pool.query('UPDATE subscription_payments SET status = ? WHERE id = ?', ['completed', payment.id]);

    const existingSub = await pool.query(
      'SELECT * FROM subscriptions WHERE hotelId = ?', [payment.hotelId]
    );

    const nextBilling = new Date();
    nextBilling.setMonth(nextBilling.getMonth() + 1);

    if (existingSub[0].length > 0) {
      await pool.query(
        'UPDATE subscriptions SET plan = ?, monthlyPrice = ?, status = ?, nextBillingDate = ?, updatedAt = NOW() WHERE hotelId = ?',
        [payment.planName, payment.amount, 'active', nextBilling, payment.hotelId]
      );
    } else {
      const subId = uuidv4();
      await pool.query(
        'INSERT INTO subscriptions (id, hotelId, userId, plan, monthlyPrice, status, startDate, nextBillingDate) VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)',
        [subId, payment.hotelId, payment.ownerId, payment.planName, payment.amount, 'active', nextBilling]
      );
    }

    await pool.query('UPDATE hotels SET status = ? WHERE id = ?', ['active', payment.hotelId]);

    const [hotel] = await pool.query('SELECT name FROM hotels WHERE id = ?', [payment.hotelId]);
    const hotelName = hotel.length > 0 ? hotel[0].name : 'Your hotel';

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), payment.ownerId, 'subscription', 'Subscription Payment Confirmed',
       `Your subscription payment for "${hotelName}" has been confirmed. Your hotel is now active!`,
       JSON.stringify({ paymentId: payment.id, hotelId: payment.hotelId })]
    );

    res.json({ message: 'Subscription payment confirmed. Hotel is now active.' });
  } catch (err) { next(err); }
});

router.post('/admin/reject-payment/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { reason } = req.body;
    const [payments] = await pool.query('SELECT * FROM subscription_payments WHERE id = ?', [req.params.id]);
    if (payments.length === 0) return res.status(404).json({ error: 'Payment not found' });

    const payment = payments[0];
    if (payment.status !== 'submitted') {
      return res.status(400).json({ error: `Payment already ${payment.status}` });
    }

    const metadata = payment.metadata ? (typeof payment.metadata === 'string' ? JSON.parse(payment.metadata) : payment.metadata) : {};
    metadata.rejectReason = reason || 'Payment rejected';
    metadata.rejectedAt = new Date().toISOString();

    await pool.query(
      'UPDATE subscription_payments SET status = ?, metadata = ? WHERE id = ?',
      ['failed', JSON.stringify(metadata), payment.id]
    );

    const [hotel] = await pool.query('SELECT name FROM hotels WHERE id = ?', [payment.hotelId]);
    const hotelName = hotel.length > 0 ? hotel[0].name : 'Your hotel';

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), payment.ownerId, 'subscription', 'Subscription Payment Rejected',
       `Your subscription payment for "${hotelName}" was rejected${reason ? ': ' + reason : ''}. Please resubmit or contact support.`,
       JSON.stringify({ paymentId: payment.id, hotelId: payment.hotelId })]
    );

    res.json({ message: 'Payment rejected. Owner notified.' });
  } catch (err) { next(err); }
});

router.post('/admin/toggle-hotel-status/:hotelId', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { action } = req.body; // 'disable' or 'enable'
    if (!action || !['disable', 'enable'].includes(action)) {
      return res.status(400).json({ error: 'action must be "disable" or "enable"' });
    }

    const [hotels] = await pool.query('SELECT id, name, ownerId, status FROM hotels WHERE id = ?', [req.params.hotelId]);
    if (hotels.length === 0) return res.status(404).json({ error: 'Hotel not found' });

    const hotel = hotels[0];
    const newStatus = action === 'disable' ? 'suspended' : 'active';

    await pool.query('UPDATE hotels SET status = ? WHERE id = ?', [newStatus, hotel.id]);

    if (hotel.ownerId) {
      const verb = action === 'disable' ? 'disabled' : 'enabled';
      const reason = action === 'disable'
        ? 'Your hotel has been disabled due to non-payment of subscription fees. Please contact admin to resolve.'
        : 'Your hotel has been re-enabled. You can now receive bookings again.';

      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
        [uuidv4(), hotel.ownerId, 'subscription', `Hotel ${verb.charAt(0).toUpperCase() + verb.slice(1)}`,
         reason,
         JSON.stringify({ hotelId: hotel.id, status: newStatus })]
      );
    }

    res.json({ message: `Hotel ${action === 'disable' ? 'disabled' : 'enabled'} successfully`, status: newStatus });
  } catch (err) { next(err); }
});

router.get('/admin/hotel-status/:hotelId', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [hotels] = await pool.query(
      `SELECT h.id, h.name, h.status, h.ownerId, h.coverImage,
              u.name as ownerName, u.email as ownerEmail, u.phone as ownerPhone,
              s.plan, s.monthlyPrice, s.status as subStatus, s.startDate, s.nextBillingDate
       FROM hotels h
       LEFT JOIN users u ON h.ownerId = u.id
       LEFT JOIN subscriptions s ON h.id = s.hotelId
       WHERE h.id = ?`,
      [req.params.hotelId]
    );
    if (hotels.length === 0) return res.status(404).json({ error: 'Hotel not found' });
    res.json({ hotel: hotels[0] });
  } catch (err) { next(err); }
});

module.exports = router;
