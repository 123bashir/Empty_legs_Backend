import express from 'express';
import pool from '../db/index.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/me', protect, async (req, res) => {
  const userId = req.user.id;

  try {
    const [rows] = await pool.query(
      'SELECT * FROM quotes_invoices WHERE user_id = ? ORDER BY created_at DESC',
      [userId]
    );

    const quotes = [];
    const invoices = [];

    rows.forEach(row => {
      const item = {
        id: row.id,
        booking_id: row.booking_id,
        status: row.status.toLowerCase(),
        createdAt: row.created_at,
        issuedAt: row.created_at, // for invoices
        fileUrl: row.file_url,
        amountUsd: row.amount,
        priceUsd: row.amount, // for quotes
        currency: row.currency,
        invoiceNumber: `INV-${new Date(row.created_at).getTime()}-${row.id}`,
        aircraft: 'Requested Aircraft',
        validUntil: 'N/A'
      };

      if (row.type === 'Quote') quotes.push(item);
      else invoices.push({ ...item, depositAmountUsd: row.amount });
    });

    // Check if the request came from /api/quotes/me or /api/invoices/me
    if (req.baseUrl.includes('quotes')) res.json(quotes);
    else if (req.baseUrl.includes('invoices')) res.json(invoices);
    else res.json({ quotes, invoices });
  } catch (error) {
    console.error('Fetch Quotes/Invoices Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// View/Download Invoice
router.get('/:id/view', async (req, res) => {
  const { id } = req.params;
  try {
    const [rows] = await pool.query(`
      SELECT qi.*, u.full_name, u.email, 
             COALESCE(b.from_city, c.origin_location) as from_city, 
             COALESCE(b.to_city, c.destination_location) as to_city
      FROM quotes_invoices qi
      JOIN users u ON qi.user_id = u.id
      LEFT JOIN bookings b ON qi.booking_id = b.id
      LEFT JOIN charter_requests c ON qi.charter_id = c.id
      WHERE qi.id = ?
    `, [id]);

    if (rows.length === 0) return res.status(404).send('Invoice not found');
    const inv = rows[0];

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Invoice #${inv.id}</title>
        <style>
          body { font-family: sans-serif; padding: 40px; color: #333; line-height: 1.6; }
          .container { max-width: 800px; margin: auto; border: 1px solid #eee; padding: 40px; }
          .header { display: flex; justify-content: space-between; margin-bottom: 50px; }
          .brand h1 { margin: 0; color: #1a1a1a; }
          .details { text-align: right; }
          .section { margin-bottom: 30px; }
          table { width: 100%; border-collapse: collapse; margin: 20px 0; }
          th { background: #f8f9fa; padding: 12px; text-align: left; border-bottom: 2px solid #dee2e6; }
          td { padding: 12px; border-bottom: 1px solid #eee; }
          .total { font-size: 24px; font-weight: bold; text-align: right; margin-top: 20px; }
          .footer { margin-top: 50px; text-align: center; color: #999; font-size: 12px; }
          @media print { .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="no-print" style="margin-bottom: 20px; text-align: right;">
          <button onclick="window.print()" style="padding: 10px 20px; cursor: pointer; background: #000; color: #fff; border: none; border-radius: 5px;">Print / Download PDF</button>
        </div>
        <div class="container">
          <div class="header">
            <div class="brand">
              <h1>Empty Legs Flight</h1>
              <p>Private Aviation Brokerage</p>
            </div>
            <div class="details">
              <h2>${inv.type.toUpperCase()}</h2>
              <p>#${inv.type === 'Invoice' ? 'INV' : 'QT'}-${new Date(inv.created_at).getTime()}-${inv.id}</p>
              <p>Date: ${new Date(inv.created_at).toLocaleDateString()}</p>
            </div>
          </div>

          <div class="section">
            <strong>Bill To:</strong><br>
            ${inv.full_name}<br>
            ${inv.email}
          </div>

          <table>
            <thead>
              <tr>
                <th>Description</th>
                <th style="text-align: right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  Private Jet Charter ${inv.type}<br>
                  <small>${inv.from_city || 'Custom Route'} to ${inv.to_city || 'Custom Route'}</small>
                </td>
                <td style="text-align: right;">₦${Number(inv.amount).toLocaleString()}</td>
              </tr>
            </tbody>
          </table>

          <div class="total">
            Total: ₦${Number(inv.amount).toLocaleString()}
          </div>

          <div class="section" style="margin-top: 40px; background: #f8f9fa; padding: 20px; border-radius: 5px;">
            <strong>Payment Instructions:</strong><br>
            Please make bank transfer to:<br>
            Bank: Nigeria Central Bank<br>
            Account Name: Empty Legs Flight Ltd<br>
            Account Number: 0123456789<br>
            Reference: INV-${inv.id}
          </div>

          <div class="footer">
            Empty Legs Flight · Lagos · Abuja · Port Harcourt · London · Dubai<br>
            Thank you for flying with us.
          </div>
        </div>
      </body>
      </html>
    `;
    res.send(html);
  } catch (error) {
    console.error('View Invoice Error:', error);
    res.status(500).send('Server Error');
  }
});

export default router;
