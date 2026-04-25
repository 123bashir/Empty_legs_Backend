import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pool from '../db/index.js';
import { nanoid } from 'nanoid';
import { sendOTP, sendPasswordResetOTP } from '../utils/emailService.js';

const generateToken = (id, role) => {
  return jwt.sign({ id, role }, process.env.JWT_SECRET || 'secret', {
    expiresIn: '30d',
  });
};

export const register = async (req, res) => {
  const { full_name, email, password, phone_number, role } = req.body;

  try {
    // Check if user already exists in main table
    const [existingUsers] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    if (existingUsers.length > 0) {
      return res.status(400).json({ message: 'User already registered with this email' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expires_at = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes from now

    // Save to pending_users (upsert if they try again)
    await pool.query(
      'INSERT INTO pending_users (email, full_name, password_hash, phone_number, otp, expires_at) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE full_name=?, password_hash=?, phone_number=?, otp=?, expires_at=?',
      [email, full_name, password_hash, phone_number, otp, expires_at, full_name, password_hash, phone_number, otp, expires_at]
    );

    // Send OTP email
    await sendOTP(email, otp);

    res.status(200).json({ message: 'OTP sent to your email' });
  } catch (error) {
    console.error('Registration Error:', error);
    res.status(500).json({ message: 'Server Error', error: error.message });
  }
};

export const verifyOTP = async (req, res) => {
  const { email, otp } = req.body;

  try {
    const [pending] = await pool.query('SELECT * FROM pending_users WHERE email = ?', [email]);
    
    if (pending.length === 0) {
      return res.status(400).json({ message: 'No registration request found for this email' });
    }

    const user = pending[0];

    // Check if expired
    if (new Date() > new Date(user.expires_at)) {
      return res.status(400).json({ message: 'OTP has expired' });
    }

    // Check if OTP matches
    if (user.otp !== otp) {
      return res.status(400).json({ message: 'Invalid OTP code' });
    }

    // Start transaction to move to main users table
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const userId = nanoid();

      await conn.query(
        'INSERT INTO users (id, full_name, email, password_hash, phone_number, role) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, user.full_name, user.email, user.password_hash, user.phone_number, 'Client']
      );

      // Delete from pending
      await conn.query('DELETE FROM pending_users WHERE email = ?', [email]);

      await conn.commit();

      const token = generateToken(userId, 'Client');

      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });

      res.status(201).json({
        id: userId,
        full_name: user.full_name,
        email: user.email,
        role: 'Client',
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('OTP Verification Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const login = async (req, res) => {
  const { email, password } = req.body;

  try {
    const [users] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    if (users.length === 0) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const user = users[0];

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = generateToken(user.id, user.role);

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    res.json({
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
    });
  } catch (error) {
    console.error('Login Error:', error);
    res.status(500).json({ message: 'Server Error', error: error.message });
  }
};

export const logout = (req, res) => {
  res.cookie('token', '', {
    httpOnly: true,
    expires: new Date(0),
  });
  res.status(200).json({ message: 'Logged out successfully' });
};

export const getMe = async (req, res) => {
  try {
    const [users] = await pool.query(
      'SELECT id, full_name, email, phone_number, role, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    if (users.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(users[0]);
  } catch (error) {
    console.error('GetMe Error:', error);
    res.status(500).json({ message: 'Server Error', error: error.message });
  }
};

export const updateMe = async (req, res) => {
  const { full_name, phone_number } = req.body;

  try {
    await pool.query(
      'UPDATE users SET full_name = ?, phone_number = ? WHERE id = ?',
      [full_name, phone_number, req.user.id]
    );

    const [users] = await pool.query(
      'SELECT id, full_name, email, phone_number, role, created_at FROM users WHERE id = ?',
      [req.user.id]
    );

    res.json(users[0]);
  } catch (error) {
    console.error('UpdateMe Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const forgotPassword = async (req, res) => {
  const { email } = req.body;

  try {
    const [users] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    if (users.length === 0) {
      return res.status(404).json({ message: 'User with this email not found' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expires_at = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    await pool.query(
      'INSERT INTO password_resets (email, otp, expires_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE otp=?, expires_at=?',
      [email, otp, expires_at, otp, expires_at]
    );

    await sendPasswordResetOTP(email, otp);

    res.status(200).json({ message: 'Password reset OTP sent to your email' });
  } catch (error) {
    console.error('Forgot Password Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const resetPassword = async (req, res) => {
  const { email, otp, password } = req.body;

  try {
    const [resets] = await pool.query('SELECT * FROM password_resets WHERE email = ?', [email]);
    if (resets.length === 0) {
      return res.status(400).json({ message: 'No reset request found' });
    }

    const reset = resets[0];
    if (new Date() > new Date(reset.expires_at)) {
      return res.status(400).json({ message: 'OTP has expired' });
    }

    if (reset.otp !== otp) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }

    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);

    await pool.query('UPDATE users SET password_hash = ? WHERE email = ?', [password_hash, email]);
    await pool.query('DELETE FROM password_resets WHERE email = ?', [email]);

    res.status(200).json({ message: 'Password reset successfully' });
  } catch (error) {
    console.error('Reset Password Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};
