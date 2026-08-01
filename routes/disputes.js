const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.post('/', authenticate, async (req, res, next) => {
  try {
    const { bookingId, hotelId, reason, description, evidence } = req.body;
    if (!bookingId || !reason) return res.status(400).json({ error: 'bookingId and reason are required' });

    const [bookings] = await pool.query('SELECT * FROM bookings WHERE id = ? AND userId = ?', [bookingId, req.user.id]);
    if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });

    const id = uuidv4();
    await pool.query(
      `INSERT INTO disputes (id, userId, bookingId, hotelId, subject, description, reason, evidence, status, priority)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', 'medium')`,
      [id, req.user.id, bookingId, hotelId || bookings[0].hotelId, reason.replace(/_/g, ' '), description || null,
       reason, evidence ? JSON.stringify(evidence) : null]
    );

    const [admins] = await pool.query('SELECT id FROM users WHERE role = ?', ['admin']);
    for (const admin of admins) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), admin.id, 'dispute', 'New Dispute Filed',
         `A customer has filed a dispute for booking #${bookings[0].bookingNumber}. Reason: ${reason.replace(/_/g, ' ')}.`,
         JSON.stringify({ disputeId: id, bookingId }), 'in_app']
      );
    }

    const [hotel] = await pool.query('SELECT ownerId FROM hotels WHERE id = ?', [hotelId || bookings[0].hotelId]);
    if (hotel.length > 0 && hotel[0].ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), hotel[0].ownerId, 'dispute', 'Dispute Filed Against Your Hotel',
         `A dispute has been filed against your hotel for booking #${bookings[0].bookingNumber}.`,
         JSON.stringify({ disputeId: id, bookingId }), 'in_app']
      );
    }

    res.status(201).json({ message: 'Dispute filed', disputeId: id });
  } catch (err) { next(err); }
});

router.get('/my', authenticate, async (req, res, next) => {
  try {
    const [disputes] = await pool.query(
      `SELECT d.*, h.name as hotelName, b.bookingNumber
       FROM disputes d
       LEFT JOIN hotels h ON d.hotelId = h.id
       LEFT JOIN bookings b ON d.bookingId = b.id
       WHERE d.userId = ? ORDER BY d.createdAt DESC`, [req.user.id]
    );
    for (const d of disputes) {
      if (d.evidence && typeof d.evidence === 'string') { try { d.evidence = JSON.parse(d.evidence); } catch { d.evidence = []; } }
    }
    res.json({ disputes });
  } catch (err) { next(err); }
});

router.get('/admin', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status } = req.query;
    let where = '1=1';
    let params = [];
    if (status) { where = 'd.status = ?'; params.push(status); }

    const [disputes] = await pool.query(
      `SELECT d.*, u.name as userName, u.email as userEmail,
              h.name as hotelName, b.bookingNumber
       FROM disputes d
       LEFT JOIN users u ON d.userId = u.id
       LEFT JOIN hotels h ON d.hotelId = h.id
       LEFT JOIN bookings b ON d.bookingId = b.id
       WHERE ${where} ORDER BY d.createdAt DESC`, params
    );
    for (const d of disputes) {
      if (d.evidence && typeof d.evidence === 'string') { try { d.evidence = JSON.parse(d.evidence); } catch { d.evidence = []; } }
    }
    res.json({ disputes });
  } catch (err) { next(err); }
});

router.post('/admin/:id/resolve', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { resolution, refundAmount, action } = req.body;
    const [disputes] = await pool.query('SELECT * FROM disputes WHERE id = ?', [req.params.id]);
    if (disputes.length === 0) return res.status(404).json({ error: 'Dispute not found' });

    const dispute = disputes[0];
    const refundAmt = parseFloat(refundAmount) || 0;

    await pool.query(
      'UPDATE disputes SET status = ?, resolution = ?, refundAmount = ?, resolvedBy = ?, resolvedAt = NOW() WHERE id = ?',
      ['resolved', resolution || null, refundAmt, req.user.id, req.params.id]
    );

    if (action === 'refund' && refundAmt > 0) {
      const [escrows] = await pool.query('SELECT * FROM escrow WHERE bookingId = ? AND status = held', [dispute.bookingId]);
      if (escrows.length > 0) {
        await pool.query('UPDATE escrow SET status = ? WHERE id = ?', ['refunded', escrows[0].id]);
        await pool.query('UPDATE bookings SET escrowStatus = ? WHERE id = ?', ['refunded', dispute.bookingId]);

        await pool.query(
          'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [uuidv4(), dispute.userId, 'refund', 'Refund Processed',
           `A refund of ${refundAmt} has been processed for your dispute.`,
           JSON.stringify({ disputeId: req.params.id, amount: refundAmt }), 'in_app']
        );
      }
    } else if (action === 'release') {
      const [escrows] = await pool.query('SELECT * FROM escrow WHERE bookingId = ? AND status = held', [dispute.bookingId]);
      if (escrows.length > 0) {
        const escrow = escrows[0];
        await pool.query('UPDATE escrow SET status = ?, releasedAt = NOW() WHERE id = ?', ['released', escrow.id]);
        await pool.query('UPDATE bookings SET escrowStatus = ? WHERE id = ?', ['released', dispute.bookingId]);

        const [hotel] = await pool.query('SELECT ownerId FROM hotels WHERE id = ?', [escrow.hotelId]);
        if (hotel.length > 0 && hotel[0].ownerId) {
          let [ownerWallet] = await pool.query('SELECT id FROM wallets WHERE userId = ?', [hotel[0].ownerId]);
          if (ownerWallet.length === 0) {
            const wId = uuidv4();
            await pool.query('INSERT INTO wallets (id, userId, balance, currency) VALUES (?, ?, ?, ?)', [wId, hotel[0].ownerId, 0, 'USD']);
            ownerWallet = [{ id: wId }];
          }
          await pool.query('UPDATE wallets SET balance = balance + ?, releasedBalance = releasedBalance + ? WHERE id = ?', [escrow.ownerAmount, escrow.ownerAmount, ownerWallet[0].id]);
          await pool.query('INSERT INTO wallet_transactions (id, walletId, type, amount, description) VALUES (?, ?, ?, ?, ?)', [uuidv4(), ownerWallet[0].id, 'credit', escrow.ownerAmount, 'Escrow release after dispute resolution']);
        }
      }
    }

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuidv4(), dispute.userId, 'dispute_resolved', 'Dispute Resolved',
       `Your dispute has been resolved. ${resolution || ''}`,
       JSON.stringify({ disputeId: req.params.id }), 'in_app']
    );

    res.json({ message: 'Dispute resolved' });
  } catch (err) { next(err); }
});

module.exports = router;
