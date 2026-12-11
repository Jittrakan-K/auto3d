// Builds a plan into a real B-rep solid with OpenCASCADE (replicad, WebAssembly).
// Same behaviour as app/cad_engine.py: each feature becomes primitive steps, and every
// step records the volume and centre of mass the SOLIDWORKS macro must reproduce.
import { holePoints } from "./plan.js?v=202612111830";

let R = null;
export function useKernel(replicad) { R = replicad; }

export class BuildError extends Error {
  constructor(featureId, message) {
    super(`${featureId}: ${message}`);
    this.featureId = featureId;
    this.detail = message;
  }
}

const PLANES = {
  Front: { x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] },
  Top: { x: [1, 0, 0], y: [0, 0, -1], n: [0, 1, 0] },
  Right: { x: [0, 0, -1], y: [0, 1, 0], n: [1, 0, 0] },
};
const AXES = { X: 0, Y: 1, Z: 2 };
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// ---------- sketch entities to closed loops ----------
const line = (a, b) => ({ t: "line", a: [...a], b: [...b] });
const arc = (c, a, b, ccw) => ({ t: "arc", c: [...c], a: [...a], b: [...b], ccw });
const circle = (c, r) => ({ t: "circle", c: [...c], r });
const polyline = (pts) => pts.map((p, i) => line(p, pts[(i + 1) % pts.length]));

export function loopsOf(e) {
  if (e.type === "rect") {
    const { cx: x, cy: y } = e, w = e.w / 2, h = e.h / 2;
    return [polyline([[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]])];
  }
  if (e.type === "circle") return [[circle([e.cx, e.cy], e.d / 2)]];
  if (e.type === "regular_polygon") {
    const r = e.d / 2, a0 = (e.angle_deg * Math.PI) / 180;
    return [polyline(Array.from({ length: e.sides }, (_, i) => {
      const a = a0 + (2 * Math.PI * i) / e.sides;
      return [e.cx + r * Math.cos(a), e.cy + r * Math.sin(a)];
    }))];
  }
  if (e.type === "slot") {
    const L = (e.length - e.width) / 2, Rr = e.width / 2, t = (e.angle_deg * Math.PI) / 180;
    const ux = Math.cos(t), uy = Math.sin(t), nx = -Math.sin(t), ny = Math.cos(t);
    const c1 = [e.cx + L * ux, e.cy + L * uy], c2 = [e.cx - L * ux, e.cy - L * uy];
    const p1 = [c1[0] + Rr * nx, c1[1] + Rr * ny], p2 = [c2[0] + Rr * nx, c2[1] + Rr * ny];
    const p3 = [c2[0] - Rr * nx, c2[1] - Rr * ny], p4 = [c1[0] - Rr * nx, c1[1] - Rr * ny];
    return [[arc(c1, p4, p1, true), line(p1, p2), arc(c2, p2, p3, true), line(p3, p4)]];
  }
  if (e.type === "profile") {
    const segs = [];
    let cur = [...e.start];
    for (const s of e.segments) {
      if (s.line_to) { segs.push(line(cur, s.line_to)); cur = [...s.line_to]; }
      else {
        if (Math.abs(dist2(s.center, cur) - dist2(s.center, s.arc_to)) > 0.01) {
          throw new Error(`arc center [${s.center}] is not equidistant from [${cur}] and [${s.arc_to}]`);
        }
        segs.push(arc(s.center, cur, s.arc_to, s.ccw));
        cur = [...s.arc_to];
      }
    }
    if (dist2(cur, e.start) > 1e-6) segs.push(line(cur, e.start));
    return [segs];
  }
  throw new Error(`unknown sketch entity ${e.type}`);
}

function arcPoint(s, frac) {
  const r = dist2(s.c, s.a);
  const a0 = Math.atan2(s.a[1] - s.c[1], s.a[0] - s.c[0]);
  const a1 = Math.atan2(s.b[1] - s.c[1], s.b[0] - s.c[0]);
  const tau = 2 * Math.PI;
  const sweep = s.ccw ? (((a1 - a0) % tau) + tau) % tau : -((((a0 - a1) % tau) + tau) % tau);
  const m = a0 + sweep * frac;
  return [s.c[0] + r * Math.cos(m), s.c[1] + r * Math.sin(m)];
}

