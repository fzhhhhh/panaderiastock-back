const { randomUUID } = require("node:crypto");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openStock } = require("./stock");

function setup(t) {
  const db = openStock(":memory:");
  t.after(db.close);
  return db;
}

test("reintentar tras reiniciar conserva un solo movimiento aunque se agotó el stock", t => {
  const dir = mkdtempSync(join(tmpdir(), "pana-stock-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "test.sqlite");
  const sale = { requestId: randomUUID(), branch: 1, code: "1003", kind: "venta", units: 4 };
  const first = openStock(file);
  try { first.move(sale); } finally { first.close(); }
  const db = openStock(file);
  try {
    const result = db.move(sale);
    assert.equal(result.movements.length, 1);
    assert.equal(result.items[2].units, 0);
  } finally { db.close(); }
});

test("un reintento conserva el saldo actual y una nueva confirmación sí cuenta", t => {
  const db = setup(t);
  for (const kind of ["venta", "ingreso", "merma"]) {
    const op = { requestId: randomUUID(), branch: 1, code: "1001", kind, units: 2 };
    const first = db.move(op);
    const second = db.move({ ...op, requestId: randomUUID() });
    assert.equal(second.items[0].units - first.items[0].units, kind === "ingreso" ? 2 : -2);
    assert.deepEqual(db.move(op), second);
  }
  assert.equal(db.snapshot(1).movements.length, 6);
});

test("rechaza claves inválidas o reutilizadas para otro movimiento", t => {
  const db = setup(t);
  const op = { branch: 1, code: "1001", kind: "venta", units: 1 };
  assert.throws(() => db.move(op), { status: 400 });
  assert.throws(() => db.move({ ...op, requestId: "123" }), { status: 400 });
  op.requestId = randomUUID();
  const result = db.move(op);
  for (const change of [{ branch: 2 }, { code: "1002" }, { kind: "ingreso" }, { units: 2 }]) {
    assert.throws(() => db.move({ ...op, ...change }), { status: 409 });
  }
  assert.deepEqual(db.snapshot(1), result);
  assert.equal(db.snapshot(2).movements.length, 0);
});

test("vender en Centro no modifica las demás sucursales", t => {
  const db = setup(t);
  const initial = [1, 2, 3, 4].map(id => db.snapshot(id));
  const result = db.move({ requestId: randomUUID(), branch: 1, code: "1001", kind: "venta", units: 6 });
  assert.equal(result.items[0].units, initial[0].items[0].units - 6);
  assert.equal(result.movements[0].remaining, result.items[0].units);
  for (const id of [2, 3, 4]) assert.deepEqual(db.snapshot(id), initial[id - 1]);
});

test("ingreso y merma dejan historial y saldo", t => {
  const db = setup(t);
  const start = db.snapshot(2).items[1].units;
  db.move({ requestId: randomUUID(), branch: 2, code: "1002", kind: "ingreso", units: 30 });
  const result = db.move({ requestId: randomUUID(), branch: 2, code: "1002", kind: "merma", units: 2 });
  assert.equal(result.items[1].units, start + 28);
  assert.deepEqual(result.movements.map(m => m.kind), ["merma", "ingreso"]);
});

test("venta sin stock y datos inválidos no modifican el saldo ni el historial", t => {
  const db = setup(t);
  const before = db.snapshot(1);
  for (const change of [{ units: 999 }, { units: 0 }, { units: -1 }, { units: 1.2 }, { code: "999" }, { branch: 7 }, { kind: "otro" }]) {
    assert.throws(() => db.move({ requestId: randomUUID(), branch: 1, code: "1001", kind: "venta", units: 2, ...change }));
  }
  assert.deepEqual(db.snapshot(1), before);
});
