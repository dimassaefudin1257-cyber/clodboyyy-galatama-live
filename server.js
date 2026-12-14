const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "ubah-password-ini";
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "ubah-secret-webhook-ini";
const MAX_PARTICIPANTS = Math.max(1, Math.min(20, Number(process.env.MAX_PARTICIPANTS || 20)));
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "db.json");

app.use(express.json({ limit: "256kb" }));
app.use(express.static(path.join(__dirname, "public")));

const defaultDB = () => ({
  participants: [],
  settings: {
    title: "CLODBOYYY GALATAMA LIVE",
    theme: "dark",
    maxParticipants: MAX_PARTICIPANTS,
    scoring: {
      rarityPoints: { common: 1, uncommon: 2, rare: 5, epic: 10, legendary: 20, mythical: 50, secret: 100 },
      weightMultiplier: 0,
      priceDivisor: 0,
      minimumPoints: 0,
      allowNegative: false
    }
  },
  events: []
});

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify(defaultDB(), null, 2));
let db;
try { db = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch { db = defaultDB(); save(); }

function save() {
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
function cleanString(v, max=64) { return String(v ?? "").trim().slice(0, max); }
function publicData() {
  return {
    title: db.settings.title,
    theme: db.settings.theme,
    maxParticipants: db.settings.maxParticipants,
    scoring: db.settings.scoring,
    participants: [...db.participants].sort((a,b) => b.points-a.points || a.name.localeCompare(b.name))
  };
}
function admin(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || !adminTokens.has(token)) return res.status(401).json({ error: "Login admin diperlukan." });
  next();
}
const adminTokens = new Set();
function webhookAuth(req, res, next) {
  const supplied = req.get("x-webhook-secret") || req.body?.secret || "";
  const a = Buffer.from(String(supplied));
  const b = Buffer.from(String(WEBHOOK_SECRET));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Webhook secret tidak valid." });
  }
  next();
}
function calcPoints(fish) {
  const s = db.settings.scoring;
  const rarity = cleanString(fish.rarity, 24).toLowerCase();
  const rarityPoints = Number(s.rarityPoints[rarity] ?? 0);
  const weight = Math.max(0, Number(fish.weight) || 0);
  const price = Math.max(0, Number(fish.price) || 0);
  let points = rarityPoints + weight * Number(s.weightMultiplier || 0);
  if (Number(s.priceDivisor) > 0) points += price / Number(s.priceDivisor);
  if (!s.allowNegative) points = Math.max(0, points);
  points = Math.max(Number(s.minimumPoints || 0), points);
  return Math.round(points * 100) / 100;
}
function pushEvent(type, data) {
  const msg = `data: ${JSON.stringify({ type, data, leaderboard: publicData() })}\n\n`;
  for (const client of sseClients) client.write(msg);
}
const sseClients = new Set();

app.get("/api/leaderboard", (req,res) => res.json(publicData()));
app.get("/api/events", (req,res) => {
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "keep-alive" });
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type:"init", leaderboard:publicData() })}\n\n`);
  sseClients.add(res);
  req.on("close", () => sseClients.delete(res));
});
app.get("/api/roblox/:username", async (req,res) => {
  const username = cleanString(req.params.username, 20);
  if (!username) return res.status(400).json({ error:"Username kosong." });
  try {
    const r = await fetch("https://users.roblox.com/v1/usernames/users", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({usernames:[username], excludeBannedUsers:false})
    });
    if (!r.ok) throw new Error("Roblox user lookup gagal");
    const data = await r.json();
    const user = data.data?.[0];
    if (!user) return res.status(404).json({ error:"Username Roblox tidak ditemukan." });
    const t = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${user.id}&size=150x150&format=Png&isCircular=true`);
    const thumb = t.ok ? await t.json() : {};
    res.json({ userId:user.id, username:user.name, displayName:user.displayName, avatar:thumb.data?.[0]?.imageUrl || "" });
  } catch (e) { res.status(502).json({ error:"Tidak dapat menghubungi layanan Roblox. Coba lagi." }); }
});

app.post("/api/admin/login", (req,res) => {
  if (String(req.body?.password || "") !== ADMIN_PASSWORD) return res.status(401).json({ error:"Password salah." });
  const token = crypto.randomBytes(32).toString("hex");
  adminTokens.add(token);
  res.json({ token });
});
app.post("/api/admin/logout", admin, (req,res) => {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  adminTokens.delete(token); res.json({ ok:true });
});
app.get("/api/admin/data", admin, (req,res) => res.json({ ...publicData(), events:db.events.slice(-100).reverse() }));

