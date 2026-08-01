const express = require('express');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

const parseJson = (val) => {
  if (!val) return [];
  if (Array.isArray(val) || typeof val === 'object' && !Buffer.isBuffer(val)) return val;
  if (typeof val === 'string' || Buffer.isBuffer(val)) {
    const s = (Buffer.isBuffer(val) ? val.toString() : val).trim();
    if (!s || s === ' ') return [];
    if (s.startsWith('[') || s.startsWith('{')) { try { return JSON.parse(s); } catch { /* */ } }
    return s.split(/\s+/).filter(Boolean);
  }
  return [];
};

const parseGuests = (val) => {
  if (!val) return {};
  if (typeof val === 'object') return val;
  if (typeof val === 'string' || Buffer.isBuffer(val)) {
    const s = (Buffer.isBuffer(val) ? val.toString() : val).trim();
    if (s.startsWith('{')) { try { return JSON.parse(s); } catch { /* */ } }
  }
  return {};
};

// GET /dashboard/owner/stats
router.get('/owner/stats', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const ownerId = req.user.id;
    const [hotelCount] = await pool.query('SELECT COUNT(*) as count FROM hotels WHERE ownerId = ?', [ownerId]);
    const [totalBookings] = await pool.query('SELECT COUNT(*) as count FROM bookings b INNER JOIN hotels h ON b.hotelId = h.id WHERE h.ownerId = ?', [ownerId]);
    const [totalRevenue] = await pool.query('SELECT COALESCE(SUM(b.totalPrice), 0) as total FROM bookings b INNER JOIN hotels h ON b.hotelId = h.id WHERE h.ownerId = ? AND b.paymentStatus = "paid"', [ownerId]);
    const [totalRooms] = await pool.query('SELECT COALESCE(SUM(r.availableCount), 0) as total FROM rooms r INNER JOIN hotels h ON r.hotelId = h.id WHERE h.ownerId = ?', [ownerId]);
    const [occupiedRooms] = await pool.query('SELECT COUNT(*) as total FROM room_inventory ri INNER JOIN hotels h ON ri.hotelId = h.id WHERE h.ownerId = ? AND ri.status IN ("booked", "checked_in")', [ownerId]);
    const [avgRating] = await pool.query('SELECT COALESCE(AVG(h.rating), 0) as avg FROM hotels h WHERE h.ownerId = ?', [ownerId]);

    // Recent bookings
    const [recentBookings] = await pool.query(
      `SELECT b.*, h.name as hotelName, u.name as guestName FROM bookings b
       INNER JOIN hotels h ON b.hotelId = h.id LEFT JOIN users u ON b.userId = u.id
       WHERE h.ownerId = ? ORDER BY b.createdAt DESC LIMIT 5`, [ownerId]
    );
    for (const b of recentBookings) { b.guests = parseGuests(b.guests); }

    // Monthly revenue for chart
    const [monthlyRevenue] = await pool.query(
      `SELECT DATE_FORMAT(b.createdAt, '%Y-%m') as month, SUM(b.totalPrice) as revenue, COUNT(*) as bookings
       FROM bookings b INNER JOIN hotels h ON b.hotelId = h.id
       WHERE h.ownerId = ? AND b.paymentStatus = 'paid'
       GROUP BY month ORDER BY month DESC LIMIT 12`, [ownerId]
    );

    res.json({
      stats: {
        totalHotels: hotelCount[0].count,
        totalBookings: totalBookings[0].count,
        totalRevenue: totalRevenue[0].total,
        totalRooms: totalRooms[0].total,
        averageRating: parseFloat(avgRating[0].avg).toFixed(1),
        occupancyRate: totalRooms[0].total > 0 ? Math.round((occupiedRooms[0].total / totalRooms[0].total) * 100) : 0,
      },
      recentBookings,
      monthlyRevenue,
    });
  } catch (err) { next(err); }
});

// GET /dashboard/owner/revenue
router.get('/owner/revenue', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [revenue] = await pool.query(
      `SELECT DATE_FORMAT(b.createdAt, '%Y-%m') as month, SUM(b.totalPrice) as revenue, COUNT(*) as bookings
       FROM bookings b INNER JOIN hotels h ON b.hotelId = h.id
       WHERE h.ownerId = ? AND b.paymentStatus = 'paid'
       GROUP BY month ORDER BY month DESC LIMIT 12`, [req.user.id]
    );
    const [total] = await pool.query(
      'SELECT COALESCE(SUM(b.totalPrice), 0) as total FROM bookings b INNER JOIN hotels h ON b.hotelId = h.id WHERE h.ownerId = ? AND b.paymentStatus = "paid"',
      [req.user.id]
    );
    res.json({ revenue, totalRevenue: total[0].total });
  } catch (err) { next(err); }
});