// Points along a loop, used to sort loops into outlines and openings.
function samplePoly(loop) {
  if (loop.length === 1 && loop[0].t === "circle") {
    const s = loop[0];
    return Array.from({ length: 48 }, (_, i) => [s.c[0] + s.r * Math.cos((i / 48) * 2 * Math.PI), s.c[1] + s.r * Math.sin((i / 48) * 2 * Math.PI)]);
  }
  const pts = [];
  for (const s of loop) {
    if (s.t === "line") pts.push(s.a);
    else for (let i = 0; i < 16; i++) pts.push(arcPoint(s, i / 16));
  }
  return pts;
}
const polyArea = (p) => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
function inside(pt, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function makePlane(name, offset) {
  const d = PLANES[name];
  return { ...d, o: d.n.map((v) => v * offset) };
}
const world = (pl, p, z = 0) => [0, 1, 2].map((k) => pl.o[k] + p[0] * pl.x[k] + p[1] * pl.y[k] + z * pl.n[k]);

function wireOf(loop, pl, z = 0) {
  if (loop.length === 1 && loop[0].t === "circle") {
    const s = loop[0];
    return R.assembleWire([R.makeCircle(s.r, world(pl, s.c, z), pl.n)]);
  }
  return R.assembleWire(loop.map((s) => (s.t === "line"
    ? R.makeLine(world(pl, s.a, z), world(pl, s.b, z))
    : R.makeThreePointArc(world(pl, s.a, z), world(pl, arcPoint(s, 0.5), z), world(pl, s.b, z)))));
}

// Outlines with the loops nested directly inside them as openings.
function groupsOf(loops) {
  const polys = loops.map(samplePoly);
  const depth = polys.map((p, i) => polys.filter((q, j) => j !== i && polyArea(q) > polyArea(p) && inside(p[0], q)).length);
  return loops.flatMap((loop, i) => (depth[i] % 2 ? [] : [{
    outer: loop,
    holes: loops.filter((_, j) => depth[j] === depth[i] + 1 && inside(polys[j][0], polys[i])),
  }]));
}

function facesOf(loops, pl, z = 0) {
  const polys = loops.map(samplePoly);
  const depth = polys.map((p, i) => polys.filter((q, j) => j !== i && polyArea(q) > polyArea(p) && inside(p[0], q)).length);
  const faces = [];
  loops.forEach((loop, i) => {
    if (depth[i] % 2) return;
    const holes = loops.filter((_, j) => depth[j] === depth[i] + 1 && inside(polys[j][0], polys[i]));
    faces.push(R.makeFace(wireOf(loop, pl, z), holes.map((h) => wireOf(h, pl, z))));
  });
  return faces;
}

function fuseAll(shapes) {
  let out = shapes[0];
  for (const s of shapes.slice(1)) out = out.fuse(s);
  return out;
}

function prism(loops, pl, z0, z1, draftDeg) {
  if (draftDeg > 0) {
    // countersink: a cone from each circle, narrowing along the cut
    const shrink = Math.abs(z1 - z0) * Math.tan((draftDeg * Math.PI) / 180);
    return fuseAll(loops.map((loop) => {
      const s = loop[0];
      const top = R.assembleWire([R.makeCircle(s.r, world(pl, s.c, z0), pl.n)]);
      const bottom = R.assembleWire([R.makeCircle(Math.max(s.r - shrink, 1e-3), world(pl, s.c, z1), pl.n)]);
      return R.loft([top, bottom]);
    }));
  }
  const vec = new R.Vector(pl.n.map((v) => v * (z1 - z0)));
  const solid = (loop) => R.basicFaceExtrusion(R.makeFace(wireOf(loop, pl, z0)), vec);
  return fuseAll(groupsOf(loops).map(({ outer, holes }) => {
    let s = solid(outer);
    for (const h of holes) s = s.cut(solid(h));
    return s;
  }));
}

function bounds(shape) {
  const [[a, b, c], [d, e, f]] = shape.boundingBox.bounds;
  return [a, b, c, d, e, f].map((v) => round(v));
}

function massProps(shape) {
  const p = R.measureShapeVolumeProperties(shape);
  return { volume: p.volume, center: p.centerOfMass };
}

function solidCount(shape) {
  try { return shape.solids?.length ?? 1; } catch { return 1; }
}

function isValid(shape) {
  try {
    const oc = R.getOC();
    const a = new oc.BRepCheck_Analyzer(shape.wrapped, true, false);
    const ok = a.IsValid_2 ? a.IsValid_2() : a.IsValid_1 ? a.IsValid_1() : a.IsValid();
    a.delete?.();
    return ok;
  } catch {
    return true; // the analyzer is optional; volume checks still catch broken results
  }
}

function edgeSamples(edge, n = 24) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const p = edge.pointAt(i / n); pts.push([p.x, p.y, p.z]); }
  return pts;
}

function selectEdges(body, sel) {
  const edges = body.edges;
  const bb = body.boundingBox.bounds;
  const info = edges.map((e) => ({ e, type: e.geomType, pts: edgeSamples(e) }));
  const keep = ({ type, pts }) => {
    if (sel.kind === "line" && type !== "LINE") return false;
    if (sel.kind === "circle" && type !== "CIRCLE") return false;
    if (sel.parallel_to) {
      if (type !== "LINE") return false;
      const a = pts[0], b = pts[pts.length - 1];
      const len = dist3(a, b);
      if (Math.abs(Math.abs((b[AXES[sel.parallel_to]] - a[AXES[sel.parallel_to]]) / len) - 1) > 1e-6) return false;
    }
    if (sel.on) {
      const i = AXES[sel.on.axis];
      const at = sel.on.at === "max" ? bb[1][i] : sel.on.at === "min" ? bb[0][i] : Number(sel.on.at);
      if (!pts.every((p) => Math.abs(p[i] - at) < 1e-4)) return false;
    }
    return true;
  };
  let picked = info.filter(keep);
  if (sel.near && sel.near.length) {
    const pool = picked.length ? picked : info;
    const chosen = [];
    for (const pt of sel.near) {
      const best = pool.reduce((m, x) => {
        const d = Math.min(...edgeSamples(x.e, 96).map((p) => dist3(p, pt)));
        return d < m.d ? { d, x } : m;
      }, { d: Infinity, x: null }).x;
      if (best && !chosen.includes(best)) chosen.push(best);
    }
    picked = chosen;
  }
  return picked.map(({ e }) => { const p = e.pointAt(0.5); return [p.x, p.y, p.z]; });
}


