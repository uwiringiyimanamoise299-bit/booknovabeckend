const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/owner', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    let [wallet] = await pool.query('SELECT * FROM wallets WHERE userId = ?', [req.user.id]);
    if (wallet.length === 0) {
      const wId = uuidv4();
      await pool.query('INSERT INTO wallets (id, userId, balance, currency) VALUES (?, ?, ?, ?)', [wId, req.user.id, 0, 'USD']);
      wallet = [{ id: wId, balance: 0, pendingBalance: 0, releasedBalance: 0, totalCommission: 0, currency: 'USD' }];
    }
    res.json({ wallet: wallet[0] });
  } catch (err) { next(err); }
});

router.get('/owner/transactions', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [wallet] = await pool.query('SELECT id FROM wallets WHERE userId = ?', [req.user.id]);
    if (wallet.length === 0) return res.json({ transactions: [] });

    const [transactions] = await pool.query(
      'SELECT * FROM wallet_transactions WHERE walletId = ? ORDER BY createdAt DESC LIMIT 50',
      [wallet[0].id]
    );
    res.json({ transactions });
  } catch (err) { next(err); }
});

router.post('/owner/withdraw', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const { amount, method, accountNumber, accountName } = req.body;
    if (!amount || !method || !accountNumber) {
      return res.status(400).json({ error: 'Amount, method, and account number are required' });
    }

    const withdrawAmount = parseFloat(amount);
    if (withdrawAmount <= 0) return res.status(400).json({ error: 'Amount must be positive' });

    let [wallet] = await pool.query('SELECT * FROM wallets WHERE userId = ?', [req.user.id]);
    if (wallet.length === 0 || parseFloat(wallet[0].balance) < withdrawAmount) {
      return res.status(400).json({ error: 'Insufficient balance' });
    }

    await pool.query('UPDATE wallets SET balance = balance - ? WHERE id = ?', [withdrawAmount, wallet[0].id]);

    const id = uuidv4();
    await pool.query(
      'INSERT INTO withdrawals (id, userId, amount, method, accountNumber, accountName, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, req.user.id, withdrawAmount, method, accountNumber, accountName || null, 'pending']
    );

    await pool.query(
      'INSERT INTO wallet_transactions (id, walletId, type, amount, description) VALUES (?, ?, ?, ?, ?)',
      [uuidv4(), wallet[0].id, 'debit', withdrawAmount, `Withdrawal via ${method} to ${accountNumber}`]
    );

    const [admins] = await pool.query('SELECT id FROM users WHERE role = ?', ['admin']);
    for (const admin of admins) {
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), admin.id, 'withdrawal_request', 'Withdrawal Request',
         `A hotel owner has requested a withdrawal of ${withdrawAmount} ${method} to ${accountNumber}.`,
         JSON.stringify({ withdrawalId: id, userId: req.user.id }), 'in_app']
      );
    }

    res.status(201).json({ message: 'Withdrawal request submitted', withdrawalId: id });
  } catch (err) { next(err); }
});

router.get('/owner/withdrawals', authenticate, authorize('hotel_owner'), async (req, res, next) => {
  try {
    const [withdrawals] = await pool.query(
      'SELECT * FROM withdrawals WHERE userId = ? ORDER BY createdAt DESC', [req.user.id]
    );
    res.json({ withdrawals });
  } catch (err) { next(err); }
});

router.get('/admin/withdrawals', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { status } = req.query;
    let where = '1=1';
    let params = [];
    if (status) { where = 'w.status = ?'; params.push(status); }

    const [withdrawals] = await pool.query(
      `SELECT w.*, u.name as userName, u.email as userEmail, u.phone as userPhone
       FROM withdrawals w INNER JOIN users u ON w.userId = u.id
       WHERE ${where} ORDER BY w.createdAt DESC`, params
    );
    res.json({ withdrawals });
  } catch (err) { next(err); }
});

router.post('/admin/withdrawals/:id/process', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { action, failureReason } = req.body;
    const [withdrawals] = await pool.query('SELECT * FROM withdrawals WHERE id = ?', [req.params.id]);
    if (withdrawals.length === 0) return res.status(404).json({ error: 'Withdrawal not found' });

    const withdrawal = withdrawals[0];
    if (withdrawal.status !== 'pending') return res.status(400).json({ error: `Already ${withdrawal.status}` });

    if (action === 'complete') {
      await pool.query('UPDATE withdrawals SET status = ?, processedBy = ?, processedAt = NOW() WHERE id = ?', ['completed', req.user.id, req.params.id]);
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), withdrawal.userId, 'withdrawal_completed', 'Withdrawal Completed',
         `Your withdrawal of ${withdrawal.amount} has been processed successfully.`,
         JSON.stringify({ withdrawalId: req.params.id }), 'in_app']
      );
    } else {
      const [wallet] = await pool.query('SELECT id FROM wallets WHERE userId = ?', [withdrawal.userId]);
      if (wallet.length > 0) {
        await pool.query('UPDATE wallets SET balance = balance + ? WHERE id = ?', [withdrawal.amount, wallet[0].id]);
      }
      await pool.query('UPDATE withdrawals SET status = ?, processedBy = ?, processedAt = NOW(), failureReason = ? WHERE id = ?', ['failed', req.user.id, failureReason || null, req.params.id]);
      await pool.query(
        'INSERT INTO notifications (id, userId, type, title, message, data, channel) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuidv4(), withdrawal.userId, 'withdrawal_failed', 'Withdrawal Failed',
         `Your withdrawal of ${withdrawal.amount} has been failed.${failureReason ? ' Reason: ' + failureReason : ''}`,
         JSON.stringify({ withdrawalId: req.params.id }), 'in_app']
      );
    }

    res.json({ message: `Withdrawal ${action === 'complete' ? 'completed' : 'failed'}` });
  } catch (err) { next(err); }
});

router.get('/admin', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [wallets] = await pool.query(
      `SELECT w.*, u.name as userName, u.email as userEmail
       FROM wallets w INNER JOIN users u ON w.userId = u.id
       WHERE u.role = 'hotel_owner' ORDER BY w.balance DESC`
    );

    const [totalEscrow] = await pool.query("SELECT COALESCE(SUM(totalAmount), 0) as total FROM escrow WHERE status = 'held'");
    const [totalCommission] = await pool.query("SELECT COALESCE(SUM(commissionAmount), 0) as total FROM escrow WHERE status = 'released'");
    const [totalPending] = await pool.query("SELECT COALESCE(SUM(amount), 0) as total FROM withdrawals WHERE status = 'pending'");

    res.json({
      wallets,
      summary: {
        totalEscrow: totalEscrow[0].total,
        totalCommission: totalCommission[0].total,
        totalPendingWithdrawals: totalPending[0].total,
      }
    });
  } catch (err) { next(err); }
});

module.exports = router;
