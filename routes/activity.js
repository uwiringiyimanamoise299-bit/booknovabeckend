const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

// ── Helpers ──────────────────────────────────────────

async function notifyHotelFollowers(hotelId, type, title, message, data) {
  try {
    const [followers] = await pool.query('SELECT userId FROM hotel_follows WHERE hotelId = ?', [hotelId]);
    for (const f of followers) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
        [uuidv4(), f.userId, type, title, message, JSON.stringify(data || {})]
      );
    }
  } catch (e) { console.error('notifyHotelFollowers error:', e.message); }
}

async function notifyActivityOwner(activityId, type, title, message) {
  try {
    const [activities] = await pool.query('SELECT businessId FROM activity_feed WHERE id = ?', [activityId]);
    if (activities.length > 0) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message) VALUES (?, ?, ?, ?, ?)',
        [uuidv4(), activities[0].businessId, type, title, message]
      );
    }
  } catch (e) { console.error('notifyHotelFollowers error:', e.message); }
}

// ── Literal routes first (avoid :id param capture) ───

// POST /activity/live/start
router.post('/live/start', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { hotelId, title, liveUrl } = req.body;
    if (!hotelId || !liveUrl) return res.status(400).json({ error: 'hotelId and liveUrl are required' });

    await pool.query('UPDATE activity_feed SET isLive = FALSE WHERE hotelId = ? AND type = ?', [hotelId, 'live']);

    const id = uuidv4();
    await pool.query(
      `INSERT INTO activity_feed (id, type, businessId, hotelId, title, content, isLive, liveUrl)
       VALUES (?, 'live', ?, ?, ?, 'Live stream in progress', TRUE, ?)`,
      [id, req.user.id, hotelId, title || 'Live Now', liveUrl]
    );

    await notifyHotelFollowers(hotelId, 'live_start', '🔴 Live Now!',
      `${req.user.name} just went live! Join now.`,
      { activityId: id, hotelId, liveUrl }
    );

    const [live] = await pool.query(
      'SELECT af.*, u.name as businessName, u.avatar as businessAvatar FROM activity_feed af LEFT JOIN users u ON af.businessId = u.id WHERE af.id = ?',
      [id]
    );
    res.status(201).json({ activity: live[0] });
  } catch (err) { next(err); }
});

// POST /activity/live/end
router.post('/live/end', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { activityId } = req.body;
    const [activities] = await pool.query('SELECT * FROM activity_feed WHERE id = ?', [activityId]);
    if (activities.length === 0) return res.status(404).json({ error: 'Live post not found' });
    if (activities[0].businessId !== req.user.id) return res.status(403).json({ error: 'Not authorized' });
    await pool.query('UPDATE activity_feed SET isLive = FALSE WHERE id = ?', [activityId]);
    res.json({ message: 'Live stream ended' });
  } catch (err) { next(err); }
});

// GET /activity/live/active
router.get('/live/active', async (req, res, next) => {
  try {
    const [lives] = await pool.query(
      `SELECT af.*, u.name as businessName, u.avatar as businessAvatar, h.name as hotelName, h.coverImage as hotelImage
       FROM activity_feed af
       LEFT JOIN users u ON af.businessId = u.id
       LEFT JOIN hotels h ON af.hotelId = h.id
       WHERE af.isLive = TRUE AND af.type = 'live'
       ORDER BY af.createdAt DESC`
    );
    res.json({ lives });
  } catch (err) { next(err); }
});

// GET /activity/owner
router.get('/owner', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const [activities] = await pool.query(
      `SELECT af.*, u.name as businessName, u.avatar as businessAvatar, h.name as hotelName, h.coverImage as hotelImage,
              (SELECT COUNT(*) FROM activity_views av WHERE av.activityId = af.id) as viewCount
       FROM activity_feed af
       LEFT JOIN users u ON af.businessId = u.id
       LEFT JOIN hotels h ON af.hotelId = h.id
       WHERE af.businessId = ?
       ORDER BY af.createdAt DESC
       LIMIT ? OFFSET ?`,
      [req.user.id, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query('SELECT COUNT(*) as total FROM activity_feed WHERE businessId = ?', [req.user.id]);
    res.json({ activities, total: count[0].total });
  } catch (err) { next(err); }
});

// GET /activity/hotel/:hotelId
router.get('/hotel/:hotelId', async (req, res, next) => {
  try {
    const { limit = 20, offset = 0 } = req.query;
    const [activities] = await pool.query(
      `SELECT af.*, u.name as businessName, u.avatar as businessAvatar
       FROM activity_feed af
       LEFT JOIN users u ON af.businessId = u.id
       WHERE af.hotelId = ? AND af.type != 'live'
       ORDER BY af.createdAt DESC
       LIMIT ? OFFSET ?`,
      [req.params.hotelId, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query('SELECT COUNT(*) as total FROM activity_feed WHERE hotelId = ?', [req.params.hotelId]);
    res.json({ activities, total: count[0].total });
  } catch (err) { next(err); }
});

// POST /activity/:id/view - Record view (customer viewed status)
router.post('/:id/view', authenticate, async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id FROM activity_views WHERE activityId = ? AND userId = ?', [req.params.id, req.user.id]);
    if (existing.length > 0) return res.json({ message: 'Already viewed' });

    await pool.query('INSERT INTO activity_views (id, activityId, userId) VALUES (?, ?, ?)', [uuidv4(), req.params.id, req.user.id]);

    res.json({ message: 'View recorded' });
  } catch (err) { next(err); }
});

