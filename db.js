const mysql = require("mysql2/promise");
require("dotenv").config();

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: {
    rejectUnauthorized: false
  }
});

async function initDB() {
  const query = `
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(150) NOT NULL UNIQUE,
      password VARCHAR(255) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `;
  await pool.execute(query);

  const [columns] = await pool.execute(
    `
      SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = ?
      AND TABLE_NAME = 'users'
    `,
    [process.env.DB_NAME]
  );

  const columnNames = new Set(columns.map((c) => c.COLUMN_NAME));

  if (!columnNames.has("name")) {
    await pool.execute(
      "ALTER TABLE users ADD COLUMN name VARCHAR(100) NOT NULL DEFAULT 'User' AFTER id"
    );
  }

  if (!columnNames.has("email")) {
    await pool.execute(
      "ALTER TABLE users ADD COLUMN email VARCHAR(150) NOT NULL UNIQUE AFTER name"
    );
  }

  if (!columnNames.has("password")) {
    await pool.execute(
      "ALTER TABLE users ADD COLUMN password VARCHAR(255) NOT NULL DEFAULT '' AFTER email"
    );
  }

  // If old schema has extra required fields (e.g., username/phone), relax them.
  const knownColumns = new Set(["id", "name", "email", "password", "created_at"]);
  for (const col of columns) {
    const isUnknown = !knownColumns.has(col.COLUMN_NAME);
    const isRequired = col.IS_NULLABLE === "NO" && col.COLUMN_DEFAULT === null;
    const isAutoIncrement = (col.EXTRA || "").includes("auto_increment");

    if (isUnknown && isRequired && !isAutoIncrement) {
      await pool.execute(
        `ALTER TABLE users MODIFY COLUMN \`${col.COLUMN_NAME}\` ${col.COLUMN_TYPE} NULL`
      );
    }
  }
}

module.exports = { pool, initDB };
