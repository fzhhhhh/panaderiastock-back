const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const { openStock } = require("./stock");
const { createInMemoryRateLimiter } = require("./middleware/rateLimit");

function start() {
  const app = express();
  const folder = path.resolve(__dirname, "data");
  const memory = process.argv.includes("--memory");
  if (!memory) fs.mkdirSync(folder, { recursive: true });
  const stock = openStock(memory ? ":memory:" : path.join(folder, "demo.sqlite"));
  const port = Number(process.env.PANADERIAS_PORT || 4311);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    if (!["127.0.0.1", "localhost"].includes(req.hostname)) return res.sendStatus(403);
    if (req.headers.origin && req.headers.origin !== "http://" + req.headers.host) return res.sendStatus(403);
    next();
  });
  app.use("/api", express.json({ limit: "4kb" }), (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/stock/:branch", (req, res) => res.json(stock.snapshot(Number(req.params.branch))));
  app.post("/api/movimientos", createInMemoryRateLimiter({
    name: "movimientos", windowMs: 60000, limit: 120, keyGenerator: req => req.ip,
  }), (req, res) => {
    if (!req.is("application/json") || !req.body) return res.sendStatus(400);
    res.status(201).json(stock.move(req.body));
  });
  app.use("/api", (error, req, res, next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ mensaje: status >= 500 ? "No se pudo procesar el movimiento." :
      error.type ? "Solicitud incorrecta." : error.message });
  });
  app.listen(port, "127.0.0.1", () => console.log("Panaderías API · http://127.0.0.1:" + port));
}

start();
