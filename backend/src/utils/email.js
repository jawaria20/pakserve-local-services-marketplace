// backend/src/utils/email.js
// Sends emails with Nodemailer.
//  - SMTP settings in .env (e.g. Ethereal for development, a real
//    provider later): emails are sent through that server.
//  - No SMTP settings in development: the email is printed in the
//    terminal instead, so work can continue offline.
//  - NODE_ENV=test: emails are kept in memory for the automated tests.

const nodemailer = require('nodemailer');
const { APP_URL } = require('../config/auth');

const sentInTests = []; // read by test/auth.test.js
let transporter;

function getTransporter() {
  if (transporter) return transporter;
  if (process.env.NODE_ENV === 'test') {
    transporter = nodemailer.createTransport({ jsonTransport: true });
  } else if (process.env.SMTP_HOST) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    });
  } else if (process.env.NODE_ENV === 'production') {
    throw new Error('SMTP settings are missing in backend/.env; emails cannot be sent.');
  } else {
    transporter = null; // development without SMTP: print to the terminal
  }
  return transporter;
}

async function sendEmail({ to, subject, text }) {
  const from = process.env.MAIL_FROM || 'PakServe <no-reply@pakserve.local>';
  const t = getTransporter();

  if (!t) {
    console.log(`\n----- EMAIL (not sent: no SMTP settings) -----\nTo: ${to}\nSubject: ${subject}\n\n${text}\n----------------------------------------------\n`);
    return;
  }

  const info = await t.sendMail({ from, to, subject, text });
  if (process.env.NODE_ENV === 'test') {
    sentInTests.push({ to, subject, text });
    return;
  }
  const preview = nodemailer.getTestMessageUrl(info); // only for Ethereal
  if (preview) console.log(`Email to ${to} sent. Preview: ${preview}`);
}

// --- The two emails PakServe sends ------------------------------------
function sendVerificationEmail(user, rawToken) {
  const link = `${APP_URL}/verify-email.html?token=${rawToken}`;
  return sendEmail({
    to: user.email,
    subject: 'Verify your PakServe email address',
    text: `Assalam-o-Alaikum ${user.full_name},\n\nWelcome to PakServe. Please verify your email address by opening this link:\n\n${link}\n\nThe link works for 24 hours. If you did not create a PakServe account, you can ignore this email.\n\nPakServe`
  });
}

function sendPasswordResetEmail(user, rawToken) {
  const link = `${APP_URL}/reset-password.html?token=${rawToken}`;
  return sendEmail({
    to: user.email,
    subject: 'Reset your PakServe password',
    text: `Assalam-o-Alaikum ${user.full_name},\n\nWe received a request to reset your PakServe password. Open this link to choose a new one:\n\n${link}\n\nThe link works for 60 minutes and can be used once. If you did not ask for this, ignore this email; your password stays the same.\n\nPakServe`
  });
}

// --- Notification emails (Module 15) -----------------------------------
// The same short message as the bell notification, with a link to the
// dashboard. No phone numbers or addresses are put in emails.
const SUBJECTS = {
  booking_status: 'Update on your PakServe booking',
  approval: 'Your PakServe provider profile',
  payment: 'PakServe payment update',
  account_status: 'Your PakServe account',
  review: 'New review on PakServe'
};
function sendNotificationEmail(user, { type, message, bookingId }) {
  return sendEmail({
    to: user.email,
    subject: SUBJECTS[type] || 'PakServe update',
    text: `Assalam-o-Alaikum ${user.full_name},\n\n${message}\n\nOpen your dashboard: ${APP_URL}/dashboard.html${bookingId ? ` (booking #${bookingId})` : ''}\n\nYou receive this email because you have a PakServe account.\n\nPakServe`
  });
}

module.exports = { sendVerificationEmail, sendPasswordResetEmail, sendNotificationEmail, sentInTests };
