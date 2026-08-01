const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

// GET /inventory/:hotelId - Owner: get all room inventory
router.get('/:hotelId', authenticate, async (req, res, next) => {
  try {
    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [req.params.hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const [inventory] = await pool.query(
      `SELECT ri.*, r.name as roomName, r.type as roomType, r.price as basePrice, r.totalQuantity
       FROM room_inventory ri
       INNER JOIN rooms r ON ri.roomId = r.id
       WHERE ri.hotelId = ?
       ORDER BY ri.roomNumber`, [req.params.hotelId]
    );

    const [summary] = await pool.query(
      `SELECT r.id as roomId, r.name as roomName, r.type as roomType, r.totalQuantity,
              COUNT(CASE WHEN ri.status = 'available' THEN 1 END) as available,
              COUNT(CASE WHEN ri.status = 'booked' THEN 1 END) as booked,
              COUNT(CASE WHEN ri.status = 'checked_in' THEN 1 END) as occupied,
              COUNT(CASE WHEN ri.status = 'cleaning' THEN 1 END) as cleaning,
              COUNT(CASE WHEN ri.status = 'maintenance' THEN 1 END) as maintenance,
              COUNT(CASE WHEN ri.status = 'blocked' THEN 1 END) as blocked
       FROM rooms r
       LEFT JOIN room_inventory ri ON r.id = ri.roomId
       WHERE r.hotelId = ?
       GROUP BY r.id`, [req.params.hotelId]
    );

    res.json({ inventory, summary });
  } catch (err) { next(err); }
});

// POST /inventory/:hotelId/generate - Auto-generate inventory from rooms
router.post('/:hotelId/generate', authenticate, async (req, res, next) => {
  try {
    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [req.params.hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const [rooms] = await pool.query('SELECT * FROM rooms WHERE hotelId = ?', [req.params.hotelId]);
    let created = 0;

    for (const room of rooms) {
      const [existing] = await pool.query('SELECT COUNT(*) as count FROM room_inventory WHERE roomId = ?', [room.id]);
      const currentCount = existing[0].count;
      const total = parseInt(room.totalQuantity) || 1;

      if (currentCount < total) {
        for (let i = currentCount + 1; i <= total; i++) {
          await pool.query(
            `INSERT INTO room_inventory (id, roomId, hotelId, roomNumber, floor, status, cleaningStatus)
             VALUES (?, ?, ?, ?, ?, 'available', 'ready')`,
            [uuidv4(), room.id, req.params.hotelId, `${room.name || room.type}-${i}`, room.floor || Math.ceil(i / 10)]
          );
          created++;
        }
      }
    }

    res.json({ message: `Generated ${created} room inventory entries`, created });
  } catch (err) { next(err); }
});

// PUT /inventory/:id/status - Update room status
router.put('/:id/status', authenticate, async (req, res, next) => {
  try {
    const { status, cleaningStatus, maintenanceStatus, notes } = req.body;
    const [existing] = await pool.query(
      'SELECT ri.* FROM room_inventory ri INNER JOIN hotels h ON ri.hotelId = h.id WHERE ri.id = ? AND h.ownerId = ?',
      [req.params.id, req.user.id]
    );
    if (existing.length === 0) return res.status(403).json({ error: 'Not found or not yours' });

    const updates = [];
    const values = [];
    if (status) { updates.push('status = ?'); values.push(status); }
    if (cleaningStatus) { updates.push('cleaningStatus = ?'); values.push(cleaningStatus); }
    if (maintenanceStatus) { updates.push('maintenanceStatus = ?'); values.push(maintenanceStatus); }
    if (notes !== undefined) { updates.push('notes = ?'); values.push(notes); }

    if (updates.length > 0) {
      values.push(req.params.id);
      await pool.query(`UPDATE room_inventory SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    res.json({ message: 'Status updated' });
  } catch (err) { next(err); }
});

// POST /inventory/lock - Lock room dates for booking
router.post('/lock', authenticate, async (req, res, next) => {
  try {
    const { roomId, checkIn, checkOut } = req.body;
    if (!roomId || !checkIn || !checkOut) return res.status(400).json({ error: 'roomId, checkIn, checkOut required' });

    const start = new Date(checkIn);
    const end = new Date(checkOut);
    const dates = [];
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
      dates.push(new Date(d).toISOString().split('T')[0]);
    }

    const [conflicts] = await pool.query(
      `SELECT roomId, inventoryDate FROM room_date_inventory
       WHERE roomId = ? AND inventoryDate IN (${dates.map(() => '?').join(',')}) AND status = 'booked'`,
      [roomId, ...dates]
    );

    if (conflicts.length > 0) {
      const bookedDates = conflicts.map(c => c.inventoryDate);
      return res.status(400).json({ error: 'Room not available', bookedDates });
    }

    for (const date of dates) {
      await pool.query(
        `INSERT INTO room_date_inventory (id, roomId, inventoryDate, status, lockedBy, lockExpiry)
         VALUES (?, ?, ?, 'booked', ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))
         ON DUPLICATE KEY UPDATE status = 'booked', lockedBy = VALUES(lockedBy), lockExpiry = VALUES(lockExpiry)`,
        [uuidv4(), roomId, date, req.user.id]
      );
    }

    res.json({ message: 'Room locked for dates', dates });
  } catch (err) { next(err); }
});

// POST /inventory/unlock - Unlock room dates
router.post('/unlock', authenticate, async (req, res, next) => {
  try {
    const { roomId, checkIn, checkOut } = req.body;
    const start = new Date(checkIn);
    const end = new Date(checkOut);
    const dates = [];
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
      dates.push(new Date(d).toISOString().split('T')[0]);
    }

    await pool.query(
      `UPDATE room_date_inventory SET status = 'available', lockedBy = NULL, lockExpiry = NULL, bookingId = NULL
       WHERE roomId = ? AND inventoryDate IN (${dates.map(() => '?').join(',')}) AND lockedBy = ?`,
      [roomId, ...dates, req.user.id]
    );

    res.json({ message: 'Room unlocked' });
  } catch (err) { next(err); }
});

// GET /inventory/calendar/:roomId - Room calendar availability
router.get('/calendar/:roomId', authenticate, async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    const start = startDate || new Date().toISOString().split('T')[0];
    const end = endDate || new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const [dates] = await pool.query(
      `SELECT rdi.*, b.bookingNumber, b.status as bookingStatus, b.checkIn, b.checkOut
       FROM room_date_inventory rdi
       LEFT JOIN bookings b ON rdi.bookingId = b.id
       WHERE rdi.roomId = ? AND rdi.inventoryDate BETWEEN ? AND ?
       ORDER BY rdi.inventoryDate`,
      [req.params.roomId, start, end]
    );

    const [inventory] = await pool.query(
      'SELECT ri.*, r.name as roomName FROM room_inventory ri INNER JOIN rooms r ON ri.roomId = r.id WHERE ri.roomId = ?',
      [req.params.roomId]
    );

    res.json({ dates, inventory });
  } catch (err) { next(err); }
});

// GET /inventory/housekeeping/:hotelId
router.get('/housekeeping/:hotelId', authenticate, async (req, res, next) => {
  try {
    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [req.params.hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const [tasks] = await pool.query(
      `SELECT h.*, r.name as roomName, ri.roomNumber, e.name as assigneeName
       FROM housekeeping h
       LEFT JOIN rooms r ON h.roomId = r.id
       LEFT JOIN room_inventory ri ON h.inventoryId = ri.id
       LEFT JOIN employees e ON h.assignedTo = e.id
       WHERE h.hotelId = ?
       ORDER BY CASE h.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END, h.createdAt DESC`,
      [req.params.hotelId]
    );
    res.json({ tasks });
  } catch (err) { next(err); }
});

// POST /housekeeping - Create housekeeping task
router.post('/housekeeping', authenticate, async (req, res, next) => {
  try {
    const { hotelId, roomId, roomNumber, inventoryId, assignedTo, type, priority, notes } = req.body;
    if (!hotelId) return res.status(400).json({ error: 'hotelId is required' });

    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    let actualRoomId = roomId || null;
    if (!actualRoomId && roomNumber) {
      const [matched] = await pool.query(
        'SELECT ri.roomId FROM room_inventory ri WHERE ri.hotelId = ? AND ri.roomNumber = ? LIMIT 1',
        [hotelId, roomNumber]
      );
      if (matched.length > 0) actualRoomId = matched[0].roomId;
    }

    if (!actualRoomId) {
      const [anyRoom] = await pool.query('SELECT id FROM rooms WHERE hotelId = ? LIMIT 1', [hotelId]);
      if (anyRoom.length > 0) actualRoomId = anyRoom[0].id;
    }

    const id = uuidv4();
    await pool.query(
      `INSERT INTO housekeeping (id, hotelId, roomId, inventoryId, assignedTo, type, priority, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [id, hotelId, actualRoomId, inventoryId || null, assignedTo || null, type || 'turnover', priority || 'normal', notes || null]
    );

    if (inventoryId) {
      await pool.query('UPDATE room_inventory SET status = ?, cleaningStatus = ? WHERE id = ?', ['cleaning', 'dirty', inventoryId]);
    }

    res.status(201).json({ message: 'Housekeeping task created', id });
  } catch (err) { next(err); }
});

// PUT /housekeeping/:id - Update housekeeping status
router.put('/housekeeping/:id', authenticate, async (req, res, next) => {
  try {
    const { status, cleaningStatus } = req.body;
    const [existing] = await pool.query(
      'SELECT hk.* FROM housekeeping hk INNER JOIN hotels h ON hk.hotelId = h.id WHERE hk.id = ? AND h.ownerId = ?',
      [req.params.id, req.user.id]
    );
    if (existing.length === 0) return res.status(403).json({ error: 'Not found or not yours' });

    const updates = [];
    const values = [];
    if (status) { updates.push('status = ?'); values.push(status); if (status === 'in_progress') { updates.push('startedAt = NOW()'); } if (status === 'completed') { updates.push('completedAt = NOW()'); } }
    if (cleaningStatus) { updates.push('cleaningStatus IS NOT NULL'); }

    if (status) {
      values.push(req.params.id);
      await pool.query(`UPDATE housekeeping SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    if (existing[0].inventoryId && cleaningStatus) {
      await pool.query('UPDATE room_inventory SET cleaningStatus = ?, status = ? WHERE id = ?',
        [cleaningStatus, cleaningStatus === 'ready' ? 'available' : 'cleaning', existing[0].inventoryId]);
    }

    res.json({ message: 'Updated' });
  } catch (err) { next(err); }
});

// GET /maintenance/:hotelId
router.get('/maintenance/:hotelId', authenticate, async (req, res, next) => {
  try {
    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [req.params.hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const [issues] = await pool.query(
      `SELECT m.*, r.name as roomName, ri.roomNumber, e.name as assigneeName
       FROM maintenance m
       LEFT JOIN rooms r ON m.roomId = r.id
       LEFT JOIN room_inventory ri ON m.inventoryId = ri.id
       LEFT JOIN employees e ON m.assignedTo = e.id
       WHERE m.hotelId = ?
       ORDER BY CASE m.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END, m.createdAt DESC`,
      [req.params.hotelId]
    );
    res.json({ issues });
  } catch (err) { next(err); }
});

// POST /maintenance - Report maintenance issue
router.post('/maintenance', authenticate, async (req, res, next) => {
  try {
    const { hotelId, roomId, roomNumber, inventoryId, title, description, category, priority, assignedTo } = req.body;
    if (!hotelId || !title) return res.status(400).json({ error: 'hotelId and title required' });

    let actualRoomId = roomId || null;
    if (!actualRoomId && roomNumber && hotelId) {
      const [matched] = await pool.query(
        'SELECT ri.roomId FROM room_inventory ri WHERE ri.hotelId = ? AND ri.roomNumber = ? LIMIT 1',
        [hotelId, roomNumber]
      );
      if (matched.length > 0) actualRoomId = matched[0].roomId;
    }

    const id = uuidv4();
    await pool.query(
      `INSERT INTO maintenance (id, hotelId, roomId, inventoryId, title, description, category, priority, reportedBy, assignedTo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, hotelId, actualRoomId || null, inventoryId || null, title, description || null, category || 'other', priority || 'normal',
       req.user.id, assignedTo || null]
    );

    if (inventoryId) {
      await pool.query('UPDATE room_inventory SET status = ?, maintenanceStatus = ? WHERE id = ?', ['maintenance', 'reported', inventoryId]);
    }

    const [admins] = await pool.query('SELECT id FROM users WHERE role = ?', ['admin']);
    for (const admin of admins) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), admin.id, 'maintenance', 'Maintenance Reported', `New maintenance issue: ${title}`, JSON.stringify({ maintenanceId: id }), 'in_app']
      );
    }

    res.status(201).json({ message: 'Maintenance issue reported', id });
  } catch (err) { next(err); }
});

// PUT /maintenance/:id - Update maintenance status
router.put('/maintenance/:id', authenticate, async (req, res, next) => {
  try {
    const { status, actualCost, assignedTo } = req.body;
    const [existing] = await pool.query('SELECT * FROM maintenance WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ error: 'Not found' });

    const updates = [];
    const values = [];
    if (status) { updates.push('status = ?'); values.push(status); if (status === 'completed') { updates.push('completedAt = NOW()'); } }
    if (actualCost !== undefined) { updates.push('actualCost = ?'); values.push(parseFloat(actualCost)); }
    if (assignedTo) { updates.push('assignedTo = ?'); values.push(assignedTo); }

    if (updates.length > 0) {
      values.push(req.params.id);
      await pool.query(`UPDATE maintenance SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    if (status === 'completed' && existing[0].inventoryId) {
      await pool.query('UPDATE room_inventory SET status = ?, maintenanceStatus = ? WHERE id = ?', ['available', 'completed', existing[0].inventoryId]);
    }

    res.json({ message: 'Updated' });
  } catch (err) { next(err); }
});

module.exports = router;
