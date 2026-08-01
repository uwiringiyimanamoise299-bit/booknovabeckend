const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, optionalAuth } = require('../middleware/auth');

const router = express.Router();

// POST /social/follow/:id
router.post('/follow/:id', authenticate, async (req, res, next) => {
  try {
    const businessId = req.params.id;
    const [existing] = await pool.query('SELECT id FROM business_follows WHERE followerId = ? AND businessId = ?', [req.user.id, businessId]);
    if (existing.length > 0) return res.status(400).json({ error: 'Already following' });

    await pool.query('INSERT INTO business_follows (id, followerId, businessId) VALUES (?, ?, ?)', [uuidv4(), req.user.id, businessId]);

    await pool.query('INSERT INTO notifications (id, userId, type, title, message) VALUES (?, ?, ?, ?, ?)', [
      uuidv4(), businessId, 'follow', 'New Follower', `${req.user.name} started following you!`
    ]);

    res.json({ message: 'Following' });
  } catch (err) { next(err); }
});

// DELETE /social/follow/:id
router.delete('/follow/:id', authenticate, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM business_follows WHERE followerId = ? AND businessId = ?', [req.user.id, req.params.id]);
    res.json({ message: 'Unfollowed' });
  } catch (err) { next(err); }
});

// GET /social/:id/followers
router.get('/:id/followers', async (req, res, next) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    const [followers] = await pool.query(
      `SELECT u.id, u.name, u.avatar, u.role, bf.createdAt as followedAt FROM business_follows bf LEFT JOIN users u ON bf.followerId = u.id WHERE bf.businessId = ? ORDER BY bf.createdAt DESC LIMIT ? OFFSET ?`,
      [req.params.id, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query('SELECT COUNT(*) as total FROM business_follows WHERE businessId = ?', [req.params.id]);
    res.json({ followers, total: count[0].total });
  } catch (err) { next(err); }
});

// GET /social/:id/following
router.get('/:id/following', async (req, res, next) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    const [following] = await pool.query(
      `SELECT u.id, u.name, u.avatar, u.role, bf.createdAt as followedAt FROM business_follows bf LEFT JOIN users u ON bf.businessId = u.id WHERE bf.followerId = ? ORDER BY bf.createdAt DESC LIMIT ? OFFSET ?`,
      [req.params.id, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query('SELECT COUNT(*) as total FROM business_follows WHERE followerId = ?', [req.params.id]);
    res.json({ following, total: count[0].total });
  } catch (err) { next(err); }
});

// GET /social/feed
router.get('/feed', optionalAuth, async (req, res, next) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const offset = (page - 1) * limit;

    let items;
    if (req.user) {
      const [bizFollows] = await pool.query('SELECT businessId FROM business_follows WHERE followerId = ?', [req.user.id]);
      const [hotelFollows] = await pool.query('SELECT hotelId FROM hotel_follows WHERE userId = ?', [req.user.id]);
      const bizIds = bizFollows.map((f) => f.businessId);
      const hotelIds = hotelFollows.map((f) => f.hotelId);
      const conditions = [];
      const params = [];
      if (bizIds.length > 0) {
        conditions.push(`af.businessId IN (${bizIds.map(() => '?').join(',')})`);
        params.push(...bizIds);
      }
      if (hotelIds.length > 0) {
        conditions.push(`af.hotelId IN (${hotelIds.map(() => '?').join(',')})`);
        params.push(...hotelIds);
      }
      if (conditions.length > 0) {
        params.push(parseInt(limit), parseInt(offset));
        [items] = await pool.query(
          `SELECT af.*, u.name as businessName, u.avatar as businessAvatar FROM activity_feed af LEFT JOIN users u ON af.businessId = u.id WHERE ${conditions.join(' OR ')} ORDER BY af.createdAt DESC LIMIT ? OFFSET ?`,
          params
        );
      } else {
        items = [];
      }
      if (items.length > 0) {
        const activityIds = items.map((i) => i.id);
        const [likes] = await pool.query(
          `SELECT activityId FROM activity_likes WHERE activityId IN (${activityIds.map(() => '?').join(',')}) AND userId = ?`,
          [...activityIds, req.user.id]
        );
        const likedSet = new Set(likes.map((l) => l.activityId));
        for (const item of items) { item.isLiked = likedSet.has(item.id); }
      }
    } else {
      [items] = await pool.query(
        `SELECT af.*, u.name as businessName, u.avatar as businessAvatar FROM activity_feed af LEFT JOIN users u ON af.businessId = u.id ORDER BY af.createdAt DESC LIMIT ? OFFSET ?`,
        [parseInt(limit), parseInt(offset)]
      );
    }

    const [count] = await pool.query('SELECT COUNT(*) as total FROM activity_feed');
    res.json({ items: items || [], total: count[0].total });
  } catch (err) { next(err); }
});

