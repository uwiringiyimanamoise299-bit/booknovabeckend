const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

// GET /employees/:hotelId
router.get('/:hotelId', authenticate, async (req, res, next) => {
  try {
    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [req.params.hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const [employees] = await pool.query(
      `SELECT e.*, u.email as userEmail, u.phone as userPhone
       FROM employees e LEFT JOIN users u ON e.userId = u.id
       WHERE e.hotelId = ? ORDER BY e.role, e.name`, [req.params.hotelId]
    );
    res.json({ employees });
  } catch (err) { next(err); }
});

// POST /employees
router.post('/', authenticate, async (req, res, next) => {
  try {
    const { hotelId, name, email, phone, role, department, permissions, salary, startDate } = req.body;
    if (!hotelId || !name || !role) return res.status(400).json({ error: 'hotelId, name, and role required' });

    const [hotel] = await pool.query('SELECT id FROM hotels WHERE id = ? AND ownerId = ?', [hotelId, req.user.id]);
    if (hotel.length === 0) return res.status(403).json({ error: 'Not your hotel' });

    const id = uuidv4();
    const cols = ['id', 'hotelId', 'name', 'role', 'permissions', 'salary', 'startDate', 'isActive'];
    const vals = [id, hotelId, name, role, permissions ? JSON.stringify(permissions) : null, parseFloat(salary) || 0, startDate || null, true];
    if (email) { cols.push('email'); vals.push(email); }
    if (phone) { cols.push('phone'); vals.push(phone); }

    let hasDept = false;
    try {
      await pool.query('SELECT department FROM employees LIMIT 1');
      hasDept = true;
    } catch {}

    if (hasDept && department) {
      cols.push('department');
      vals.push(department);
    }

    await pool.query(
      `INSERT INTO employees (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      vals
    );

    const [employees] = await pool.query('SELECT * FROM employees WHERE id = ?', [id]);
    res.status(201).json({ employee: employees[0] });
  } catch (err) { next(err); }
});

// PUT /employees/:id
router.put('/:id', authenticate, async (req, res, next) => {
  try {
    const [existing] = await pool.query(
      'SELECT e.id FROM employees e INNER JOIN hotels h ON e.hotelId = h.id WHERE e.id = ? AND h.ownerId = ?',
      [req.params.id, req.user.id]
    );
    if (existing.length === 0) return res.status(403).json({ error: 'Not found or not yours' });

    const { name, email, phone, role, department, permissions, salary, isActive } = req.body;
    const updates = [];
    const values = [];
    if (name) { updates.push('name = ?'); values.push(name); }
    if (email !== undefined) { updates.push('email = ?'); values.push(email); }
    if (phone !== undefined) { updates.push('phone = ?'); values.push(phone); }
    if (role) { updates.push('role = ?'); values.push(role); }
    if (permissions) { updates.push('permissions = ?'); values.push(JSON.stringify(permissions)); }
    if (salary !== undefined) { updates.push('salary = ?'); values.push(parseFloat(salary)); }
    if (isActive !== undefined) { updates.push('isActive = ?'); values.push(isActive); }
    if (department !== undefined) {
      try {
        await pool.query('SELECT department FROM employees LIMIT 1');
        updates.push('department = ?'); values.push(department || null);
      } catch {}
    }

    if (updates.length > 0) {
      values.push(req.params.id);
      await pool.query(`UPDATE employees SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    res.json({ message: 'Updated' });
  } catch (err) { next(err); }
});

// DELETE /employees/:id
router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const [existing] = await pool.query(
      'SELECT e.id FROM employees e INNER JOIN hotels h ON e.hotelId = h.id WHERE e.id = ? AND h.ownerId = ?',
      [req.params.id, req.user.id]
    );
    if (existing.length === 0) return res.status(403).json({ error: 'Not found or not yours' });
    await pool.query('DELETE FROM employees WHERE id = ?', [req.params.id]);
    res.json({ message: 'Employee removed' });
  } catch (err) { next(err); }
});

module.exports = router;
