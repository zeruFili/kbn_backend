
import nodemailer from "nodemailer";
import dotenv from "dotenv";
import {
  PASSWORD_RESET_REQUEST_TEMPLATE,
  PASSWORD_RESET_SUCCESS_TEMPLATE,
  VERIFICATION_EMAIL_TEMPLATE,
} from "./emailtemplates";
import { AppError } from "../middlewares/error.middleware";

dotenv.config();

// ==========================================
// CPANEL SMTP CONFIGURATION
// ==========================================

const SMTP_HOST = process.env.SMTP_HOST || "";
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASSWORD = process.env.SMTP_PASSWORD || "";

const FRONTEND_URL =
  process.env.FRONTEND_URL || "http://localhost:5173";

const getEmailUser = (): string => SMTP_USER;

const validateSMTPConfig = (): void => {
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
    throw new Error(
      "Missing SMTP configuration. Check SMTP_HOST, SMTP_USER and SMTP_PASSWORD in your .env file."
    );
  }

  if (![465, 587].includes(SMTP_PORT)) {
    throw new Error(
      "Invalid SMTP_PORT. Use the port provided by your hosting provider (commonly 465 or 587)."
    );
  }
};

// ==========================================
// NODEMAILER TRANSPORTER
// ==========================================

export const transporter = nodemailer.createTransport({
  host: SMTP_HOST,
  port: SMTP_PORT,
  secure: SMTP_PORT === 465,

  auth: {
    user: SMTP_USER,
    pass: SMTP_PASSWORD,
  },

  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 30000,
});

// Verify SMTP connection
export const verifyEmailConnection = async (): Promise<boolean> => {
  try {
    validateSMTPConfig();

    await transporter.verify();

    console.log("✅ cPanel SMTP connection successful!");
    return true;
  } catch (error) {
    console.error("❌ cPanel SMTP connection failed:", error);
    return false;
  }
};

// ==========================================
// COMMON EMAIL SENDER
// ==========================================

const sendEmail = async (
  to: string,
  subject: string,
  html: string
): Promise<any> => {
  validateSMTPConfig();

  const fromUser = getEmailUser();

  return transporter.sendMail({
    from: {
      name: "Kingdom Builders Network",
      address: fromUser,
    },
    to,
    subject,
    html,
  });
};

// Prevent HTML injection in user-provided names
const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[char];
  });

// ==========================================
// VERIFICATION / OTP EMAIL
// ==========================================

export const sendVerificationEmail = async (
  email: string,
  verificationToken: string
): Promise<any> => {
  try {
    const html = VERIFICATION_EMAIL_TEMPLATE.replace(
      "{verificationCode}",
      verificationToken
    );

    const info = await sendEmail(
      email,
      "Verify your email - Kingdom Builders Network",
      html
    );

    console.log("Verification email sent successfully:", info.messageId);

    return info;
  } catch (error) {
    console.error("Error sending verification email:", error);

    throw new Error(`Error sending verification email: ${error}`);
  }
};

// ==========================================
// WELCOME EMAIL
// ==========================================