// GET /dashboard/owner/bookings
router.get('/owner/bookings', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { page = 1, limit = 10, status } = req.query;
    const offset = (page - 1) * limit;
    let where = 'h.ownerId = ?';
    let params = [req.user.id];
    if (status) { where += ' AND b.status = ?'; params.push(status); }

    const [bookings] = await pool.query(
      `SELECT b.*, h.name as hotelName, u.name as guestName, u.email as guestEmail FROM bookings b
       INNER JOIN hotels h ON b.hotelId = h.id LEFT JOIN users u ON b.userId = u.id
       WHERE ${where} ORDER BY b.createdAt DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );
    for (const b of bookings) { b.guests = parseGuests(b.guests); }
    const [count] = await pool.query(`SELECT COUNT(*) as total FROM bookings b INNER JOIN hotels h ON b.hotelId = h.id WHERE ${where}`, params);
    res.json({ bookings, total: count[0].total });
  } catch (err) { next(err); }
});

// GET /dashboard/owner/rooms
router.get('/owner/rooms', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [rooms] = await pool.query(
      `SELECT r.*, h.name as hotelName FROM rooms r INNER JOIN hotels h ON r.hotelId = h.id WHERE h.ownerId = ? ORDER BY r.createdAt DESC`,
      [req.user.id]
    );
    for (const r of rooms) { r.amenities = parseJson(r.amenities); }
    res.json({ rooms });
  } catch (err) { next(err); }
});

// GET /dashboard/owner/customers
router.get('/owner/customers', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [customers] = await pool.query(
      `SELECT DISTINCT u.id, u.name, u.email, u.avatar, u.phone, COUNT(b.id) as bookingCount, SUM(b.totalPrice) as totalSpent
       FROM users u INNER JOIN bookings b ON u.id = b.userId INNER JOIN hotels h ON b.hotelId = h.id
       WHERE h.ownerId = ?
       GROUP BY u.id ORDER BY totalSpent DESC`, [req.user.id]
    );
    res.json({ customers });
  } catch (err) { next(err); }
});

// GET /dashboard/owner/analytics
router.get('/owner/analytics', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [bookingTrend] = await pool.query(
      `SELECT DATE_FORMAT(b.createdAt, '%Y-%m-%d') as date, COUNT(*) as count
       FROM bookings b INNER JOIN hotels h ON b.hotelId = h.id
       WHERE h.ownerId = ? AND b.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
       GROUP BY date ORDER BY date`, [req.user.id]
    );
    const [topRooms] = await pool.query(
      `SELECT r.name, COUNT(b.id) as bookingCount FROM rooms r
       INNER JOIN hotels h ON r.hotelId = h.id LEFT JOIN bookings b ON r.id = b.roomId
       WHERE h.ownerId = ? GROUP BY r.id ORDER BY bookingCount DESC LIMIT 5`, [req.user.id]
    );

    res.json({ bookingTrend, topRooms });
  } catch (err) { next(err); }
});

// ---- ADMIN ROUTES ----

// GET /dashboard/admin/stats
router.get('/admin/stats', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [userCount] = await pool.query('SELECT COUNT(*) as count FROM users');
    const [hotelCount] = await pool.query('SELECT COUNT(*) as count FROM hotels');
    const [bookingCount] = await pool.query('SELECT COUNT(*) as count FROM bookings');
    const [totalRevenue] = await pool.query('SELECT COALESCE(SUM(totalPrice), 0) as total FROM bookings WHERE paymentStatus = "paid"');
    const [todayBookings] = await pool.query('SELECT COUNT(*) as count FROM bookings WHERE DATE(createdAt) = CURDATE()');
    const [pendingDisputes] = await pool.query('SELECT COUNT(*) as count FROM disputes WHERE status = "open"');
    const [pendingPayments] = await pool.query('SELECT COUNT(*) as count FROM payments WHERE status = "pending"');

    const [recentBookings] = await pool.query(
      `SELECT b.*, h.name as hotelName, u.name as guestName FROM bookings b
       LEFT JOIN hotels h ON b.hotelId = h.id LEFT JOIN users u ON b.userId = u.id
       ORDER BY b.createdAt DESC LIMIT 10`
    );

    const [monthlyRevenue] = await pool.query(
      `SELECT DATE_FORMAT(createdAt, '%Y-%m') as month, SUM(totalPrice) as revenue
       FROM bookings WHERE paymentStatus = 'paid'
       GROUP BY month ORDER BY month DESC LIMIT 12`
    );

    res.json({
      stats: {
        totalUsers: userCount[0].count,
        totalHotels: hotelCount[0].count,
        totalBookings: bookingCount[0].count,
        totalRevenue: totalRevenue[0].total,
        todayBookings: todayBookings[0].count,
        pendingDisputes: pendingDisputes[0].count,
        pendingPayments: pendingPayments[0].count,
      },
      recentBookings,
      monthlyRevenue,
    });
  } catch (err) { next(err); }
});

// GET /dashboard/admin/bookings
router.get('/admin/bookings', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const offset = (page - 1) * limit;
    let where = '1=1';
    let params = [];
    if (status && status !== 'all') { where += ' AND b.status = ?'; params.push(status); }
    const [bookings] = await pool.query(
      `SELECT b.*, h.name as hotelName, u.name as guestName, u.avatar as guestAvatar
       FROM bookings b
       LEFT JOIN hotels h ON b.hotelId = h.id
       LEFT JOIN users u ON b.userId = u.id
       WHERE ${where}
       ORDER BY b.createdAt DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query(`SELECT COUNT(*) as total FROM bookings b WHERE ${where}`, params);
    const [stats] = await pool.query(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN DATE(createdAt) = CURDATE() THEN 1 ELSE 0 END) as today,
        SUM(CASE WHEN createdAt >= DATE_SUB(CURDATE(), INTERVAL 7 DAY) THEN 1 ELSE 0 END) as week,
        COALESCE(SUM(CASE WHEN paymentStatus = 'paid' THEN totalPrice ELSE 0 END), 0) as revenue
      FROM bookings
    `);
    res.json({ bookings, total: count[0].total, stats: stats[0] });
  } catch (err) { next(err); }
});

// GET /dashboard/admin/revenue
router.get('/admin/revenue', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [revenue] = await pool.query(
      `SELECT DATE_FORMAT(createdAt, '%Y-%m') as month, SUM(totalPrice) as revenue, COUNT(*) as bookings
       FROM bookings WHERE paymentStatus = 'paid'
       GROUP BY month ORDER BY month DESC LIMIT 12`
    );
    const [total] = await pool.query('SELECT COALESCE(SUM(totalPrice), 0) as total FROM bookings WHERE paymentStatus = "paid"');
    res.json({ revenue, totalRevenue: total[0].total });
  } catch (err) { next(err); }
});

// GET /dashboard/admin/users
router.get('/admin/users', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { page = 1, limit = 20, role } = req.query;
    const offset = (page - 1) * limit;
    let where = '1=1';
    let params = [];
    if (role) { where += ' AND role = ?'; params.push(role); }

    const [users] = await pool.query(
      `SELECT id, email, name, phone, avatar, role, isVerified, createdAt FROM users WHERE ${where} ORDER BY createdAt DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query(`SELECT COUNT(*) as total FROM users WHERE ${where}`, params);
    res.json({ users, total: count[0].total });
  } catch (err) { next(err); }
});

