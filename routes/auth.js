const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const generateTokens = (userId) => {
  const accessToken = jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
  const refreshToken = jwt.sign({ userId }, process.env.JWT_REFRESH_SECRET, { expiresIn: '30d' });
  return { accessToken, refreshToken };
};

// POST /auth/register
router.post('/register', async (req, res, next) => {
  try {
    const { name, email, password, phone, role } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email and password are required' });
    }

    const allowedRoles = ['user', 'hotel_owner'];
    const userRole = allowedRoles.includes(role) ? role : 'user';

    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const id = uuidv4();
    const verificationToken = uuidv4();

    await pool.query(
      'INSERT INTO users (id, email, password, name, phone, role, verificationToken, isVerified) VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)',
      [id, email, hashedPassword, name, phone || null, userRole, verificationToken]
    );

    // Create wallet for new user
    await pool.query('INSERT INTO wallets (id, userId, balance, currency) VALUES (?, ?, ?, ?)', [uuidv4(), id, 0, 'USD']);

    const { accessToken, refreshToken } = generateTokens(id);

    await pool.query('UPDATE users SET refreshToken = ? WHERE id = ?', [refreshToken, id]);

    res.status(201).json({
      user: { id, email, name, phone, role: userRole, isVerified: true, createdAt: new Date().toISOString() },
      accessToken,
      refreshToken,
    });
  } catch (err) { next(err); }
});

// POST /auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = rows[0];
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const { accessToken, refreshToken } = generateTokens(user.id);
    await pool.query('UPDATE users SET refreshToken = ? WHERE id = ?', [refreshToken, user.id]);

    const { password: _, refreshToken: __, verificationToken: ___, resetPasswordToken: ____, ...safeUser } = user;
    res.json({ user: safeUser, accessToken, refreshToken });
  } catch (err) { next(err); }
});

// POST /auth/google
router.post('/google', async (req, res, next) => {
  try {
    const { credential } = req.body;
    if (!credential) {
      return res.status(400).json({ error: 'Google credential is required' });
    }

    // Decode the Google JWT to extract user info
    let googleUser;
    try {
      if (credential.includes('.')) {
        const payload = credential.split('.')[1];
        const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString());
        googleUser = {
          email: decoded.email,
          name: decoded.name || decoded.given_name || 'Google User',
          avatar: decoded.picture || null,
          emailVerified: decoded.email_verified || false,
        };
      } else {
        // Handle demo credentials
        const decoded = JSON.parse(Buffer.from(credential, 'base64').toString('utf-8'));
        googleUser = {
          email: decoded.email,
          name: decoded.name || 'Google User',
          avatar: decoded.picture || null,
          emailVerified: decoded.email_verified || false,
        };
      }
    } catch {
      return res.status(400).json({ error: 'Invalid Google credential' });
    }

    if (!googleUser.email) {
      return res.status(400).json({ error: 'Could not extract email from Google credential' });
    }

    // Find or create user
    const [existing] = await pool.query('SELECT * FROM users WHERE email = ?', [googleUser.email]);
    let userId;

    if (existing.length > 0) {
      userId = existing[0].id;
      // Update avatar if new one provided
      if (googleUser.avatar && !existing[0].avatar) {
        await pool.query('UPDATE users SET avatar = ? WHERE id = ?', [googleUser.avatar, userId]);
      }
    } else {
      userId = uuidv4();
      await pool.query(
        'INSERT INTO users (id, email, password, name, avatar, isVerified) VALUES (?, ?, ?, ?, ?, TRUE)',
        [userId, googleUser.email, await bcrypt.hash(uuidv4(), 10), googleUser.name, googleUser.avatar]
      );
      await pool.query('INSERT INTO wallets (id, userId, balance, currency) VALUES (?, ?, ?, ?)', [uuidv4(), userId, 0, 'USD']);
    }

    const { accessToken, refreshToken } = generateTokens(userId);
    await pool.query('UPDATE users SET refreshToken = ? WHERE id = ?', [refreshToken, userId]);
    const [rows] = await pool.query('SELECT id, email, name, phone, avatar, role, isVerified, createdAt FROM users WHERE id = ?', [userId]);

    res.json({ user: rows[0], accessToken, refreshToken });
  } catch (err) { next(err); }
});

// POST /auth/verify-email
router.post('/verify-email', async (req, res, next) => {
  try {
    const { token } = req.body;
    const [rows] = await pool.query('SELECT id FROM users WHERE verificationToken = ?', [token]);
    if (rows.length === 0) {
      return res.status(400).json({ error: 'Invalid verification token' });
    }
    await pool.query('UPDATE users SET isVerified = TRUE, verificationToken = NULL WHERE id = ?', [rows[0].id]);
    res.json({ message: 'Email verified successfully' });
  } catch (err) { next(err); }
});

