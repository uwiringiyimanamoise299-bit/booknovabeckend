const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, optionalAuth, authorize } = require('../middleware/auth');

const router = express.Router();

// GET /services/hotel/:hotelId - Public: list services for a hotel
router.get('/hotel/:hotelId', optionalAuth, async (req, res, next) => {
  try {
    const { category } = req.query;
    let where = 'hs.hotelId = ? AND hs.isAvailable = TRUE';
    let params = [req.params.hotelId];
    if (category) { where += ' AND hs.category = ?'; params.push(category); }

    const [services] = await pool.query(
      `SELECT hs.* FROM hotel_services hs WHERE ${where} ORDER BY hs.category, hs.name`, params
    );
    res.json({ services });
  } catch (err) { next(err); }
});

// GET /services/owner/:hotelId - Owner: list all services
router.get('/owner/:hotelId', authenticate, async (req, res, next) => {
  try {
    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [req.params.hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const [services] = await pool.query(
      'SELECT * FROM hotel_services WHERE hotelId = ? ORDER BY category, name', [req.params.hotelId]
    );
    res.json({ services });
  } catch (err) { next(err); }
});

// POST /services - Create service
router.post('/', authenticate, async (req, res, next) => {
  try {
    const { hotelId, name, description, price, image, video, category, workingHours, maxGuests, reservationRequired } = req.body;
    if (!hotelId || !name) return res.status(400).json({ error: 'hotelId and name are required' });

    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const id = uuidv4();
    await pool.query(
      `INSERT INTO hotel_services (id, hotelId, name, description, price, image, video, category, workingHours, maxGuests, reservationRequired)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, hotelId, name, description || null, parseFloat(price) || 0, image || null, video || null,
       category || 'other', workingHours || null, parseInt(maxGuests) || 10, reservationRequired !== false]
    );

    const [services] = await pool.query('SELECT * FROM hotel_services WHERE id = ?', [id]);
    res.status(201).json({ service: services[0] });
  } catch (err) { next(err); }
});

// PUT /services/:id - Update service
router.put('/:id', authenticate, async (req, res, next) => {
  try {
    const [existing] = await pool.query(
      'SELECT hs.id FROM hotel_services hs INNER JOIN hotels h ON hs.hotelId = h.id WHERE hs.id = ? AND h.ownerId = ?',
      [req.params.id, req.user.id]
    );
    if (existing.length === 0) return res.status(403).json({ error: 'Not found or not yours' });

    const { name, description, price, image, video, category, workingHours, maxGuests, reservationRequired, isAvailable } = req.body;
    const updates = [];
    const values = [];
    if (name !== undefined) { updates.push('name = ?'); values.push(name); }
    if (description !== undefined) { updates.push('description = ?'); values.push(description); }
    if (price !== undefined) { updates.push('price = ?'); values.push(parseFloat(price)); }
    if (image !== undefined) { updates.push('image = ?'); values.push(image); }
    if (video !== undefined) { updates.push('video = ?'); values.push(video); }
    if (category !== undefined) { updates.push('category = ?'); values.push(category); }
    if (workingHours !== undefined) { updates.push('workingHours = ?'); values.push(workingHours); }
    if (maxGuests !== undefined) { updates.push('maxGuests = ?'); values.push(parseInt(maxGuests)); }
    if (reservationRequired !== undefined) { updates.push('reservationRequired = ?'); values.push(reservationRequired); }
    if (isAvailable !== undefined) { updates.push('isAvailable = ?'); values.push(isAvailable); }

    if (updates.length > 0) {
      values.push(req.params.id);
      await pool.query(`UPDATE hotel_services SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    const [services] = await pool.query('SELECT * FROM hotel_services WHERE id = ?', [req.params.id]);
    res.json({ service: services[0] });
  } catch (err) { next(err); }
});

// DELETE /services/:id
router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const [existing] = await pool.query(
      'SELECT hs.id FROM hotel_services hs INNER JOIN hotels h ON hs.hotelId = h.id WHERE hs.id = ? AND h.ownerId = ?',
      [req.params.id, req.user.id]
    );
    if (existing.length === 0) return res.status(403).json({ error: 'Not found or not yours' });
    await pool.query('DELETE FROM hotel_services WHERE id = ?', [req.params.id]);
    res.json({ message: 'Service deleted' });
  } catch (err) { next(err); }
});