// DELETE /activity/:id/view - Remove view
router.delete('/:id/view', authenticate, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM activity_views WHERE activityId = ? AND userId = ?', [req.params.id, req.user.id]);
    res.json({ message: 'View removed' });
  } catch (err) { next(err); }
});

// GET /activity/:id/views - Get viewers (for owner)
router.get('/:id/views', authenticate, async (req, res, next) => {
  try {
    const [views] = await pool.query(
      `SELECT av.createdAt as viewedAt, u.id, u.name, u.avatar
       FROM activity_views av
       LEFT JOIN users u ON av.userId = u.id
       WHERE av.activityId = ?
       ORDER BY av.createdAt DESC`,
      [req.params.id]
    );
    res.json({ views, count: views.length });
  } catch (err) { next(err); }
});

// ── Parameterized routes ─────────────────────────────

// POST /activity
router.post('/', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { type, hotelId, title, content, image, video, link } = req.body;
    if (!type) return res.status(400).json({ error: 'Type is required' });

    const validTypes = ['post', 'promotion', 'story', 'reel', 'video', 'live', 'discount', 'event', 'service', 'price_drop', 'flash_sale'];
    if (!validTypes.includes(type)) return res.status(400).json({ error: 'Invalid type' });

    const id = uuidv4();
    if (type === 'story') {
      await pool.query(
        'INSERT INTO activity_feed (id, type, businessId, hotelId, title, content, image, video, link, isLive, liveUrl, expiresAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, NULL, DATE_ADD(NOW(), INTERVAL 24 HOUR))',
        [id, type, req.user.id, hotelId || null, title || null, content || null, image || null, video || null, link || null]
      );
    } else {
      await pool.query(
        'INSERT INTO activity_feed (id, type, businessId, hotelId, title, content, image, video, link, isLive, liveUrl) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, NULL)',
        [id, type, req.user.id, hotelId || null, title || null, content || null, image || null, video || null, link || null]
      );
    }

    if (hotelId) {
      const [hotels] = await pool.query('SELECT name FROM hotels WHERE id = ?', [hotelId]);
      const hotelName = hotels.length > 0 ? hotels[0].name : 'their hotel';
      await notifyHotelFollowers(hotelId, 'new_post', 'New Post',
        `${req.user.name} posted a new update for ${hotelName}`,
        { activityId: id, hotelId }
      );
    }

    const [created] = await pool.query(
      'SELECT af.*, u.name as businessName, u.avatar as businessAvatar FROM activity_feed af LEFT JOIN users u ON af.businessId = u.id WHERE af.id = ?',
      [id]
    );
    res.status(201).json({ activity: created[0] });
  } catch (err) { next(err); }
});

// GET /activity/:id
router.get('/:id', async (req, res, next) => {
  try {
    const [activities] = await pool.query(
      'SELECT af.*, u.name as businessName, u.avatar as businessAvatar FROM activity_feed af LEFT JOIN users u ON af.businessId = u.id WHERE af.id = ?',
      [req.params.id]
    );
    if (activities.length === 0) return res.status(404).json({ error: 'Post not found' });
    res.json({ activity: activities[0] });
  } catch (err) { next(err); }
});

// PUT /activity/:id
router.put('/:id', authenticate, async (req, res, next) => {
  try {
    const [activities] = await pool.query('SELECT * FROM activity_feed WHERE id = ?', [req.params.id]);
    if (activities.length === 0) return res.status(404).json({ error: 'Post not found' });
    if (activities[0].businessId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not authorized' });
    }

    const { title, content, image, video, link } = req.body;
    await pool.query(
      'UPDATE activity_feed SET title = COALESCE(?, title), content = COALESCE(?, content), image = COALESCE(?, image), video = COALESCE(?, video), link = COALESCE(?, link) WHERE id = ?',
      [title || null, content || null, image || null, video || null, link || null, req.params.id]
    );

    const [updated] = await pool.query(
      'SELECT af.*, u.name as businessName, u.avatar as businessAvatar FROM activity_feed af LEFT JOIN users u ON af.businessId = u.id WHERE af.id = ?',
      [req.params.id]
    );
    res.json({ activity: updated[0] });
  } catch (err) { next(err); }
});