// ---------- paths, sheet metal profiles, pattern transforms ----------
const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add2 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const unit2 = (a) => { const l = Math.hypot(a[0], a[1]); return [a[0] / l, a[1] / l]; };
const leftN = (d) => [-d[1], d[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const AXIS_VEC = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
export const PLANE_OF_AXIS = { Z: 0, Y: 1, X: 2 }; // macro plane index whose normal is this axis

// An open path (start, line_to / arc_to) as sketch segments.
function pathSegs(path) {
  const segs = [];
  let cur = [...path.start];
  for (const s of path.segments) {
    if (s.line_to) { segs.push(line(cur, s.line_to)); cur = [...s.line_to]; }
    else {
      if (Math.abs(dist2(s.center, cur) - dist2(s.center, s.arc_to)) > 0.01) throw new Error(`arc center [${s.center}] is not equidistant from [${cur}] and [${s.arc_to}]`);
      segs.push(arc(s.center, cur, s.arc_to, s.ccw));
      cur = [...s.arc_to];
    }
  }
  if (segs.some((g) => dist2(g.a, g.b) < 1e-9)) throw new Error("the path has a segment of zero length");
  return segs;
}

// Closed outline of a bent sheet: the path is one face, the thickness goes to `side`,
// each corner gets an inner bend radius r (r = 0 keeps sharp corners).
export function sheetLoop(pts, t, r, side) {
  const s = side === "right" ? -1 : 1;
  const n = pts.length;
  const d = pts.slice(1).map((p, i) => unit2(sub2(p, pts[i])));
  const off = (p, k) => add2(p, leftN(d[k]), s * t);
  const P = [], O = []; // segments along the path and along the offset face, both from the start
  let pc = [...pts[0]], oc = off(pts[0], 0);
  const lineTo = (L, from, to) => { L.push(line(from, to)); return [...to]; };
  for (let i = 1; i < n - 1; i++) {
    const d1 = d[i - 1], d2 = d[i];
    const cr = d1[0] * d2[1] - d1[1] * d2[0];
    const theta = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
    if (Math.abs(cr) < 1e-9 && theta < 1e-6) continue; // straight on
    if (theta > Math.PI - 1e-6) throw new Error(`the path folds back on itself at point ${i}`);
    if (r === 0) {
      // sharp corner: the offset face meets where the two offset lines cross
      const a = off(pts[i], i - 1), b = off(pts[i], i);
      const den = d1[0] * d2[1] - d1[1] * d2[0];
      const u = ((b[0] - a[0]) * d2[1] - (b[1] - a[1]) * d2[0]) / den;
      pc = lineTo(P, pc, pts[i]);
      oc = lineTo(O, oc, add2(a, d1, u));
      continue;
    }
    const left = cr > 0;
    const inside = left === (s > 0); // the thickness is on the inside of this bend
    const RP = inside ? r + t : r, RO = inside ? r : r + t;
    const k = RP * Math.tan(theta / 2);
    const T1 = add2(pts[i], d1, -k), T2 = add2(pts[i], d2, k);
    if (dist2(pts[i - 1], pts[i]) < k - 1e-9 || dist2(pts[i], pts[i + 1]) < k - 1e-9) {
      throw new Error(`bend radius ${r} is too large for the flange lengths at point ${i}`);
    }
    const ns = left ? leftN(d1) : [-leftN(d1)[0], -leftN(d1)[1]];
    const C = add2(T1, ns, RP);
    pc = lineTo(P, pc, T1); P.push(arc(C, T1, T2, left)); pc = [...T2];
    const O1 = add2(T1, leftN(d1), s * t), O2 = add2(T2, leftN(d2), s * t);
    oc = lineTo(O, oc, O1); O.push(arc(C, O1, O2, left)); oc = [...O2];
    if (Math.abs(dist2(C, O1) - RO) > 1e-6) throw new Error("internal: bend radius mismatch");
  }
  pc = lineTo(P, pc, pts[n - 1]);
  oc = lineTo(O, oc, off(pts[n - 1], n - 2));
  const back = O.slice().reverse().map((g) => (g.t === "line" ? line(g.b, g.a) : arc(g.c, g.b, g.a, !g.ccw)));
  return [...P, line(pc, oc), ...back, line(O[0].a, P[0].a)];
}

// Sketch points of a rib: the open line runs on to the edge of the part's box, and the side
// that adds less material is taken (that is the side facing the part).
// shortcut: the rib fills its side of the line up to the part's bounding box, which is right for
// gussets in corners; ribs inside pockets with gaps would need a true "up to next" extension.
function ribRegions(pts, pl, body) {
  const [lo, hi] = body.boundingBox.bounds;
  const corners = [];
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) corners.push([x, y, z]);
  const us = corners.map((c) => dot3(sub3(c, pl.o), pl.x)), vs = corners.map((c) => dot3(sub3(c, pl.o), pl.y));
  const box = [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)];
  const big = 4 * (box[2] - box[0] + box[3] - box[1]) + 100;
  const d0 = unit2(sub2(pts[1], pts[0])), d1 = unit2(sub2(pts[pts.length - 1], pts[pts.length - 2]));
  const a = add2(pts[0], d0, -big), b = add2(pts[pts.length - 1], d1, big);
  const line_ = [a, ...pts, b];
  return [1, -1].map((sg) => clipRect([...line_, add2(b, leftN(d1), sg * big), add2(a, leftN(d0), sg * big)], box));
}
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function clipRect(poly, [x0, y0, x1, y1]) {
  const edges = [[(p) => p[0] >= x0, (p, q) => [x0, p[1] + ((q[1] - p[1]) * (x0 - p[0])) / (q[0] - p[0])]],
    [(p) => p[0] <= x1, (p, q) => [x1, p[1] + ((q[1] - p[1]) * (x1 - p[0])) / (q[0] - p[0])]],
    [(p) => p[1] >= y0, (p, q) => [p[0] + ((q[0] - p[0]) * (y0 - p[1])) / (q[1] - p[1]), y0]],
    [(p) => p[1] <= y1, (p, q) => [p[0] + ((q[0] - p[0]) * (y1 - p[1])) / (q[1] - p[1]), y1]]];
  let out = poly;
  for (const [ins, cut] of edges) {
    const src = out; out = [];
    src.forEach((p, i) => {
      const q = src[(i + 1) % src.length];
      if (ins(p)) { out.push(p); if (!ins(q)) out.push(cut(p, q)); } else if (ins(q)) out.push(cut(p, q));
    });
  }
  return out.filter((p, i) => dist2(p, out[(i + 1) % out.length]) > 1e-9);
}

// Pattern instances as maps of a sketch step: translate, rotate in the sketch plane, or mirror.
function instances(f) {
  const out = [];
  if (f.kind === "linear") {
    const e1 = AXIS_VEC[f.axis], e2 = f.axis2 ? AXIS_VEC[f.axis2] : [0, 0, 0];
    for (let i = 0; i < f.count; i++) {
      for (let j = 0; j < (f.axis2 ? f.count2 : 1); j++) {
        if (i || j) out.push({ move: [0, 1, 2].map((k) => e1[k] * f.spacing * i + e2[k] * (f.spacing2 || 0) * j) });
      }
    }
  } else if (f.kind === "circular") {
    for (let i = 1; i < f.count; i++) out.push({ turn: (f.angle_deg * i * Math.PI) / 180, center: f.center });
  } else out.push({ mirror: AXIS_VEC[f.axis], at: f.at });
  return out;
}