// POST /auth/forgot-password
router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = req.body;
    const [rows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (rows.length === 0) {
      return res.json({ message: 'If the email exists, a reset link has been sent' });
    }
    const resetToken = uuidv4();
    await pool.query('UPDATE users SET resetPasswordToken = ?, resetPasswordExpires = DATE_ADD(NOW(), INTERVAL 1 HOUR) WHERE id = ?', [resetToken, rows[0].id]);
    res.json({ message: 'If the email exists, a reset link has been sent', resetToken });
  } catch (err) { next(err); }
});

// POST /auth/reset-password
router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, password } = req.body;
    const [rows] = await pool.query('SELECT id FROM users WHERE resetPasswordToken = ? AND resetPasswordExpires > NOW()', [token]);
    if (rows.length === 0) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }
    const hashedPassword = await bcrypt.hash(password, 12);
    await pool.query('UPDATE users SET password = ?, resetPasswordToken = NULL, resetPasswordExpires = NULL WHERE id = ?', [hashedPassword, rows[0].id]);
    res.json({ message: 'Password reset successful' });
  } catch (err) { next(err); }
});

// POST /auth/refresh
router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: 'Refresh token required' });

    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    const [rows] = await pool.query('SELECT id FROM users WHERE id = ? AND refreshToken = ?', [decoded.userId, refreshToken]);
    if (rows.length === 0) return res.status(401).json({ error: 'Invalid refresh token' });

    const tokens = generateTokens(decoded.userId);
    await pool.query('UPDATE users SET refreshToken = ? WHERE id = ?', [tokens.refreshToken, decoded.userId]);
    res.json(tokens);
  } catch (err) { return res.status(401).json({ error: 'Invalid refresh token' }); }
});

// GET /auth/profile
router.get('/profile', authenticate, async (req, res) => {
  res.json({ user: req.user });
});

// PATCH /auth/profile
router.patch('/profile', authenticate, async (req, res, next) => {
  try {
    const { name, phone, avatar, password, currentPassword, isActive } = req.body;
    const updates = [];
    const values = [];

    if (name) { updates.push('name = ?'); values.push(name); }
    if (phone) { updates.push('phone = ?'); values.push(phone); }
    if (avatar) { updates.push('avatar = ?'); values.push(avatar); }
    if (isActive !== undefined) { updates.push('isActive = ?'); values.push(isActive); }

    if (password) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to set a new password' });
      }
      const [userRows] = await pool.query('SELECT password FROM users WHERE id = ?', [req.user.id]);
      const isMatch = await bcrypt.compare(currentPassword, userRows[0].password);
      if (!isMatch) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
      const hashedPassword = await bcrypt.hash(password, 12);
      updates.push('password = ?');
      values.push(hashedPassword);
    }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    values.push(req.user.id);
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);

    const [rows] = await pool.query('SELECT id, email, name, phone, avatar, role, isVerified, createdAt FROM users WHERE id = ?', [req.user.id]);
    res.json({ user: rows[0] });
  } catch (err) { next(err); }
});

// POST /auth/send-email-otp
router.post('/send-email-otp', async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const [rows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query('UPDATE users SET emailOtp = ?, emailOtpExpires = ? WHERE email = ?', [otp, expires, email]);

    res.json({ message: 'OTP sent', otp });
  } catch (err) { next(err); }
});

// POST /auth/verify-email-otp
router.post('/verify-email-otp', async (req, res, next) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) return res.status(400).json({ error: 'Email and OTP are required' });

    const [rows] = await pool.query('SELECT id FROM users WHERE email = ? AND emailOtp = ? AND emailOtpExpires > NOW()', [email, otp]);
    if (rows.length === 0) return res.status(400).json({ error: 'Invalid or expired OTP' });

    await pool.query('UPDATE users SET isEmailVerified = TRUE, emailOtp = NULL, emailOtpExpires = NULL WHERE email = ?', [email]);

    res.json({ message: 'Email verified successfully' });
  } catch (err) { next(err); }
});

// POST /auth/send-phone-otp
router.post('/send-phone-otp', async (req, res, next) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Phone number is required' });

    const [rows] = await pool.query('SELECT id FROM users WHERE phone = ?', [phone]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query('UPDATE users SET phoneOtp = ?, phoneOtpExpires = ? WHERE phone = ?', [otp, expires, phone]);

    res.json({ message: 'OTP sent', otp });
  } catch (err) { next(err); }
});

// POST /auth/verify-phone-otp
router.post('/verify-phone-otp', async (req, res, next) => {
  try {
    const { phone, otp } = req.body;
    if (!phone || !otp) return res.status(400).json({ error: 'Phone and OTP are required' });

    const [rows] = await pool.query('SELECT id FROM users WHERE phone = ? AND phoneOtp = ? AND phoneOtpExpires > NOW()', [phone, otp]);
    if (rows.length === 0) return res.status(400).json({ error: 'Invalid or expired OTP' });

    await pool.query('UPDATE users SET isPhoneVerified = TRUE, phoneOtp = NULL, phoneOtpExpires = NULL WHERE phone = ?', [phone]);

    res.json({ message: 'Phone verified successfully' });
  } catch (err) { next(err); }
});

module.exports = router;