// DELETE /activity/:id
router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const [activities] = await pool.query('SELECT * FROM activity_feed WHERE id = ?', [req.params.id]);
    if (activities.length === 0) return res.status(404).json({ error: 'Post not found' });
    if (activities[0].businessId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not authorized' });
    }
    await pool.query('DELETE FROM activity_feed WHERE id = ?', [req.params.id]);
    res.json({ message: 'Post deleted' });
  } catch (err) { next(err); }
});

// POST /activity/:id/like
router.post('/:id/like', authenticate, async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id FROM activity_likes WHERE activityId = ? AND userId = ?', [req.params.id, req.user.id]);
    if (existing.length > 0) return res.status(400).json({ error: 'Already liked' });

    await pool.query('INSERT INTO activity_likes (id, activityId, userId) VALUES (?, ?, ?)', [uuidv4(), req.params.id, req.user.id]);
    await pool.query('UPDATE activity_feed SET likesCount = likesCount + 1 WHERE id = ?', [req.params.id]);
    await notifyActivityOwner(req.params.id, 'like', 'New Like', `${req.user.name} liked your post`);

    res.json({ message: 'Liked' });
  } catch (err) { next(err); }
});

// DELETE /activity/:id/like
router.delete('/:id/like', authenticate, async (req, res, next) => {
  try {
    const [existing] = await pool.query('SELECT id FROM activity_likes WHERE activityId = ? AND userId = ?', [req.params.id, req.user.id]);
    if (existing.length === 0) return res.status(400).json({ error: 'Not liked yet' });

    await pool.query('DELETE FROM activity_likes WHERE id = ?', [existing[0].id]);
    await pool.query('UPDATE activity_feed SET likesCount = GREATEST(0, likesCount - 1) WHERE id = ?', [req.params.id]);

    res.json({ message: 'Unliked' });
  } catch (err) { next(err); }
});

// POST /activity/:id/comment
router.post('/:id/comment', authenticate, async (req, res, next) => {
  try {
    const { content } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Content is required' });

    const [activities] = await pool.query('SELECT id FROM activity_feed WHERE id = ?', [req.params.id]);
    if (activities.length === 0) return res.status(404).json({ error: 'Post not found' });

    const id = uuidv4();
    await pool.query(
      'INSERT INTO activity_comments (id, activityId, userId, content) VALUES (?, ?, ?, ?)',
      [id, req.params.id, req.user.id, content]
    );
    await pool.query('UPDATE activity_feed SET commentsCount = commentsCount + 1 WHERE id = ?', [req.params.id]);

    await notifyActivityOwner(req.params.id, 'comment', 'New Comment', `${req.user.name} commented on your post`);

    const [comment] = await pool.query(
      'SELECT ac.*, u.name as userName, u.avatar as userAvatar FROM activity_comments ac LEFT JOIN users u ON ac.userId = u.id WHERE ac.id = ?',
      [id]
    );
    res.status(201).json({ comment: comment[0] });
  } catch (err) { next(err); }
});

// DELETE /activity/:id/comment/:commentId
router.delete('/:id/comment/:commentId', authenticate, async (req, res, next) => {
  try {
    const [comments] = await pool.query(
      'SELECT ac.*, af.businessId FROM activity_comments ac INNER JOIN activity_feed af ON ac.activityId = af.id WHERE ac.id = ?',
      [req.params.commentId]
    );
    if (comments.length === 0) return res.status(404).json({ error: 'Comment not found' });
    if (comments[0].userId !== req.user.id && comments[0].businessId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not authorized' });
    }

    await pool.query('DELETE FROM activity_comments WHERE id = ?', [req.params.commentId]);
    await pool.query('UPDATE activity_feed SET commentsCount = GREATEST(0, commentsCount - 1) WHERE id = ?', [req.params.id]);

    res.json({ message: 'Comment deleted' });
  } catch (err) { next(err); }
});

// GET /activity/:id/comments
router.get('/:id/comments', async (req, res, next) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const [comments] = await pool.query(
      `SELECT ac.*, u.name as userName, u.avatar as userAvatar
       FROM activity_comments ac
       LEFT JOIN users u ON ac.userId = u.id
       WHERE ac.activityId = ?
       ORDER BY ac.createdAt ASC
       LIMIT ? OFFSET ?`,
      [req.params.id, parseInt(limit), parseInt(offset)]
    );
    const [count] = await pool.query('SELECT COUNT(*) as total FROM activity_comments WHERE activityId = ?', [req.params.id]);
    res.json({ comments, total: count[0].total });
  } catch (err) { next(err); }
});

// POST /activity/:id/share
router.post('/:id/share', authenticate, async (req, res, next) => {
  try {
    const [items] = await pool.query('SELECT * FROM activity_feed WHERE id = ?', [req.params.id]);
    if (items.length === 0) return res.status(404).json({ error: 'Post not found' });

    await pool.query('UPDATE activity_feed SET sharesCount = sharesCount + 1 WHERE id = ?', [req.params.id]);

    res.json({
      message: 'Shared',
      shareUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/social/feed?ref=${req.params.id}`
    });
  } catch (err) { next(err); }
});

module.exports = router;