function mapStep(s, T) {
  const pl = PLANES[s.plane];
  let fn, flip = false, offset = s.offset, direction = s.direction;
  if (T.move) {
    const du = dot3(T.move, pl.x), dv = dot3(T.move, pl.y);
    offset += dot3(T.move, pl.n);
    fn = (p) => [p[0] + du, p[1] + dv];
  } else if (T.turn !== undefined) {
    const cu = dot3(T.center, pl.x), cv = dot3(T.center, pl.y), c = Math.cos(T.turn), sn = Math.sin(T.turn);
    fn = (p) => [cu + (p[0] - cu) * c - (p[1] - cv) * sn, cv + (p[0] - cu) * sn + (p[1] - cv) * c];
  } else {
    const sx = dot3(T.mirror, pl.x), sy = dot3(T.mirror, pl.y), sz = dot3(T.mirror, pl.n);
    if (Math.abs(sz) > 0.5) {
      offset = 2 * T.at - offset;
      direction = { normal: "reverse", reverse: "normal" }[direction] || direction;
      fn = (p) => [...p];
    } else {
      flip = true;
      fn = Math.abs(sx) > 0.5 ? (p) => [2 * T.at * sx - p[0], p[1]] : (p) => [p[0], 2 * T.at * sy - p[1]];
    }
  }
  const loops = s.loops.map((loop) => loop.map((g) => (g.t === "line" ? line(fn(g.a), fn(g.b))
    : g.t === "circle" ? circle(fn(g.c), g.r) : arc(fn(g.c), fn(g.a), fn(g.b), flip ? !g.ccw : g.ccw))));
  const out = { ...s, loops, offset: round(offset, 9), direction, edge_points: [] };
  delete out.wizard;
  return out;
}

const vbName = (text, fallback) => (text || "").replace(/[^A-Za-z0-9 _.\-]/g, "").trim() || fallback;

function patternSteps(f, byId, name) {
  const src = f.features.map((id) => byId[id]);
  const proto = src.flatMap((g) => expand(g, byId));
  const out = [];
  for (const T of instances(f)) {
    for (const s of proto) {
      out.push({ ...mapStep(s, T), id: out.length ? `${f.id}_${out.length}` : f.id, name });
    }
  }
  const native = { type: "pattern", kind: f.kind, sources: proto.map((s) => vbName(s.name, s.id)) };
  if (f.kind === "linear") {
    Object.assign(native, { ax1: PLANE_OF_AXIS[f.axis], n1: f.count, s1: f.spacing, ax2: f.axis2 ? PLANE_OF_AXIS[f.axis2] : -1,
      n2: f.axis2 ? f.count2 : 1, s2: f.axis2 ? f.spacing2 : 0 });
  } else if (f.kind === "circular") {
    Object.assign(native, { axis: f.axis, center: f.center, n: f.count, step_deg: f.angle_deg });
  } else Object.assign(native, { plane: PLANE_OF_AXIS[f.axis], at: f.at });
  out[0].native = native;
  return out;
}

function expand(f, byId = {}) {
  const name = f.name || f.id;
  const loops = () => f.sketch.flatMap(loopsOf);
  const base = { id: f.id, name, plane: f.plane || "", offset: f.offset || 0, loops: [], depth: 0, through: false,
    direction: f.direction || "normal", draft_deg: 0, axis: null, angle_deg: 360, is_cut: false, size: 0, edge_points: [] };
  if (f.type === "extrude") return [{ ...base, kind: "extrude", loops: loops(), depth: f.depth }];
  if (f.type === "cut") return [{ ...base, kind: "cut", loops: loops(), depth: f.depth || 0, through: !!f.through }];
  if (f.type === "revolve") {
    return [{ ...base, kind: "revolve", offset: 0, loops: loops(), axis: [f.axis_a, f.axis_b], angle_deg: f.angle_deg, is_cut: !!f.cut }];
  }
  if (f.type === "hole") {
    const pts = holePoints(f);
    const out = [{ ...base, kind: "cut", loops: pts.map((p) => [circle(p, f.diameter / 2)]), depth: f.depth || 0, through: !!f.through,
      wizard: holeWizard(f, pts) }];
    if (f.cbore_d) {
      out.push({ ...base, id: `${f.id}_cbore`, kind: "cut", name: `${name} counterbore`, loops: pts.map((p) => [circle(p, f.cbore_d / 2)]), depth: f.cbore_depth });
    }
    if (f.csk_d) {
      const half = f.csk_angle_deg / 2;
      const h = (f.csk_d - f.diameter) / 2 / Math.tan((half * Math.PI) / 180);
      out.push({ ...base, id: `${f.id}_csk`, kind: "cut", name: `${name} countersink`, loops: pts.map((p) => [circle(p, f.csk_d / 2)]), depth: h, draft_deg: half });
    }
    return out;
  }
  if (f.type === "pattern") return patternSteps(f, byId, name);
  if (f.type === "rib") {
    return [{ ...base, kind: "extrude", direction: "both", depth: f.thickness, rib: f.points.map((p) => [...p]), native: { type: "rib", points: f.points } }];
  }
  if (f.type === "sheet_metal") {
    const pts = [f.path.start, ...f.path.segments.map((g) => g.line_to)];
    const loop = sheetLoop(pts, f.thickness, f.bend_radius, f.side);
    // SOLIDWORKS needs a bend radius above zero for a Base Flange; sharp corners stay a plain extrude.
    const native = f.bend_radius > 0 ? { type: "sheet", points: pts, t: f.thickness, r: f.bend_radius } : null;
    return [{ ...base, kind: "extrude", loops: [loop], depth: f.width, native }];
  }
  if (f.type === "sweep") {
    const step = { ...base, kind: "sweep", path: pathSegs(f.path), profile: f.profile };
    const pl = makePlane(step.plane, step.offset);
    const start = sweepStart(step, pl);
    // The profile is sketched on the base plane square to the path's first segment.
    const PP = Object.values(PLANES)[PLANE_OF_AXIS[start.axis]];
    const uv = (q) => [dot3(q, PP.x), dot3(q, PP.y)];
    const prof = f.profile.type === "rect"
      ? polyline(sweepRect(step, pl).map(uv))
      : [circle(uv(start.a), f.profile.d / 2), ...(f.profile.inner_d ? [circle(uv(start.a), f.profile.inner_d / 2)] : [])];
    step.native = { type: "sweep", fallback: false, start: { axis: start.axis, a: start.a }, profile: prof };
    return [step];
  }
  if (f.type === "loft") {
    return [{ ...base, kind: "loft", plane: f.sections[0].plane, native: { type: "loft", fallback: false },
      sections: f.sections.map((sec) => ({ offset: sec.offset, loops: sec.sketch.flatMap(loopsOf) })) }];
  }
  if (f.type === "fillet") return [{ ...base, kind: "fillet", size: f.radius }];
  if (f.type === "chamfer") return [{ ...base, kind: "chamfer", size: f.distance }];
  throw new Error(`unknown feature ${f.type}`);
}