// POST /social/mute/:id
router.post('/mute/:id', authenticate, async (req, res, next) => {
  try {
    await pool.query('UPDATE business_follows SET isMuted = TRUE WHERE followerId = ? AND businessId = ?', [req.user.id, req.params.id]);
    res.json({ message: 'Business muted' });
  } catch (err) { next(err); }
});

// DELETE /social/mute/:id
router.delete('/mute/:id', authenticate, async (req, res, next) => {
  try {
    await pool.query('UPDATE business_follows SET isMuted = FALSE WHERE followerId = ? AND businessId = ?', [req.user.id, req.params.id]);
    res.json({ message: 'Business unmuted' });
  } catch (err) { next(err); }
});

// POST /social/block/:id
router.post('/block/:id', authenticate, async (req, res, next) => {
  try {
    await pool.query('UPDATE business_follows SET isBlocked = TRUE WHERE followerId = ? AND businessId = ?', [req.user.id, req.params.id]);
    res.json({ message: 'Business blocked' });
  } catch (err) { next(err); }
});

// DELETE /social/block/:id
router.delete('/block/:id', authenticate, async (req, res, next) => {
  try {
    await pool.query('UPDATE business_follows SET isBlocked = FALSE WHERE followerId = ? AND businessId = ?', [req.user.id, req.params.id]);
    res.json({ message: 'Business unblocked' });
  } catch (err) { next(err); }
});

// POST /social/like/:activityId
router.post('/like/:activityId', authenticate, async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id FROM activity_likes WHERE activityId = ? AND userId = ?', [req.params.activityId, req.user.id]);
    if (existing.length > 0) return res.status(400).json({ error: 'Already liked' });
    await pool.query('INSERT INTO activity_likes (id, activityId, userId) VALUES (?, ?, ?)', [uuidv4(), req.params.activityId, req.user.id]);
    res.json({ message: 'Liked' });
  } catch (err) { next(err); }
});

// DELETE /social/like/:activityId
router.delete('/like/:activityId', authenticate, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM activity_likes WHERE activityId = ? AND userId = ?', [req.params.activityId, req.user.id]);
    res.json({ message: 'Unliked' });
  } catch (err) { next(err); }
});