// GET /dashboard/admin/hotels
router.get('/admin/hotels', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    const [hotels] = await pool.query(
      'SELECT h.*, u.name as ownerName FROM hotels h LEFT JOIN users u ON h.ownerId = u.id ORDER BY h.createdAt DESC LIMIT ? OFFSET ?',
      [parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query('SELECT COUNT(*) as total FROM hotels');
    res.json({ hotels: hotels.map(h => { if (h.amenities && typeof h.amenities === 'string') h.amenities = JSON.parse(h.amenities); return h; }), total: count[0].total });
  } catch (err) { next(err); }
});

// GET /dashboard/admin/reports
router.get('/admin/reports', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [disputes] = await pool.query(
      `SELECT d.*, u.name as userName FROM disputes d LEFT JOIN users u ON d.userId = u.id ORDER BY d.createdAt DESC LIMIT 20`
    );
    res.json({ reports: disputes });
  } catch (err) { next(err); }
});

// GET /dashboard/admin/analytics
router.get('/admin/analytics', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [userCount] = await pool.query('SELECT COUNT(*) as count FROM users');
    const [hotelCount] = await pool.query('SELECT COUNT(*) as count FROM hotels');
    const [bookingCount] = await pool.query('SELECT COUNT(*) as count FROM bookings');
    const [totalRevenue] = await pool.query('SELECT COALESCE(SUM(totalPrice), 0) as total FROM bookings WHERE paymentStatus = "paid"');
    const [avgRating] = await pool.query('SELECT COALESCE(AVG(rating), 0) as avg FROM hotels WHERE rating > 0');

    const [userGrowth] = await pool.query(
      `SELECT DATE_FORMAT(createdAt, '%Y-%m') as month, COUNT(*) as users
       FROM users GROUP BY month ORDER BY month DESC LIMIT 12`
    );

    const [revenueTrend] = await pool.query(
      `SELECT DATE_FORMAT(createdAt, '%Y-%m') as month, SUM(totalPrice) as revenue
       FROM bookings WHERE paymentStatus = 'paid'
       GROUP BY month ORDER BY month DESC LIMIT 12`
    );

    const [topHotels] = await pool.query(
      `SELECT h.name, COUNT(b.id) as bookings, COALESCE(SUM(b.totalPrice), 0) as revenue, COALESCE(h.rating, 0) as rating
       FROM hotels h LEFT JOIN bookings b ON h.id = b.hotelId
       GROUP BY h.id ORDER BY bookings DESC LIMIT 5`
    );

    const [bookingStatuses] = await pool.query(
      `SELECT status, COUNT(*) as count FROM bookings GROUP BY status`
    );

    const [recentActivity] = await pool.query(
      `SELECT 'booking' as type, b.createdAt as date, u.name as userName, h.name as hotelName
       FROM bookings b LEFT JOIN users u ON b.userId = u.id LEFT JOIN hotels h ON b.hotelId = h.id
       ORDER BY b.createdAt DESC LIMIT 10`
    );

    res.json({
      overview: {
        totalUsers: userCount[0].count,
        totalHotels: hotelCount[0].count,
        totalBookings: bookingCount[0].count,
        totalRevenue: totalRevenue[0].total,
        avgRating: parseFloat(avgRating[0].avg).toFixed(1),
      },
      userGrowth: userGrowth.reverse(),
      revenueTrend: revenueTrend.reverse(),
      topHotels,
      bookingStatuses,
      recentActivity,
    });
  } catch (err) { next(err); }
});