app.post("/api/admin/participants", admin, async (req,res) => {
  const username = cleanString(req.body?.username, 20);
  if (!username) return res.status(400).json({ error:"Masukkan username Roblox." });
  if (db.participants.length >= db.settings.maxParticipants) return res.status(400).json({ error:"Kuota peserta penuh." });
  if (db.participants.some(p => p.username.toLowerCase() === username.toLowerCase())) return res.status(409).json({ error:"Peserta sudah terdaftar." });
  try {
    const r = await fetch("https://users.roblox.com/v1/usernames/users", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({usernames:[username],excludeBannedUsers:false}) });
    if (!r.ok) throw new Error();
    const result = (await r.json()).data?.[0];
    if (!result) return res.status(404).json({ error:"Username Roblox tidak ditemukan." });
    const tr = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${result.id}&size=150x150&format=Png&isCircular=true`);
    const thumb = tr.ok ? (await tr.json()).data?.[0]?.imageUrl : "";
    const p = { id:crypto.randomUUID(), userId:result.id, username:result.name, displayName:result.displayName, avatar:thumb || "", points:0, catches:0, createdAt:new Date().toISOString() };
    db.participants.push(p); save(); pushEvent("participant-added", p); res.json(p);
  } catch { res.status(502).json({ error:"Gagal mengambil data Roblox." }); }
});
app.patch("/api/admin/participants/:id", admin, (req,res) => {
  const p = db.participants.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({error:"Peserta tidak ditemukan."});
  if (req.body?.points !== undefined) {
    const n = Number(req.body.points);
    if (!Number.isFinite(n) || n < 0) return res.status(400).json({error:"Poin harus angka 0 atau lebih."});
    p.points = Math.round(n*100)/100;
  }
  if (req.body?.displayName !== undefined) p.displayName = cleanString(req.body.displayName, 32);
  save(); pushEvent("participant-updated", p); res.json(p);
});
app.delete("/api/admin/participants/:id", admin, (req,res) => {
  db.participants = db.participants.filter(x => x.id !== req.params.id);
  save(); pushEvent("participant-deleted", {id:req.params.id}); res.json({ok:true});
});
app.post("/api/admin/reset", admin, (req,res) => {
  db.participants.forEach(p => { p.points=0; p.catches=0; });
  save(); pushEvent("reset", {}); res.json({ok:true});
});
app.put("/api/admin/settings", admin, (req,res) => {
  const b = req.body || {};
  if (b.theme && !["dark","pink","blue","green"].includes(b.theme)) return res.status(400).json({error:"Tema tidak dikenal."});
  if (b.title !== undefined) db.settings.title = cleanString(b.title, 48) || "CLODBOYYY GALATAMA LIVE";
  if (b.theme) db.settings.theme = b.theme;
  if (b.maxParticipants !== undefined) {
    const n = Number(b.maxParticipants);
    if (!Number.isInteger(n) || n < db.participants.length || n < 1 || n > 20) return res.status(400).json({error:"Maksimal peserta 1–20 dan tidak boleh di bawah jumlah peserta terdaftar."});
    db.settings.maxParticipants = n;
  }
  if (b.scoring) {
    const r = b.scoring.rarityPoints || {};
    const clean = {};
    for (const key of ["common","uncommon","rare","epic","legendary","mythical","secret"]) {
      const v = Number(r[key] ?? 0); if (!Number.isFinite(v) || v < 0 || v > 1000000) return res.status(400).json({error:"Nilai rarity harus angka 0–1.000.000."}); clean[key]=v;
    }
    const wm = Number(b.scoring.weightMultiplier ?? 0), pd = Number(b.scoring.priceDivisor ?? 0), mp = Number(b.scoring.minimumPoints ?? 0);
    if (![wm,pd,mp].every(Number.isFinite) || wm < 0 || pd < 0 || mp < 0) return res.status(400).json({error:"Pengaturan bobot/harga/minimum harus angka positif."});
    db.settings.scoring = { rarityPoints:clean, weightMultiplier:wm, priceDivisor:pd, minimumPoints:mp, allowNegative:false };
  }
  save(); pushEvent("settings-updated", db.settings); res.json(publicData());
});

// Bot webhook: POST /api/webhook/fish
app.post("/api/webhook/fish", webhookAuth, (req,res) => {
  const body = req.body || {};
  const eventId = cleanString(body.eventId || body.id, 100);
  const username = cleanString(body.username || body.robloxUsername, 20);
  const fishName = cleanString(body.fishName || body.fish, 64);
  const rarity = cleanString(body.rarity, 24).toLowerCase();
  if (!eventId || !username || !fishName || !rarity) return res.status(400).json({error:"Wajib mengirim eventId, username, fishName, dan rarity."});
  if (db.events.some(e => e.eventId === eventId)) return res.json({ok:true, duplicate:true, message:"Event sudah pernah diproses."});
  const participant = db.participants.find(p => p.username.toLowerCase() === username.toLowerCase());
  if (!participant) return res.status(404).json({error:"Peserta belum terdaftar di leaderboard.", username});
  const points = calcPoints(body);
  participant.points = Math.round((participant.points + points)*100)/100;
  participant.catches += 1;
  const event = { eventId, username:participant.username, fishName, rarity, weight:Number(body.weight)||0, price:Number(body.price)||0, points, totalPoints:participant.points, receivedAt:new Date().toISOString() };
  db.events.push(event); if (db.events.length > 5000) db.events = db.events.slice(-5000);
  save(); pushEvent("fish-catch", event);
  res.json({ok:true, awardedPoints:points, totalPoints:participant.points, participant:participant.username});
});

app.get("/health", (req,res) => res.json({ok:true, service:"CLODBOYYY GALATAMA LIVE"}));
app.get("*", (req,res) => res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT, () => console.log(`CLODBOYYY running on port ${PORT}`));