// ---------- SOLIDWORKS Hole Wizard (JIS) ----------
const JIS_PITCH = { 1.6: 0.35, 2: 0.4, 2.5: 0.45, 3: 0.5, 4: 0.7, 5: 0.8, 6: 1, 8: 1.25, 10: 1.5, 12: 1.75, 14: 2, 16: 2, 20: 2.5, 24: 3 };
const SCREWS = Object.keys(JIS_PITCH).map(Number).sort((a, b) => a - b);
const mm = (v) => String(round(v, 3));

// Largest metric screw that passes through a hole of diameter d.
function screwFor(d) {
  // Holes smaller than any screw still use Hole Wizard: smallest size with the exact diameter.
  const s = SCREWS.filter((m) => m <= d - 0.05).pop() || SCREWS[0];
  return `M${s}`;
}

function threadName(t) {
  const m = t.trim().match(/^M(\d+(?:\.\d+)?)(?:\s*[xX×]\s*(\d+(?:\.\d+)?))?$/);
  if (!m) return null;
  const pitch = m[2] ? Number(m[2]) : JIS_PITCH[Number(m[1])];
  // SOLIDWORKS JIS sizes always show the pitch with a decimal: "M6x1.0", not "M6x1" (which Hole Wizard refuses)
  return pitch ? `M${m[1]}x${Number.isInteger(Number(pitch)) ? Number(pitch).toFixed(1) : Number(pitch)}` : null;
}

// What the macro needs to make this hole with Hole Wizard: type, JIS fastener, size, and
// where the holes start in model space (mm) with the drilling direction.
function holeWizard(f, pts) {
  const pl = PLANES[f.plane];
  if (!pl) return null;
  const sgn = f.direction === "reverse" ? -1 : 1;
  const dir = pl.n.map((v) => v * sgn);
  const at = pts.map(([u, v]) => [0, 1, 2].map((k) => round(pl.x[k] * u + pl.y[k] * v + pl.n[k] * (f.offset || 0), 6)));
  const w = { std: 9, through: !!f.through, end: f.end || "up_to_next", dia: f.diameter, depth: f.depth || 0, points: at, dir, vals: Array(12).fill(-1) };
  if (f.thread) {
    const size = threadName(f.thread);
    if (!size) return null;
    // Tapped hole: Value1 thread depth, Value7 cosmetic thread (with callout), Value8 thread end condition
    Object.assign(w, { type: 4, fastener: f.tap_type === "standard" ? 164 : 163, size, dia: -1, label: `JIS ${f.tap_type === "standard" ? "tapped" : "bottoming tapped"} hole ${size}` });
    w.vals[0] = f.through ? -1 : (f.thread_depth || -1);
    w.vals[6] = 1;
    w.vals[7] = f.through ? 2 : 0;
  } else if (f.cbore_d) {
    const size = f.screw || screwFor(f.diameter);
    if (!size) return null;
    Object.assign(w, { type: 0, fastener: 156, size, label: `JIS counterbore ${size}, Ø${mm(f.diameter)} with Ø${mm(f.cbore_d)} x ${mm(f.cbore_depth)}` });
    w.vals[0] = f.cbore_d; w.vals[1] = f.cbore_depth;
  } else if (f.csk_d) {
    const size = f.screw || screwFor(f.diameter);
    if (!size) return null;
    Object.assign(w, { type: 1, fastener: 158, size, label: `JIS countersink ${size}, Ø${mm(f.diameter)} with Ø${mm(f.csk_d)} x ${mm(f.csk_angle_deg)}°` });
    w.vals[0] = f.csk_d; w.vals[1] = -2; // angle, filled in by the macro writer in radians
    w.csk_angle_deg = f.csk_angle_deg;
  } else {
    const size = f.screw || screwFor(f.diameter);
    if (!size) return null;
    Object.assign(w, { type: 2, fastener: 161, size, label: `JIS hole Ø${mm(f.diameter)}` });
  }
  w.label += f.through ? (w.end === "through_all" ? ", through all" : ", up to next") : `, depth ${mm(f.depth)}`;
  return w;
}

function range(step, reach) {
  const length = step.through ? reach : step.depth;
  if (step.direction === "normal") return [0, length];
  if (step.direction === "reverse") return [0, -length];
  const half = step.through ? reach : step.depth / 2;
  return [-half, half];
}

// One fillet or chamfer on a set of edges; returns null when the kernel rejects it.
function finishOn(kind, body, points, size) {
  const pick = (e) => { const p = e.pointAt(0.5); const q = [p.x, p.y, p.z]; return points.some((m) => dist3(m, q) < 1e-6) ? size : null; };
  try {
    const out = kind === "fillet" ? body.fillet(pick) : body.chamfer(pick);
    if (!out || !isValid(out) || solidCount(out) > 1) return null;
    const v = massProps(out).volume;
    return v > 0 ? out : null;
  } catch { return null; }
}

