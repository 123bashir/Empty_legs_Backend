import nodemailer from 'nodemailer';
import PDFDocument from 'pdfkit';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: false, // true for 465, false for other ports
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  tls: {
    rejectUnauthorized: false
  }
});

/**
 * Generate a PDF Invoice or Quote as a Buffer
 */
const generatePDFBuffer = (type, data) => {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const buffers = [];
    doc.on('data', buffers.push.bind(buffers));
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);

    // Header
    doc.fontSize(25).text('NIGERIAJETS', { align: 'center' });
    doc.fontSize(10).text('Private Aviation Brokerage', { align: 'center' });
    doc.moveDown();
    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    // Title & Info
    doc.fontSize(20).text(`${type.toUpperCase()} #${data.id}`, { align: 'left' });
    doc.fontSize(10).text(`Date: ${new Date().toLocaleDateString()}`, { align: 'right' });
    doc.moveDown();

    doc.fontSize(12).text(`Bill To:`, { underline: true });
    doc.text(`${data.fullName}`);
    doc.text(`${data.email}`);
    doc.moveDown();

    // Table Header
    doc.rect(50, doc.y, 500, 20).fill('#f4f4f4');
    doc.fillColor('#000').text('Description', 60, doc.y + 5);
    doc.text('Amount', 450, doc.y, { width: 90, align: 'right' });
    doc.moveDown();

    // Table Content
    doc.fontSize(10).text(`${data.fromCity} to ${data.toCity} (${data.date})`, 60, doc.y + 5);
    doc.text(`NGN ${Number(data.price).toLocaleString()}`, 450, doc.y, { width: 90, align: 'right' });
    doc.moveDown();

    // Total
    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();
    doc.fontSize(14).text('TOTAL:', 350, doc.y);
    doc.text(`NGN ${Number(data.price).toLocaleString()}`, 450, doc.y, { width: 90, align: 'right' });

    // Footer
    doc.fontSize(8).fillColor('#999').text('NigeriaJets · Lagos · Abuja · Port Harcourt · London · Dubai', 50, 700, { align: 'center' });
    doc.text('This is a computer generated document.', { align: 'center' });

    doc.end();
  });
};

export const sendOTP = async (email, otp) => {
  const mailOptions = {
    from: process.env.SMTP_FROM,
    to: email,
    subject: 'Your Verification Code - NigeriaJets',
    html: `
      <div style="font-family: sans-serif; padding: 20px; color: #333;">
        <h2 style="color: #1a1a1a;">Verify Your Account</h2>
        <p>Thank you for registering with NigeriaJets. Please use the following code to verify your email address:</p>
        <div style="background: #f4f4f4; padding: 20px; font-size: 32px; font-weight: bold; text-align: center; border-radius: 8px; margin: 20px 0; letter-spacing: 5px;">
          ${otp}
        </div>
        <p>This code will expire in 10 minutes.</p>
        <p>If you didn't request this, you can safely ignore this email.</p>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return true;
  } catch (error) {
    console.error('Email Send Error:', error);
    throw new Error('Failed to send verification email');
  }
};

export const sendPasswordResetOTP = async (email, otp) => {
  const mailOptions = {
    from: process.env.SMTP_FROM,
    to: email,
    subject: 'Reset Your Password - NigeriaJets',
    html: `
      <div style="font-family: sans-serif; padding: 20px; color: #333;">
        <h2 style="color: #1a1a1a;">Reset Your Password</h2>
        <p>We received a request to reset your password for your NigeriaJets account. Please use the following code to proceed:</p>
        <div style="background: #f4f4f4; padding: 20px; font-size: 32px; font-weight: bold; text-align: center; border-radius: 8px; margin: 20px 0; letter-spacing: 5px;">
          ${otp}
        </div>
        <p>This code will expire in 10 minutes.</p>
        <p>If you didn't request a password reset, please ignore this email.</p>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return true;
  } catch (error) {
    console.error('Password Reset Email Send Error:', error);
    throw new Error('Failed to send password reset email');
  }
};

export const sendBookingInvoice = async (email, data) => {
  const { id, fromCity, toCity, date, price, fullName } = data;
  
  try {
    const pdfBuffer = await generatePDFBuffer('Invoice', data);
    
    const mailOptions = {
      from: process.env.SMTP_FROM,
      to: email,
      subject: `Invoice for your Booking #${id} - NigeriaJets`,
      attachments: [{
        filename: `Invoice_${id}.pdf`,
        content: pdfBuffer
      }],
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <h1 style="color: #000;">NIGERIAJETS</h1>
          <p>Dear ${fullName},</p>
          <p>Please find attached the official invoice for your booking #${id}.</p>
          <div style="padding: 20px; background: #f9f9f9; border-radius: 8px;">
            <p><strong>Route:</strong> ${fromCity} to ${toCity}</p>
            <p><strong>Date:</strong> ${date}</p>
            <p><strong>Total:</strong> ₦${Number(price).toLocaleString()}</p>
          </div>
          <p>Our operations team will contact you shortly to coordinate payment.</p>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('Invoice Email Error:', error);
    return false;
  }
};

export const sendQuoteEmail = async (email, data) => {
  const { id, fromCity, toCity, date, price, fullName } = data;
  
  try {
    const pdfBuffer = await generatePDFBuffer('Quote', data);
    
    const mailOptions = {
      from: process.env.SMTP_FROM,
      to: email,
      subject: `Price Quote for your Request #${id} - NigeriaJets`,
      attachments: [{
        filename: `Quote_${id}.pdf`,
        content: pdfBuffer
      }],
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <h1 style="color: #000;">NIGERIAJETS</h1>
          <p>Dear ${fullName},</p>
          <p>Our team has prepared a custom quote for your requested flight. Please see the attached PDF for full details.</p>
          <div style="padding: 20px; background: #f9f9f9; border-radius: 8px;">
            <p><strong>Proposed Price:</strong> ₦${Number(price).toLocaleString()}</p>
            <p><strong>Route:</strong> ${fromCity} to ${toCity}</p>
          </div>
          <p>To accept this quote, please log in to your account dashboard.</p>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('Quote Email Error:', error);
    return false;
  }
};

export const sendCharterRequestEmail = async (email, data) => {
  const { fullName, fromCity, toCity, date } = data;
  
  try {
    const mailOptions = {
      from: process.env.SMTP_FROM,
      to: email,
      subject: `Charter Request Received - NigeriaJets`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <h1 style="color: #000;">NIGERIAJETS</h1>
          <p>Dear ${fullName},</p>
          <p>We have received your private jet charter request. Our operations team is currently reviewing your requirements and will provide a custom price quote shortly.</p>
          <div style="padding: 20px; background: #f9f9f9; border-radius: 8px;">
            <p><strong>Route:</strong> ${fromCity} to ${toCity}</p>
            <p><strong>Date:</strong> ${date}</p>
          </div>
          <p>You can track the status of your request in your account dashboard.</p>
          <p>Thank you for choosing NigeriaJets.</p>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('Charter Request Email Error:', error);
    return false;
  }
};