// GET /dashboard/admin/reviews
router.get('/admin/reviews', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { rating, hotelId } = req.query;
    let where = '1=1';
    let params = [];
    if (rating) { where += ' AND r.rating = ?'; params.push(parseInt(rating)); }
    if (hotelId) { where += ' AND r.hotelId = ?'; params.push(hotelId); }

    const [reviews] = await pool.query(
      `SELECT r.*, u.name as userName, u.avatar as userAvatar,
              h.name as hotelName, h.city as hotelCity
       FROM reviews r
       LEFT JOIN users u ON r.userId = u.id
       LEFT JOIN hotels h ON r.hotelId = h.id
       WHERE ${where} ORDER BY r.createdAt DESC LIMIT 50`, params
    );

    const [avgResult] = await pool.query('SELECT AVG(rating) as avgRating, COUNT(*) as total FROM reviews');
    const [ratingDist] = await pool.query(
      'SELECT rating, COUNT(*) as count FROM reviews GROUP BY rating ORDER BY rating DESC'
    );

    res.json({
      reviews,
      stats: {
        averageRating: parseFloat(avgResult[0].avgRating || 0).toFixed(1),
        totalReviews: avgResult[0].total,
        distribution: ratingDist,
      },
    });
  } catch (err) { next(err); }
});

// PATCH /dashboard/admin/users/:id/ban
router.patch('/admin/users/:id/ban', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query('SELECT id, isActive FROM users WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    const newStatus = rows[0].isActive ? false : true;
    await pool.query('UPDATE users SET isActive = ? WHERE id = ?', [newStatus, id]);
    res.json({ message: newStatus ? 'User activated' : 'User banned', isActive: newStatus });
  } catch (err) { next(err); }
});

module.exports = router;