// Fillets and chamfers are finishing features: when the whole set fails, keep the edges
// that work one by one instead of losing the part. Edges are re-found on the new body each time.
function finish(step, feature, body) {
  const points = selectEdges(body, feature.edges || {});
  if (!points.length) return { body, done: [], skipped: 0, none: true };
  const all = finishOn(step.kind, body, points, step.size);
  if (all) return { body: all, done: points, skipped: 0 };
  let cur = body;
  const done = [];
  // Straight edges and round edges usually fail for different reasons: try each set whole first.
  const kinds = selectEdges(body, { kind: "line" }).map(String);
  const sets = [points.filter((p) => kinds.includes(String(p))), points.filter((p) => !kinds.includes(String(p)))];
  const rest = [];
  for (const set of sets) {
    if (!set.length) continue;
    const near = set.map((pt) => selectEdges(cur, { near: [pt] })[0]).filter(Boolean);
    const out = near.length === set.length ? finishOn(step.kind, cur, near, step.size) : null;
    if (out) { cur = out; done.push(...set); } else rest.push(...set);
  }
  for (const pt of rest) {
    // the edge may have moved slightly after earlier chamfers; find the nearest one on the current body
    const near = selectEdges(cur, { near: [pt] })[0];
    if (!near || dist3(near, pt) > Math.max(step.size * 2, 0.05)) continue;
    const out = finishOn(step.kind, cur, [near], step.size);
    if (out) { cur = out; done.push(pt); } // the macro picks edges on the body before this step
  }
  return { body: cur, done, skipped: points.length - done.length };
}

function apply(step, feature, body) {
  if (step.kind === "fillet" || step.kind === "chamfer") {
    if (!body) throw new BuildError(step.id, "nothing to fillet yet");
    const r = finish(step, feature, body);
    step.edge_points = r.done.map((p) => p.map((v) => round(v, 6)));
    step.skipped = r.skipped;
    step.none = !!r.none;
    return r.body;
  }
  const pl = makePlane(step.plane, step.offset);
  if (step.kind === "revolve") {
    const [a, b] = step.axis.map((p) => world(pl, p));
    const dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const tool = fuseAll(facesOf(step.loops, pl).map((f) => R.revolution(f, a, dir, step.angle_deg)));
    if (!body) return tool;
    return step.is_cut ? body.cut(tool) : body.fuse(tool);
  }
  if (step.kind === "sweep") return addTool(body, sweepTool(step, pl));
  if (step.kind === "loft") {
    const wires = step.sections.map((sec) => {
      if (sec.loops.length !== 1) throw new Error("each loft section needs one closed outline");
      return wireOf(sec.loops[0], makePlane(step.plane, sec.offset));
    });
    return addTool(body, R.loft(wires, { ruled: false }));
  }
  if (step.rib) {
    if (!body) throw new BuildError(step.id, "a rib needs a part to stand on");
    const before = massProps(body).volume;
    let best = null;
    for (const region of ribRegions(step.rib, pl, body)) {
      if (region.length < 3) continue;
      try {
        const out = body.fuse(prism([polyline(region)], pl, -step.depth / 2, step.depth / 2, 0));
        const added = massProps(out).volume - before;
        if (added > 1e-6 && solidCount(out) === 1 && (!best || added < best.added)) best = { out, added, region };
      } catch { /* that side does not work */ }
    }
    if (!best) throw new BuildError(step.id, "the rib does not meet the part; check its plane, offset and points");
    step.loops = [polyline(best.region)];
    return best.out;
  }
  if (step.kind === "extrude") {
    const [z0, z1] = range(step, 0);
    const tool = prism(step.loops, pl, z0, z1, 0);
    return body ? body.fuse(tool) : tool;
  }
  if (step.kind === "cut") {
    if (!body) throw new BuildError(step.id, "cannot cut before a body exists");
    const [lo, hi] = body.boundingBox.bounds;
    const reach = 2 * dist3(lo, hi) + Math.abs(step.offset) + 1;
    const [z0, z1] = range(step, reach);
    return body.cut(prism(step.loops, pl, z0, z1, step.draft_deg));
  }
  throw new BuildError(step.id, `unknown step kind ${step.kind}`);
}

const addTool = (body, tool) => (body ? body.fuse(tool) : tool);

// Profile at the start of the path, square to its first (straight, axis-parallel) segment.
export function sweepStart(step, pl) {
  const g = step.path[0];
  if (g.t !== "line") throw new Error("the sweep path must start with a straight line");
  const a = world(pl, g.a), b = world(pl, g.b);
  const t = unit3(sub3(b, a));
  const axis = ["X", "Y", "Z"].find((k) => Math.abs(Math.abs(dot3(t, AXIS_VEC[k])) - 1) < 1e-9);
  if (!axis) throw new Error("the first segment of the sweep path must run along X, Y or Z, so SOLIDWORKS can place the profile");
  return { a, t, axis };
}
const unit3 = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Corners of a rect profile: w across the path in its plane, h along the plane's normal.
export function sweepRect(step, pl) {
  const { a, t } = sweepStart(step, pl);
  const u = cross3(t, pl.n), w = step.profile.w / 2, h = step.profile.h / 2;
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([p, q]) => [0, 1, 2].map((k) => a[k] + u[k] * p + pl.n[k] * q));
}

function sweepTool(step, pl) {
  const { a, t } = sweepStart(step, pl);
  const spine = R.assembleWire(step.path.map((g) => (g.t === "line"
    ? R.makeLine(world(pl, g.a), world(pl, g.b))
    : R.makeThreePointArc(world(pl, g.a), world(pl, arcPoint(g, 0.5)), world(pl, g.b)))));
  const go = (wire) => R.genericSweep(wire, spine, { transitionMode: "right", forceProfileSpineOthogonality: true });
  const pr = step.profile;
  if (pr.type === "rect") {
    const c = sweepRect(step, pl);
    return go(R.assembleWire(c.map((p, i) => R.makeLine(p, c[(i + 1) % 4]))));
  }
  const solid = go(R.assembleWire([R.makeCircle(pr.d / 2, a, t)]));
  return pr.inner_d ? solid.cut(go(R.assembleWire([R.makeCircle(pr.inner_d / 2, a, t)]))) : solid;
}

