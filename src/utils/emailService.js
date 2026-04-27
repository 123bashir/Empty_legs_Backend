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
    doc.fontSize(25).text('EMPTY LEGS FLIGHT', { align: 'center' });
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
    doc.fontSize(8).fillColor('#999').text('Empty Legs Flight Â· Lagos Â· Abuja Â· Port Harcourt Â· London Â· Dubai', 50, 700, { align: 'center' });
    doc.text('This is a computer generated document.', { align: 'center' });

    doc.end();
  });
};

export const sendOTP = async (email, otp) => {
  const mailOptions = {
    from: process.env.SMTP_FROM,
    to: email,
    subject: 'Your Verification Code - Empty Legs Flight',
    html: `
      <div style="font-family: sans-serif; padding: 20px; color: #333;">
        <h2 style="color: #1a1a1a;">Verify Your Account</h2>
        <p>Thank you for registering with Empty Legs Flight. Please use the following code to verify your email address:</p>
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
    console.error('', error.message);
    throw new Error('Failed to send verification email');
  }
};

export const sendPasswordResetOTP = async (email, otp) => {
  const mailOptions = {
    from: process.env.SMTP_FROM,
    to: email,
    subject: 'Reset Your Password - Empty Legs Flight',
    html: `
      <div style="font-family: sans-serif; padding: 20px; color: #333;">
        <h2 style="color: #1a1a1a;">Reset Your Password</h2>
        <p>We received a request to reset your password for your Empty Legs Flight account. Please use the following code to proceed:</p>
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
    console.error('', error.message);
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
      subject: `Invoice for your Booking #${id} - Empty Legs Flight`,
      attachments: [{
        filename: `Invoice_${id}.pdf`,
        content: pdfBuffer
      }],
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <h1 style="color: #000;">Empty Legs Flight</h1>
          <p>Dear ${fullName},</p>
          <p>Please find attached the official invoice for your booking #${id}.</p>
          <div style="padding: 20px; background: #f9f9f9; border-radius: 8px;">
            <p><strong>Route:</strong> ${fromCity} to ${toCity}</p>
            <p><strong>Date:</strong> ${date}</p>
            <p><strong>Total:</strong> â‚¦${Number(price).toLocaleString()}</p>
          </div>
          <p>Our operations team will contact you shortly to coordinate payment.</p>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('', error.message);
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
      subject: `Price Quote for your Request #${id} - Empty Legs Flight`,
      attachments: [{
        filename: `Quote_${id}.pdf`,
        content: pdfBuffer
      }],
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <h1 style="color: #000;">Empty Legs Flight</h1>
          <p>Dear ${fullName},</p>
          <p>Our team has prepared a custom quote for your requested flight. Please see the attached PDF for full details.</p>
          <div style="padding: 20px; background: #f9f9f9; border-radius: 8px;">
            <p><strong>Proposed Price:</strong> â‚¦${Number(price).toLocaleString()}</p>
            <p><strong>Route:</strong> ${fromCity} to ${toCity}</p>
          </div>
          <p>To accept this quote, please log in to your account dashboard.</p>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('', error.message);
    return false;
  }
};

