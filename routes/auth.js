const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { pool } = require("../db");
const { verifyToken } = require("../middleware/auth");

const router = express.Router();

function buildCookieOptions() {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    maxAge: 24 * 60 * 60 * 1000
  };
}

router.post("/signup", async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const [existingUser] = await pool.execute(
      "SELECT id FROM users WHERE email = ?",
      [normalizedEmail]
    );

    if (existingUser.length > 0) {
      return res.status(409).json({ message: "Email already in use" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const [usernameColumn] = await pool.execute(
      `
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ?
        AND TABLE_NAME = 'users'
        AND COLUMN_NAME = 'username'
      `,
      [process.env.DB_NAME]
    );

    if (usernameColumn.length > 0) {
      // Legacy schema compatibility: some tables enforce a unique username.
      const uniqueUsername = normalizedEmail;
      await pool.execute(
        "INSERT INTO users (name, username, email, password) VALUES (?, ?, ?, ?)",
        [name.trim(), uniqueUsername, normalizedEmail, hashedPassword]
      );
    } else {
      await pool.execute(
        "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
        [name.trim(), normalizedEmail, hashedPassword]
      );
    }

    return res.status(201).json({ message: "Signup successful" });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      const duplicateField = String(error.message || "").includes("username")
        ? "Username"
        : "Email";
      return res.status(409).json({ message: `${duplicateField} already in use` });
    }
    return res.status(500).json({ message: "Signup failed", error: error.message });
  }
});

router.post("/signin", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const [rows] = await pool.execute(
      "SELECT id, name, email, password FROM users WHERE email = ?",
      [normalizedEmail]
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const user = rows[0];
    const passwordMatch = await bcrypt.compare(password, user.password);

    if (!passwordMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign(
      { id: user.id, name: user.name, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "1d" }
    );

    res.cookie("token", token, buildCookieOptions());

    return res.status(200).json({
      message: "Signin successful",
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (error) {
    return res.status(500).json({ message: "Signin failed", error: error.message });
  }
});

router.get("/me", verifyToken, async (req, res) => {
  return res.status(200).json({
    message: "Authenticated",
    user: req.user
  });
});

router.post("/logout", (req, res) => {
  res.clearCookie("token", buildCookieOptions());
  return res.status(200).json({ message: "Logged out" });
});

module.exports = router;