// Round holes in the finished part: full concave cylinders, one per axis
// (a counterbore and its hole share an axis and count once). Slot ends are half
// cylinders and do not count.
function countHoles(body) {
  try {
    const oc = R.getOC();
    const groups = new Map();
    for (const f of body.faces) {
      if (f.geomType !== "CYLINDRE") continue;
      const a = new oc.BRepAdaptor_Surface(f.wrapped, true);
      const cyl = a.Cylinder(), ax = cyl.Axis(), loc = ax.Location(), dir = ax.Direction();
      let d = [dir.X(), dir.Y(), dir.Z()];
      const p0 = [loc.X(), loc.Y(), loc.Z()];
      const span = Math.abs(a.LastUParameter() - a.FirstUParameter()), r = cyl.Radius();
      const u = (a.FirstUParameter() + a.LastUParameter()) / 2, v = (a.FirstVParameter() + a.LastVParameter()) / 2;
      const pt = new oc.gp_Pnt();
      a.D0(u, v, pt);
      const q = [pt.X(), pt.Y(), pt.Z()];
      [pt, loc, dir, ax, cyl, a].forEach((o) => o.delete?.());
      const n = f.normalAt(q);
      const t = (q[0] - p0[0]) * d[0] + (q[1] - p0[1]) * d[1] + (q[2] - p0[2]) * d[2];
      const toAxis = [p0[0] + t * d[0] - q[0], p0[1] + t * d[1] - q[1], p0[2] + t * d[2] - q[2]];
      if (n.x * toAxis[0] + n.y * toAxis[1] + n.z * toAxis[2] <= 0) continue; // a boss, not a hole
      const i = d.findIndex((c) => Math.abs(c) > 1e-6);
      if (d[i] < 0) d = d.map((c) => -c);
      const s0 = p0[0] * d[0] + p0[1] * d[1] + p0[2] * d[2];
      const foot = p0.map((c, k) => c - s0 * d[k]);
      const key = [...d, ...foot].map((c) => (Math.round(c * 100) / 100 || 0).toFixed(2)).join(",");
      const rKey = `${key}|${r.toFixed(3)}`;
      groups.set(rKey, (groups.get(rKey) || 0) + span);
    }
    const axes = new Map(); // axis -> smallest full radius on it (the hole, not its counterbore)
    for (const [k, span] of groups) {
      if (span <= 2 * Math.PI - 1e-3) continue;
      const [ax, r] = k.split("|");
      axes.set(ax, Math.min(axes.get(ax) ?? Infinity, Number(r)));
    }
    const sizes = new Map();
    for (const r of axes.values()) { const d = round(2 * r, 2); sizes.set(d, (sizes.get(d) || 0) + 1); }
    return { count: axes.size, sizes: [...sizes].sort((p, q) => p[0] - q[0]).map(([d, count]) => ({ d, count })) };
  } catch (e) { console.warn("hole count", e); return null; }
}

// Holes of the same kind that start on the same face become one feature, like one
// Hole Wizard feature with several positions in SOLIDWORKS. Only holes separated by
// other cuts are joined, so nothing that adds material is skipped over.
const HOLE_KEYS = ["plane", "offset", "direction", "diameter", "depth", "through", "cbore_d", "cbore_depth", "csk_d", "csk_angle_deg",
  "thread", "tap_type", "thread_depth", "screw", "end"];
function holeKey(f) {
  return JSON.stringify(HOLE_KEYS.map((k) => (typeof f[k] === "number" ? round(f[k], 6) : f[k] ?? null)));
}
function holeName(names, n) {
  const base = names[0].replace(/\s*\d+$/, "").trim();
  const same = names.every((x) => x.replace(/\s*\d+$/, "").trim() === base);
  return `${same ? base : names[0]} x${n}`;
}
export function mergeHoles(features, keep = new Set()) {
  const out = [];
  for (const f of features) {
    if (f.type === "hole" && !keep.has(f.id)) {
      const key = holeKey(f);
      let target = null;
      for (let i = out.length - 1; i >= 0; i--) {
        const g = out[i];
        if (g.type === "hole" && !keep.has(g.id) && holeKey(g) === key) { target = g; break; }
        if (g.type !== "hole" && g.type !== "cut") break; // material added in between: keep apart
      }
      if (target) {
        target.points = [...holePoints(target), ...holePoints(f)];
        delete target.bolt_circle; delete target.grid;
        target.merged = [...(target.merged || [target.name || target.id]), f.name || f.id];
        target.name = holeName(target.merged, target.points.length);
        continue;
      }
      out.push({ ...f });
    } else out.push(f);
  }
  return out;
}

// Every round hole goes to SOLIDWORKS as Hole Wizard: a cut made only of circles that goes
// through (or is at least half its diameter deep) becomes hole features, and a pattern or
// mirror of holes becomes more positions of those holes (joined with them by mergeHoles).
export function holesFirst(features) {
  const byId = Object.fromEntries(features.map((f) => [f.id, f]));
  const out = [];
  for (const f of features) {
    // shortcut: shallow round cuts (depth < d/2) stay cuts as pockets/spot faces, since Hole Wizard adds a drill point
    const round = f.type === "cut" && f.direction !== "both" && f.sketch.every((e) => e.type === "circle")
      && (f.through || f.sketch.every((e) => f.depth >= e.d / 2));
    if (round) {
      const sizes = [...new Set(f.sketch.map((e) => e.d))];
      sizes.forEach((d, k) => out.push({ id: k ? `${f.id}_d${k}` : f.id, type: "hole", name: f.name, plane: f.plane, offset: f.offset || 0,
        direction: f.direction, points: f.sketch.filter((e) => e.d === d).map((e) => [e.cx, e.cy]), diameter: d,
        ...(f.through ? { through: true, end: "up_to_next" } : { depth: f.depth }), from_cut: f.id }));
      continue;
    }
    if (f.type === "pattern") {
      const holes = f.features.filter((id) => byId[id]?.type === "hole" || out.some((g) => g.from_cut === id));
      const sources = out.filter((g) => g.type === "hole" && (holes.includes(g.id) || holes.includes(g.from_cut)));
      let n = 0;
      for (const h of sources) {
        const pts = holePoints(h);
        for (const T of instances(f)) {
          const m = mapStep({ plane: h.plane, offset: h.offset || 0, direction: h.direction || "normal", loops: pts.map((p) => [circle(p, 1)]) }, T);
          const g = { ...h, id: `${f.id}_h${n++}`, name: f.name || h.name, offset: m.offset, direction: m.direction, points: m.loops.map((l) => l[0].c) };
          delete g.bolt_circle; delete g.grid; delete g.from_cut;
          out.push(g);
        }
      }
      const rest = f.features.filter((id) => !holes.includes(id));
      if (rest.length) out.push({ ...f, features: rest });
      continue;
    }
    out.push(f);
  }
  return out;
}

