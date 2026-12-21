import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Database from "better-sqlite3";
import { WebSocketServer, WebSocket } from "ws";
import { mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";

const databasePath = process.env.DATABASE_PATH || "./data/nexus.db";
mkdirSync(databasePath.substring(0, Math.max(databasePath.lastIndexOf("/"), 0)) || ".", { recursive: true });
const db = new Database(databasePath);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    bio TEXT DEFAULT '',
    avatar TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    contact_id INTEGER NOT NULL,
    UNIQUE(owner_id, contact_id)
  );
  CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    is_group INTEGER DEFAULT 0,
    title TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS chat_members (
    chat_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    UNIQUE(chat_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

const JWT_SECRET = process.env.JWT_SECRET || randomBytes(32).toString("hex");
if (!process.env.JWT_SECRET) {
  console.warn("JWT_SECRET is unset; sessions will expire when the backend restarts.");
}
const port = Number(process.env.PORT || 3001);

function auth(req, res, next) {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "Необходимо войти" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Сессия недействительна" });
  }
}

function publicUser(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, username: row.username, bio: row.bio, avatar: row.avatar };
}

app.get("/api/health", (_, res) => res.json({ ok: true, name: "Nexus" }));

app.post("/api/auth/register", (req, res) => {
  const { name, username, password } = req.body;
  if (!name?.trim() || !username?.trim() || !password) {
    return res.status(400).json({ error: "Ник, юзернейм и пароль обязательны" });
  }
  const cleanUsername = username.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(cleanUsername)) {
    return res.status(400).json({ error: "Юзернейм: 3–32 латинских буквы, цифры или _" });
  }
  if (name.trim().length > 48) return res.status(400).json({ error: "Ник должен быть не длиннее 48 символов" });
  if (Buffer.byteLength(password, "utf8") < 8 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ error: "Пароль должен содержать от 8 до 72 байт" });
  }
  try {
    const result = db.prepare("INSERT INTO users(name, username, password_hash) VALUES (?, ?, ?)").run(
      name.trim(), cleanUsername, bcrypt.hashSync(password, 10)
    );
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(result.lastInsertRowid);
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "30d" });
    res.status(201).json({ token, user: publicUser(user) });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "Этот юзернейм уже занят" });
    }
    console.error("Registration failed:", error);
    res.status(500).json({ error: "Не удалось создать аккаунт" });
  }
});

app.post("/api/auth/login", (req, res) => {
  const { login, password } = req.body;
  if (!login?.trim() || !password) return res.status(400).json({ error: "Введите юзернейм и пароль" });
  const value = login.trim().replace(/^@/, "").toLowerCase();
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(value);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Неверный юзернейм или пароль" });
  }
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "30d" });
  res.json({ token, user: publicUser(user) });
});

app.get("/api/me", auth, (req, res) => {
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  res.json(publicUser(user));
});

app.patch("/api/me", auth, (req, res) => {
  const current = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  const name = req.body.name?.trim() || current.name;
  const username = (req.body.username?.trim() || current.username).replace(/^@/, "").toLowerCase();
  const bio = req.body.bio?.trim() ?? current.bio;
  if (!/^[a-z0-9_]{3,32}$/.test(username)) {
    return res.status(400).json({ error: "Юзернейм: 3–32 латинских буквы, цифры или _" });
  }
  if (name.length > 48) return res.status(400).json({ error: "Ник должен быть не длиннее 48 символов" });
  try {
    db.prepare("UPDATE users SET name=?, username=?, bio=?, avatar=? WHERE id=?").run(
      name, username, bio, req.body.avatar ?? current.avatar, req.user.id
    );
    res.json(publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id)));
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "Этот юзернейм уже занят" });
    }
    console.error("Profile update failed:", error);
    res.status(500).json({ error: "Не удалось сохранить профиль" });
  }
});

app.get("/api/users/search", auth, (req, res) => {
  const q = (req.query.q || "").trim().replace(/^@/, "").toLowerCase();
  if (!q) return res.json([]);
  const users = db.prepare(
    "SELECT * FROM users WHERE id != ? AND (lower(username) LIKE ? OR lower(name) LIKE ?) LIMIT 30"
  ).all(req.user.id, `%${q}%`, `%${q}%`);
  res.json(users.map(publicUser));
});

