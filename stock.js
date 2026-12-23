const { DatabaseSync } = require("node:sqlite");

const products = [
  ["1001", "Medialuna", 12, [96, 84, 54, 76]],
  ["1002", "Baguette", 8, [28, 14, 21, 8]],
  ["1003", "Pan de molde", 5, [4, 18, 20, 13]],
  ["1004", "Pan de campo", 6, [16, 5, 12, 10]],
  ["1005", "Palmerita", 12, [38, 45, 9, 24]],
  ["1006", "Cookie de chocolate", 10, [24, 36, 32, 6]],
];

const invalid = (message, status = 400) => Object.assign(new Error(message), { status });

function openStock(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS branches (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS products (code TEXT PRIMARY KEY, name TEXT NOT NULL, minimum INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS stock (
      branch INTEGER REFERENCES branches(id), code TEXT REFERENCES products(code),
      units INTEGER NOT NULL CHECK(units >= 0), PRIMARY KEY(branch, code)
    );
    CREATE TABLE IF NOT EXISTS movements (
      id INTEGER PRIMARY KEY, branch INTEGER NOT NULL, code TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('venta','ingreso','merma')),
      units INTEGER NOT NULL CHECK(units > 0), remaining INTEGER NOT NULL,
      created TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      FOREIGN KEY(branch,code) REFERENCES stock(branch,code)
    );
    CREATE TABLE IF NOT EXISTS movement_requests (
      request_id TEXT PRIMARY KEY NOT NULL,
      movement_id INTEGER NOT NULL UNIQUE REFERENCES movements(id)
    );
  `);
  function transaction(action) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  transaction(() => {
    if (db.prepare("SELECT 1 FROM branches LIMIT 1").get()) return;
    const branches = ["Centro", "Norte", "Sur", "Oeste"];
    branches.forEach((name, i) => db.prepare("INSERT INTO branches VALUES (?, ?)").run(i + 1, name));
    for (const [code, name, minimum, quantities] of products) {
      db.prepare("INSERT INTO products VALUES (?, ?, ?)").run(code, name, minimum);
      quantities.forEach((units, i) => db.prepare("INSERT INTO stock VALUES (?, ?, ?)").run(i + 1, code, units));
    }
  });

  function snapshot(branch) {
    const branches = db.prepare("SELECT * FROM branches ORDER BY id").all();
    if (!branches.some(b => b.id === branch)) throw invalid("Sucursal inexistente.");
    const items = db.prepare(`SELECT p.*, s.units FROM stock s JOIN products p USING(code)
      WHERE s.branch = ? ORDER BY p.code`).all(branch);
    const movements = db.prepare(`SELECT m.*, p.name FROM movements m JOIN products p USING(code)
      WHERE m.branch = ? ORDER BY m.id DESC LIMIT 50`).all(branch);
    return { branches, items, movements, branch };
  }

  function move({ requestId, branch, code, kind, units } = {}) {
    if (typeof requestId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId)) {
      throw invalid("Identificador de operación inválido.");
    }
    if (!Number.isSafeInteger(branch) || typeof code !== "string" ||
        !["venta", "ingreso", "merma"].includes(kind) ||
        !Number.isSafeInteger(units) || units <= 0 || units > 9999) {
      throw invalid("Revisá el producto, la operación y la cantidad.");
    }
    return transaction(() => {
      // Revisar antes del saldo: el primer intento pudo agotar el producto.
      const previous = db.prepare(`SELECT m.branch, m.code, m.kind, m.units
        FROM movement_requests r JOIN movements m ON m.id = r.movement_id
        WHERE r.request_id = ?`).get(requestId);
      if (previous) {
        if (previous.branch !== branch || previous.code !== code ||
            previous.kind !== kind || previous.units !== units) {
          throw invalid("El identificador ya pertenece a otra operación.", 409);
        }
        return snapshot(branch);
      }
      const item = db.prepare("SELECT units FROM stock WHERE branch = ? AND code = ?").get(branch, code);
      if (!item) throw invalid("No se encontró el producto en esta sucursal.", 404);
      const remaining = item.units + (kind === "ingreso" ? units : -units);
      if (remaining < 0) throw invalid("No hay stock suficiente para esta operación.", 409);
      db.prepare("UPDATE stock SET units = ? WHERE branch = ? AND code = ?").run(remaining, branch, code);
      const movement = db.prepare("INSERT INTO movements (branch, code, kind, units, remaining) VALUES (?, ?, ?, ?, ?)").run(branch, code, kind, units, remaining);
      db.prepare("INSERT INTO movement_requests VALUES (?, ?)").run(requestId, movement.lastInsertRowid);
      return snapshot(branch);
    });
  }

  return { snapshot, move, close: () => db.close() };
}

module.exports = { openStock };