export function build(plan) {
  if (!R) throw new Error("CAD kernel is not loaded");
  let body = null;
  const steps = [];
  const warnings = [];
  plan = { ...plan, features: holesFirst(plan.features) };
  const byId = Object.fromEntries(plan.features.map((f) => [f.id, f]));
  const keep = new Set(plan.features.flatMap((f) => (f.type === "pattern" ? f.features : [])));
  for (const feature of mergeHoles(plan.features, keep)) {
    let expanded;
    try { expanded = expand(feature, byId); } catch (e) { throw new BuildError(feature.id, e.message); }
    for (const step of expanded) {
      const before = body ? massProps(body).volume : 0;
      if ((step.kind === "fillet" || step.kind === "chamfer") && body) {
        let r;
        try { r = apply(step, feature, body); } catch (e) { if (e instanceof BuildError) throw e; r = body; step.edge_points = []; step.skipped = 1; }
        const word = step.kind === "fillet" ? `R${step.size}` : `C${step.size}`;
        if (step.none) warnings.push(`${step.name}: no edges matched, ${word} left off`);
        else if (!step.edge_points.length) warnings.push(`${step.name}: ${word} could not be applied, left off`);
        else if (step.skipped) warnings.push(`${step.name}: ${word} left off ${step.skipped} of ${step.skipped + step.edge_points.length} edges the kernel could not finish`);
        if (!step.edge_points.length) continue; // nothing changed; keep the body and leave this step out of the macro
        body = r;
        const { volume, center } = massProps(body);
        step.volume_after = round(volume);
        step.center_after = center.map((v) => round(v));
        step.bbox_after = bounds(body);
        steps.push(step);
        continue;
      }
      try {
        body = apply(step, feature, body);
      } catch (e) {
        if (e instanceof BuildError) throw e;
        throw new BuildError(step.id, `geometry failed: ${e.message || e}`);
      }
      if (!body || !isValid(body)) throw new BuildError(step.id, "result is not a valid solid");
      const { volume, center } = massProps(body);
      if (!(volume > 0)) throw new BuildError(step.id, "result has no volume");
      if ((step.kind === "cut" || step.is_cut) && Math.abs(volume - before) < 1e-6) {
        throw new BuildError(step.id, "this cut removed no material; check plane, direction and position");
      }
      if (step.kind === "extrude" && steps.length && Math.abs(volume - before) < 1e-6) {
        throw new BuildError(step.id, "this extrude added no material; it is fully inside the body");
      }
      const n = solidCount(body);
      if (n > 1) {
        // Say where the pieces are, so the plan can be corrected without guessing.
        let pieces = "";
        try {
          pieces = body.solids.slice(0, 4).map((p, i) => {
            const b = bounds(p);
            return `piece ${i + 1} X ${b[0]}..${b[3]}, Y ${b[1]}..${b[4]}, Z ${b[2]}..${b[5]}`;
          }).join("; ");
        } catch { /* sizes are optional */ }
        const hint = step.kind === "cut"
          ? "This cut goes all the way across the part. Check its depth (a V groove 90° wide w is w/2 deep), its plane and position, and whether it should really be a through cut"
          : "This feature does not touch the rest of the part. Check its plane, offset and direction";
        throw new BuildError(step.id, `the part split into ${n} separate bodies (${pieces}). ${hint}`);
      }
      step.volume_after = round(volume);
      step.center_after = center.map((v) => round(v));
      step.bbox_after = bounds(body);
      steps.push(step);
    }
  }
  const b = bounds(body);
  const { volume } = massProps(body);
  const holeInfo = countHoles(body);
  return {
    shape: body,
    steps,
    volume_mm3: round(volume, 3),
    bbox: b,
    size: [round(b[3] - b[0], 3), round(b[4] - b[1], 3), round(b[5] - b[2], 3)],
    mass_g: round((volume * plan.density_g_cm3) / 1000, 2),
    faces: body.faces.length,
    holes: holeInfo?.count ?? null,
    hole_sizes: holeInfo?.sizes ?? null,
    warnings,
  };
}

// STEP AP203 (CONFIG_CONTROL_DESIGN): the most widely read STEP schema, opened by SOLIDWORKS 2018.
const SCHEMA = { AP214: 4, AP203: 3, AP242: 5 };
export function stepBlob(result, name, schema = "AP203") {
  const oc = R.getOC();
  const r = R.GCWithScope();
  const doc = R.createAssembly([{ shape: result.shape, name, color: "#c8ced1" }]);
  const session = r(new oc.XSControl_WorkSession());
  const writer = r(new oc.STEPCAFControl_Writer(session, false));
  writer.SetColorMode(schema !== "AP203");
  writer.SetLayerMode(false);
  writer.SetNameMode(true);
  oc.Interface_Static.SetCVal("write.step.unit", "MM");
  oc.Interface_Static.SetIVal("write.surfacecurve.mode", 1);
  oc.Interface_Static.SetIVal("write.precision.mode", 0);
  oc.Interface_Static.SetIVal("write.step.assembly", 2);
  oc.Interface_Static.SetIVal("write.step.schema", SCHEMA[schema]);
  oc.Interface_Static.SetCVal("write.step.product.name", name);
  const file = "/export.step";
  const progress = r(new oc.Message_ProgressRange());
  if (!writer.Perform(doc.wrapped, file, progress)) throw new Error("writing the STEP file failed");
  const data = oc.FS.readFile(file);
  oc.FS.unlink(file);
  return new Blob([data], { type: "application/step" });
}

export async function verifyStep(blob, expected) {
  const shape = await R.importSTEP(blob);
  const volume = R.measureVolume(shape);
  const diff = (Math.abs(volume - expected) / expected) * 100;
  return { ok: diff < 0.01, volume_mm3: round(volume, 3), diff_percent: round(diff, 5) };
}

export function meshOf(result) {
  const mesh = result.shape.mesh({ tolerance: 0.05, angularTolerance: 0.15 });
  mesh.edges = result.shape.meshEdges({ tolerance: 0.05, angularTolerance: 0.15 }).lines;
  return mesh;
}
