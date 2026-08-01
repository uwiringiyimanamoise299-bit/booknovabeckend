const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

// POST /reviews
router.post('/', authenticate, async (req, res, next) => {
  try {
    const { hotelId, bookingId, rating, title, comment, pros, cons } = req.body;
    if (!hotelId || !rating) return res.status(400).json({ error: 'hotelId and rating are required' });

    const id = uuidv4();
    await pool.query(
      'INSERT INTO reviews (id, userId, hotelId, bookingId, rating, title, comment, pros, cons, isVerified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, req.user.id, hotelId, bookingId || null, rating, title || null, comment || null, pros || null, cons || null, !!bookingId]
    );

    // Update hotel rating
    const [avg] = await pool.query('SELECT AVG(rating) as avgRating, COUNT(*) as count FROM reviews WHERE hotelId = ?', [hotelId]);
    await pool.query('UPDATE hotels SET rating = ?, reviewCount = ? WHERE id = ?', [Math.round(avg[0].avgRating * 10) / 10, avg[0].count, hotelId]);

    const [review] = await pool.query('SELECT r.*, u.name as userName, u.avatar as userAvatar FROM reviews r LEFT JOIN users u ON r.userId = u.id WHERE r.id = ?', [id]);
    res.status(201).json({ review: review[0] });
  } catch (err) { next(err); }
});

// GET /reviews/my - Current user's reviews
router.get('/my', authenticate, async (req, res, next) => {
  try {
    const [reviews] = await pool.query(
      `SELECT r.*, h.name as hotelName, h.coverImage as hotelImage, h.city as hotelCity
       FROM reviews r
       INNER JOIN hotels h ON r.hotelId = h.id
       WHERE r.userId = ?
       ORDER BY r.createdAt DESC`,
      [req.user.id]
    );
    res.json({ reviews });
  } catch (err) { next(err); }
});

// POST /reviews/:id/helpful
router.post('/:id/helpful', authenticate, async (req, res, next) => {
  try {
    await pool.query('UPDATE reviews SET helpfulCount = helpfulCount + 1 WHERE id = ?', [req.params.id]);
    res.json({ message: 'Marked as helpful' });
  } catch (err) { next(err); }
});

// GET /reviews/owner - Get all reviews for owner's hotels
router.get('/owner', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { limit = 50 } = req.query;
    const [reviews] = await pool.query(
      `SELECT r.*, u.name as userName, u.avatar as userAvatar, h.name as hotelName, h.coverImage as hotelImage
       FROM reviews r
       INNER JOIN hotels h ON r.hotelId = h.id
       LEFT JOIN users u ON r.userId = u.id
       WHERE h.ownerId = ?
       ORDER BY r.createdAt DESC
       LIMIT ?`,
      [req.user.id, parseInt(limit)]
    );
    res.json({ reviews });
  } catch (err) { next(err); }
});

// POST /reviews/:id/reply
router.post('/:id/reply', authenticate, async (req, res, next) => {
  try {
    const { reply } = req.body;
    if (!reply) return res.status(400).json({ error: 'Reply is required' });

    // Verify the user owns the hotel this review is for, or is admin
    const [reviews] = await pool.query(
      'SELECT r.*, h.ownerId FROM reviews r INNER JOIN hotels h ON r.hotelId = h.id WHERE r.id = ?',
      [req.params.id]
    );
    if (reviews.length === 0) return res.status(404).json({ error: 'Review not found' });
    if (reviews[0].ownerId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not authorized to reply to this review' });
    }

    await pool.query('UPDATE reviews SET ownerReply = ?, ownerReplyDate = NOW() WHERE id = ?', [reply, req.params.id]);
    res.json({ message: 'Reply added' });
  } catch (err) { next(err); }
});

module.exports = router;