export const sendWelcomeEmail = async (
  email: string,
  name: string
): Promise<any> => {
  const safeName = escapeHtml(name || "Builder");

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Welcome to Kingdom Builders Network</title>
</head>
<body style="margin: 0; padding: 24px 0; background-color: #F4EFE3; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #4A5568;">
  <div style="max-width: 600px; margin: 0 auto; background-color: #FFFFFF; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(15, 29, 58, 0.08); border: 1px solid #E2DFD9;">
    <div style="background: linear-gradient(135deg, #0F1D3A 0%, #1A335C 100%); padding: 32px 24px; text-align: center; border-bottom: 3px solid #D4A853;">
      <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; letter-spacing: 2.5px; color: #D4A853; text-transform: uppercase;">
        Kingdom Builders Network
      </p>
      <h1 style="margin: 0; color: #FFFFFF; font-family: 'Playfair Display', Georgia, serif; font-size: 26px; font-weight: 700;">
        Welcome to the Community!
      </h1>
    </div>
    <div style="padding: 36px 32px 28px 32px;">
      <p style="margin-top: 0; font-size: 16px; color: #0F1D3A; font-weight: 600;">Welcome, ${safeName}!</p>
      <p style="font-size: 14px; color: #4A5568;">
        We are thrilled to welcome you to <strong>Kingdom Builders Network</strong>. Your account has been verified and registered successfully.
      </p>
      <div style="border-top: 1px solid #F0EDE7; padding-top: 20px; margin-top: 28px;">
        <p style="margin: 0; font-size: 14px; color: #0F1D3A; font-weight: 600;">Best regards,</p>
        <p style="margin: 2px 0 0 0; font-size: 13px; color: #D4A853; font-weight: 700;">Kingdom Builders Network Team</p>
      </div>
    </div>
  </div>
</body>
</html>
  `;

  try {
    const info = await sendEmail(
      email,
      "Welcome to Kingdom Builders Network!",
      html
    );

    console.log("Welcome email sent successfully:", info.messageId);

    return info;
  } catch (error) {
    console.error("Error sending welcome email:", error);

    throw new Error(`Error sending welcome email: ${error}`);
  }
};

// ==========================================
// PASSWORD RESET EMAIL
// ==========================================

export const sendPasswordResetEmail = async (
  email: string,
  resetURL: string
): Promise<any> => {
  try {
    const html = PASSWORD_RESET_REQUEST_TEMPLATE.replace(
      "{resetURL}",
      resetURL
    );

    const info = await sendEmail(
      email,
      "Reset your password - Kingdom Builders Network",
      html
    );

    console.log("Password reset email sent successfully:", info.messageId);

    return info;
  } catch (error) {
    console.error("Error sending password reset email:", error);

    throw new Error(`Error sending password reset email: ${error}`);
  }
};

// ==========================================
// PASSWORD RESET SUCCESS EMAIL
// ==========================================

export const sendResetSuccessEmail = async (
  email: string
): Promise<any> => {
  try {
    const info = await sendEmail(
      email,
      "Password Reset Successful - Kingdom Builders Network",
      PASSWORD_RESET_SUCCESS_TEMPLATE
    );

    console.log("Password reset success email sent successfully:", info.messageId);

    return info;
  } catch (error) {
    console.error("Error sending password reset success email:", error);

    throw new Error(`Error sending password reset success email: ${error}`);
  }
};

// ==========================================
// EMAIL SERVICE CLASS
// ==========================================

export class EmailService {
  async sendPasswordResetEmail(
    to: string,
    userNameOrResetUrl: string,
    rawToken?: string
  ): Promise<void> {
    let resetUrl: string;

    if (rawToken) {
      resetUrl = `${FRONTEND_URL}/reset-password/${rawToken}`;
    } else {
      resetUrl = userNameOrResetUrl;
    }

    try {
      await sendPasswordResetEmail(to, resetUrl);
    } catch (err: any) {
      console.error("Email send failed:", err.message);

      throw new AppError(
        500,
        "Unable to send reset email. Please try again later."
      );
    }
  }

  async sendResetSuccessEmail(to: string): Promise<void> {
    try {
      await sendResetSuccessEmail(to);
    } catch (err: any) {
      console.warn(
        "[EmailService] Failed to send reset success email:",
        err.message
      );
    }
  }

  async sendWelcomeEmail(to: string, name: string): Promise<void> {
    try {
      await sendWelcomeEmail(to, name);
    } catch (err: any) {
      console.warn(
        "[EmailService] Failed to send welcome email:",
        err.message
      );
    }
  }

  async sendOtpEmail(
    to: string,
    _userName: string,
    otp: string,
    _purpose?: string
  ): Promise<void> {
    try {
      await sendVerificationEmail(to, otp);
    } catch (err: any) {
      console.warn(
        "[EmailService] Failed to send OTP email:",
        err.message
      );

      throw err;
    }
  }

  async sendVerificationEmail(
    to: string,
    verificationToken: string
  ): Promise<void> {
    await sendVerificationEmail(to, verificationToken);
  }
}

export const emailService = new EmailService();