export const sendCharterRequestEmail = async (email, data) => {
  const { fullName, fromCity, toCity, date } = data;
  
  try {
    const mailOptions = {
      from: process.env.SMTP_FROM,
      to: email,
      subject: `Charter Request Received - Empty Legs Flight`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <h1 style="color: #000;">Empty Legs Flight</h1>
          <p>Dear ${fullName},</p>
          <p>We have received your private jet charter request. Our operations team is currently reviewing your requirements and will provide a custom price quote shortly.</p>
          <div style="padding: 20px; background: #f9f9f9; border-radius: 8px;">
            <p><strong>Route:</strong> ${fromCity} to ${toCity}</p>
            <p><strong>Date:</strong> ${date}</p>
          </div>
          <p>You can track the status of your request in your account dashboard.</p>
          <p>Thank you for choosing Empty Legs Flight.</p>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('', error.message);
    return false;
  }
};

export const sendFreezeNotification = async (email, data) => {
  const { fullName, isFrozen } = data;
  
  try {
    const mailOptions = {
      from: process.env.SMTP_FROM,
      to: email,
      subject: `Account Status Update - Empty Legs Flight`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #333; border: 1px solid #eee; padding: 30px; border-radius: 15px;">
          <h1 style="color: #000; text-align: center;">Empty Legs Flight</h1>
          <p>Dear ${fullName},</p>
          <p>This is to inform you that your account status has been updated by the administration.</p>
          
          <div style="padding: 20px; background: ${isFrozen ? '#fff1f2' : '#f0fdf4'}; border: 1px solid ${isFrozen ? '#fecaca' : '#bbf7d0'}; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0; font-size: 18px; font-weight: bold; color: ${isFrozen ? '#991b1b' : '#166534'}; text-align: center;">
              Your account is now ${isFrozen ? 'FROZEN' : 'ACTIVE'}
            </p>
          </div>

          ${isFrozen ? `
            <p>While your account is frozen, you will not be able to access our services or make new bookings.</p>
            <p>If you believe this is a mistake or wish to resolve this status, please contact our support team:</p>
            <div style="margin: 20px 0; padding: 15px; background: #f9f9f9; border-radius: 8px;">
              <p style="margin: 5px 0;"><strong>Phone:</strong> +234 800 000 0000</p>
              <p style="margin: 5px 0;"><strong>Email:</strong> support@emptylegsflight.com</p>
            </div>
          ` : `
            <p>Your account has been reactivated. You can now log in and continue using all Empty Legs Flight services.</p>
            <p style="text-align: center; margin-top: 20px;">
              <a href="https://Empty Legs Flight.com/sign-in" style="background: #000; color: #fff; padding: 12px 25px; text-decoration: none; border-radius: 8px; font-weight: bold;">Log In Now</a>
            </p>
          `}
          
          <p style="margin-top: 30px; border-top: 1px solid #eee; pt: 20px; font-size: 12px; color: #666;">
            Thank you for choosing Empty Legs Flight.<br>
            Operations Team
          </p>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('', error.message);
    return false;
  }
};

export const sendRouteMatchEmail = async (email, data) => {
  const { fullName, fromCity, toCity, date, price, discount, id } = data;
  
  try {
    const mailOptions = {
      from: process.env.SMTP_FROM,
      to: email,
      subject: `Deal Alert: New Flight from ${fromCity} to ${toCity}!`,
      html: `
        <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);">
          <div style="background: linear-gradient(135deg, #000000 0%, #1a1a1a 100%); padding: 40px 20px; text-align: center;">
            <h1 style="color: #ffffff; margin: 0; font-size: 24px; letter-spacing: 2px;">Empty Legs Flight</h1>
            <p style="color: #9ca3af; margin-top: 10px; font-size: 14px; text-transform: uppercase; letter-spacing: 1px;">Exclusive Deal Alert</p>
          </div>
          
          <div style="padding: 40px 30px;">
            <h2 style="color: #111827; margin: 0 0 20px 0; font-size: 22px; text-align: center;">We Found a Match!</h2>
            <p style="color: #4b5563; line-height: 1.6; margin-bottom: 30px;">Hello ${fullName}, we noticed a new empty leg flight that matches your saved route requirements. Book now to secure this exclusive rate.</p>
            
            <div style="background-color: #f9fafb; border-radius: 16px; padding: 25px; margin-bottom: 30px; border: 1px solid #f3f4f6;">
              <div style="display: flex; justify-content: space-between; margin-bottom: 20px; border-bottom: 1px solid #e5e7eb; padding-bottom: 15px;">
                <div style="text-align: left;">
                  <p style="margin: 0; font-size: 12px; color: #6b7280; text-transform: uppercase;">From</p>
                  <p style="margin: 5px 0 0 0; font-size: 18px; font-weight: bold; color: #111827;">${fromCity}</p>
                </div>
                <div style="text-align: center; padding-top: 15px;">
                  <span style="font-size: 20px; color: #9ca3af;">âœˆï¸</span>
                </div>
                <div style="text-align: right;">
                  <p style="margin: 0; font-size: 12px; color: #6b7280; text-transform: uppercase;">To</p>
                  <p style="margin: 5px 0 0 0; font-size: 18px; font-weight: bold; color: #111827;">${toCity}</p>
                </div>
              </div>
              
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
                <div>
                  <p style="margin: 0; font-size: 12px; color: #6b7280; text-transform: uppercase;">Date</p>
                  <p style="margin: 5px 0 0 0; font-size: 16px; color: #111827;">${date}</p>
                </div>
                <div style="text-align: right;">
                  <p style="margin: 0; font-size: 12px; color: #6b7280; text-transform: uppercase;">Price</p>
                  <p style="margin: 5px 0 0 0; font-size: 20px; font-weight: bold; color: #059669;">â‚¦${Number(price).toLocaleString()}</p>
                  ${discount ? `<p style="margin: 0; font-size: 11px; color: #dc2626;">Save ${discount}%</p>` : ''}
                </div>
              </div>
            </div>
            
            <div style="text-align: center;">
              <a href="https://Empty Legs Flight.com/flights/${id}" style="display: inline-block; background-color: #000000; color: #ffffff; padding: 16px 32px; border-radius: 12px; text-decoration: none; font-weight: bold; font-size: 16px; transition: background-color 0.2s;">View Flight Details</a>
            </div>
          </div>
          
          <div style="background-color: #f3f4f6; padding: 30px; text-align: center;">
            <p style="margin: 0; font-size: 12px; color: #6b7280;">You received this because you saved this route in your Empty Legs Flight profile.</p>
            <p style="margin: 10px 0 0 0; font-size: 12px; color: #6b7280;">Â© 2026 Empty Legs Flight Private Aviation. All rights reserved.</p>
          </div>
        </div>
      `
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('', error.message);
    return false;
  }
};

export const sendBulkCustomEmail = async (data) => {
  const { to, subject, body, attachments } = data;
  
  try {
    // Process attachments from base64 if needed
    // The attachments array should follow nodemailer format: { filename, content, encoding }
    const mailOptions = {
      from: process.env.SMTP_FROM,
      to, // can be a string of comma separated emails
      subject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <div style="background: #111; padding: 20px; text-align: center;">
            <h1 style="color: #fff; margin: 0; font-size: 20px; letter-spacing: 2px;">Empty Legs Flight</h1>
          </div>
          <div style="padding: 30px; line-height: 1.6; border: 1px solid #eee; border-top: none;">
            ${body.replace(/\n/g, '<br>')}
          </div>
          <div style="padding: 20px; text-align: center; background: #f9f9f9; font-size: 12px; color: #999;">
            Â© 2026 Empty Legs Flight Private Aviation. All rights reserved.
          </div>
        </div>
      `,
      attachments: attachments || []
    };

    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    console.error('', error.message);
    throw error;
  }
};

