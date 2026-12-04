const nodemailer = require('nodemailer');
const axios = require('axios');

/**
 * Sends an email via Brevo HTTPS API (if configured) with Nodemailer Gmail SMTP fallback.
 * Returns { sent: boolean, error?: string }.
 */
const sendEmail = async ({ to, subject, html }) => {
  let emailSent = false;
  let lastError = null;

  // 1. Try sending via Brevo (Sendinblue) HTTPS API
  if (process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.trim()) {
    try {
      await axios.post(
        'https://api.brevo.com/v3/smtp/email',
        {
          sender: { name: 'Where To? App', email: process.env.EMAIL_USER || 'aartiarvind2007@gmail.com' },
          to: [{ email: to }],
          subject,
          htmlContent: html,
        },
        {
          headers: {
            'api-key': process.env.BREVO_API_KEY.trim(),
            'content-type': 'application/json',
            'accept': 'application/json',
          },
          timeout: 10000,
        }
      );
      emailSent = true;
      console.log(`✉️  [BREVO HTTPS SUCCESS] Email sent to ${to}`);
    } catch (brevoErr) {
      lastError = brevoErr.response?.data?.message || brevoErr.message;
      console.error('Brevo API error:', brevoErr.response?.data || brevoErr.message);
    }
  }

  // 2. Fallback to Nodemailer SMTP (for local development)
  if (!emailSent && process.env.EMAIL_USER && process.env.EMAIL_PASS) {
    try {
      const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        requireTLS: true,
        family: 4,
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASS,
        },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 5000,
        socketTimeout: 5000,
      });

      await transporter.sendMail({
        from: `"Where To? App" <${process.env.EMAIL_USER}>`,
        to,
        subject,
        html,
      });
      emailSent = true;
    } catch (err) {
      lastError = err.message;
      console.error('Nodemailer SMTP failed:', err.message);
    }
  }

  if (!emailSent && !lastError) {
    lastError = 'No email provider configured (BREVO_API_KEY or EMAIL_USER/EMAIL_PASS missing)';
  }

  return { sent: emailSent, error: lastError };
};

module.exports = sendEmail;