app.get("/api/chats", auth, (req, res) => {
  const chats = db.prepare(`
    SELECT c.*,
      (SELECT body FROM messages WHERE chat_id=c.id ORDER BY id DESC LIMIT 1) AS last_message,
      (SELECT created_at FROM messages WHERE chat_id=c.id ORDER BY id DESC LIMIT 1) AS last_message_at
    FROM chats c
    JOIN chat_members cm ON cm.chat_id=c.id
    WHERE cm.user_id=?
    ORDER BY COALESCE(last_message_at,c.created_at) DESC
  `).all(req.user.id);
  res.json(chats.map(chat => ({
    ...chat,
    members: db.prepare(`
      SELECT u.id,u.name,u.username,u.bio,u.avatar FROM users u
      JOIN chat_members cm ON cm.user_id=u.id WHERE cm.chat_id=? AND u.id != ?
    `).all(chat.id, req.user.id)
  })));
});

app.post("/api/chats/direct", auth, (req, res) => {
  const userId = Number(req.body.userId);
  if (!userId || userId === req.user.id) return res.status(400).json({ error: "Выберите пользователя" });
  const other = db.prepare("SELECT * FROM users WHERE id=?").get(userId);
  if (!other) return res.status(404).json({ error: "Пользователь не найден" });
  const existing = db.prepare(`
    SELECT c.id FROM chats c
    JOIN chat_members a ON a.chat_id=c.id AND a.user_id=?
    JOIN chat_members b ON b.chat_id=c.id AND b.user_id=?
    WHERE c.is_group=0
  `).get(req.user.id, userId);
  let chatId = existing?.id;
  if (!chatId) {
    chatId = db.prepare("INSERT INTO chats(is_group,title) VALUES(0,NULL)").run().lastInsertRowid;
    const member = db.prepare("INSERT INTO chat_members(chat_id,user_id) VALUES(?,?)");
    member.run(chatId, req.user.id);
    member.run(chatId, userId);
  }
  res.status(201).json({ id: chatId, is_group: 0, members: [publicUser(other)] });
});

app.get("/api/chats/:chatId/messages", auth, (req, res) => {
  const chatId = Number(req.params.chatId);
  const member = db.prepare("SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?").get(chatId, req.user.id);
  if (!member) return res.status(403).json({ error: "Нет доступа" });
  const messages = db.prepare(`
    SELECT m.*, u.name AS sender_name, u.username AS sender_username
    FROM messages m JOIN users u ON u.id=m.sender_id
    WHERE m.chat_id=? ORDER BY m.id ASC LIMIT 200
  `).all(chatId);
  res.json(messages);
});

app.post("/api/chats/:chatId/messages", auth, (req, res) => {
  const chatId = Number(req.params.chatId);
  const body = req.body.body?.trim();
  if (!body) return res.status(400).json({ error: "Сообщение не может быть пустым" });
  const member = db.prepare("SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?").get(chatId, req.user.id);
  if (!member) return res.status(403).json({ error: "Нет доступа" });
  const result = db.prepare("INSERT INTO messages(chat_id,sender_id,body) VALUES(?,?,?)").run(chatId, req.user.id, body);
  const message = db.prepare(`
    SELECT m.*, u.name AS sender_name, u.username AS sender_username
    FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id=?
  `).get(result.lastInsertRowid);
  broadcast(chatId, { type: "message", message });
  res.status(201).json(message);
});

const server = app.listen(port, process.env.HOST || "0.0.0.0", () => {
  console.log(`Nexus backend listening on http://0.0.0.0:${port}`);
});
const wss = new WebSocketServer({ server, path: "/ws" });
const sockets = new Map();

wss.on("connection", (socket, req) => {
  const token = new URL(req.url, "http://localhost").searchParams.get("token");
  try {
    const user = jwt.verify(token, JWT_SECRET);
    sockets.set(socket, user.id);
  } catch {
    socket.close();
  }
});

function broadcast(chatId, payload) {
  const members = db.prepare("SELECT user_id FROM chat_members WHERE chat_id=?").all(chatId);
  const memberIds = new Set(members.map(m => m.user_id));
  for (const [socket, userId] of sockets) {
    if (socket.readyState === WebSocket.OPEN && memberIds.has(userId)) {
      socket.send(JSON.stringify(payload));
    }
  }
}