// POST /services/reserve - Customer reserves a service
router.post('/reserve', authenticate, async (req, res, next) => {
  try {
    const { serviceId, reservationDate, reservationTime, guests, notes } = req.body;
    if (!serviceId || !reservationDate) return res.status(400).json({ error: 'serviceId and reservationDate are required' });

    const [services] = await pool.query('SELECT * FROM hotel_services WHERE id = ? AND isAvailable = TRUE', [serviceId]);
    if (services.length === 0) return res.status(400).json({ error: 'Service not available' });

    const service = services[0];
    const totalAmount = parseFloat(service.price) * (parseInt(guests) || 1);

    const id = uuidv4();
    await pool.query(
      `INSERT INTO service_reservations (id, serviceId, userId, reservationDate, reservationTime, guests, notes, status, totalAmount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, serviceId, req.user.id, reservationDate, reservationTime || null,
       parseInt(guests) || 1, notes || null, service.reservationRequired ? 'pending' : 'confirmed', totalAmount]
    );

    const [hotel] = await pool.query('SELECT ownerId, name as hotelName FROM hotels WHERE id = ?', [service.hotelId]);
    if (hotel.length > 0 && hotel[0].ownerId) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), hotel[0].ownerId, 'service_reservation', 'New Service Reservation',
         `A customer reserved "${service.name}" at ${hotel[0].hotelName} for ${reservationDate}.`,
         JSON.stringify({ serviceId, reservationId: id }), 'in_app']
      );
    }

    res.status(201).json({ reservation: { id, totalAmount, status: service.reservationRequired ? 'pending' : 'confirmed' } });
  } catch (err) { next(err); }
});

// GET /services/reservations/owner/:hotelId - Owner views reservations
router.get('/reservations/owner/:hotelId', authenticate, async (req, res, next) => {
  try {
    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [req.params.hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const [reservations] = await pool.query(
      `SELECT sr.*, hs.name as serviceName, hs.category as serviceCategory, u.name as customerName, u.email as customerEmail, u.phone as customerPhone
       FROM service_reservations sr
       INNER JOIN hotel_services hs ON sr.serviceId = hs.id
       LEFT JOIN users u ON sr.userId = u.id
       WHERE hs.hotelId = ?
       ORDER BY sr.reservationDate DESC`, [req.params.hotelId]
    );
    res.json({ reservations });
  } catch (err) { next(err); }
});

// PUT /services/reservations/:id/status - Owner confirms/cancels
router.put('/reservations/:id/status', authenticate, async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['confirmed', 'cancelled', 'completed'].includes(status)) return res.status(400).json({ error: 'Invalid status' });

    const [existing] = await pool.query(
      `SELECT sr.* FROM service_reservations sr
       INNER JOIN hotel_services hs ON sr.serviceId = hs.id
       INNER JOIN hotels h ON hs.hotelId = h.id
       WHERE sr.id = ? AND h.ownerId = ?`, [req.params.id, req.user.id]
    );
    if (existing.length === 0) return res.status(403).json({ error: 'Not found or not yours' });

    await pool.query('UPDATE service_reservations SET status = ? WHERE id = ?', [status, req.params.id]);

    await pool.query(
      'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuidv4(), existing[0].userId, 'service_reservation', `Service Reservation ${status.charAt(0).toUpperCase() + status.slice(1)}`,
       `Your service reservation has been ${status}.`, JSON.stringify({ reservationId: req.params.id }), 'in_app']
    );

    res.json({ message: `Reservation ${status}` });
  } catch (err) { next(err); }
});

module.exports = router;