// POST /social/share/:activityId
router.post('/share/:activityId', authenticate, async (req, res, next) => {
  try {
    const { platform } = req.body;
    const [items] = await pool.query('SELECT * FROM activity_feed WHERE id = ?', [req.params.activityId]);
    if (items.length === 0) return res.status(404).json({ error: 'Post not found' });
    res.json({ message: 'Shared', shareUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/social/feed?ref=${req.params.activityId}` });
  } catch (err) { next(err); }
});

// GET /social/notifications
router.get('/notifications', authenticate, async (req, res, next) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    const [notifications] = await pool.query(
      'SELECT * FROM notifications WHERE userId = ? ORDER BY createdAt DESC LIMIT ? OFFSET ?',
      [req.user.id, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query('SELECT COUNT(*) as total FROM notifications WHERE userId = ?', [req.user.id]);
    const [unread] = await pool.query('SELECT COUNT(*) as count FROM notifications WHERE userId = ? AND isRead = FALSE', [req.user.id]);
    res.json({ notifications, total: count[0].total, unreadCount: unread[0].count });
  } catch (err) { next(err); }
});

// PATCH /social/notifications/:id/read
router.patch('/notifications/:id/read', authenticate, async (req, res, next) => {
  try {
    await pool.query('UPDATE notifications SET isRead = TRUE WHERE id = ? AND userId = ?', [req.params.id, req.user.id]);
    res.json({ message: 'Notification marked as read' });
  } catch (err) { next(err); }
});

// POST /social/notifications/read-all
router.post('/notifications/read-all', authenticate, async (req, res, next) => {
  try {
    await pool.query('UPDATE notifications SET isRead = TRUE WHERE userId = ?', [req.user.id]);
    res.json({ message: 'All notifications marked as read' });
  } catch (err) { next(err); }
});

// GET /social/stories - Active stories from followed entities (24h expiry)
router.get('/stories', optionalAuth, async (req, res, next) => {
  try {
    let storyIds = [];
    if (req.user) {
      const [bizFollows] = await pool.query('SELECT businessId FROM business_follows WHERE followerId = ?', [req.user.id]);
      const [hotelFollows] = await pool.query('SELECT hotelId FROM hotel_follows WHERE userId = ?', [req.user.id]);
      const bizIds = bizFollows.map(f => f.businessId);
      const hotelIds = hotelFollows.map(f => f.hotelId);
      const conditions = [];
      const params = [];
      if (bizIds.length > 0) { conditions.push(`af.businessId IN (${bizIds.map(() => '?').join(',')})`); params.push(...bizIds); }
      if (hotelIds.length > 0) { conditions.push(`af.hotelId IN (${hotelIds.map(() => '?').join(',')})`); params.push(...hotelIds); }

      if (conditions.length > 0) {
        const [stories] = await pool.query(
          `SELECT af.*, u.name as businessName, u.avatar as businessAvatar,
                  (SELECT COUNT(*) FROM activity_views av WHERE av.activityId = af.id) as viewCount,
                  CASE WHEN av2.id IS NOT NULL THEN TRUE ELSE FALSE END as isViewed
           FROM activity_feed af
           LEFT JOIN users u ON af.businessId = u.id
           LEFT JOIN activity_views av2 ON av2.activityId = af.id AND av2.userId = ?
           WHERE af.type = 'story' AND (af.expiresAt IS NULL OR af.expiresAt > NOW()) AND (${conditions.join(' OR ')})
           ORDER BY af.createdAt DESC`,
          [req.user.id, ...params]
        );
        storyIds = stories;
      }
    } else {
      const [stories] = await pool.query(
        `SELECT af.*, u.name as businessName, u.avatar as businessAvatar,
                (SELECT COUNT(*) FROM activity_views av WHERE av.activityId = af.id) as viewCount
         FROM activity_feed af
         LEFT JOIN users u ON af.businessId = u.id
         WHERE af.type = 'story' AND (af.expiresAt IS NULL OR af.expiresAt > NOW())
         ORDER BY af.createdAt DESC LIMIT 20`
      );
      storyIds = stories;
    }

    // Group by business for the stories bar display
    const grouped = {};
    for (const s of storyIds) {
      const key = s.businessId;
      if (!grouped[key]) {
        grouped[key] = {
          businessId: s.businessId,
          businessName: s.businessName,
          businessAvatar: s.businessAvatar,
          stories: [],
        };
      }
      grouped[key].stories.push(s);
    }

    res.json({ stories: Object.values(grouped) });
  } catch (err) { next(err); }
});

// GET /social/suggestions
router.get('/suggestions', authenticate, async (req, res, next) => {
  try {
    const [suggestions] = await pool.query(
      `SELECT id, name, avatar, role FROM users WHERE role = 'hotel_owner' AND id NOT IN (SELECT businessId FROM business_follows WHERE followerId = ?) LIMIT 5`,
      [req.user.id]
    );
    res.json({ suggestions });
  } catch (err) { next(err); }
});

// GET /social/:id/analytics
router.get('/:id/analytics', authenticate, async (req, res, next) => {
  try {
    const [totalFollowers] = await pool.query('SELECT COUNT(*) as count FROM business_follows WHERE businessId = ?', [req.params.id]);
    const [recentFollowers] = await pool.query('SELECT COUNT(*) as count FROM business_follows WHERE businessId = ? AND createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)', [req.params.id]);

    res.json({
      analytics: {
        totalFollowers: totalFollowers[0].count,
        recentFollowers: recentFollowers[0].count,
        growthRate: totalFollowers[0].count > 0 ? ((recentFollowers[0].count / totalFollowers[0].count) * 100).toFixed(1) : "0",
      }
    });
  } catch (err) { next(err); }
});

module.exports = router;
