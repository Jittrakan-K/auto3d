// Builds one small part for each feature type added after the first release and checks the
// volume against the value worked out by hand. Run: cd tools && npm install && node features.mjs
import opencascade from "replicad-opencascadejs";
import * as R from "replicad";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const P = await import(new URL("../docs/js/plan.js", import.meta.url));
// same module instances as ai.js, which imports with a cache-busting query
const ver = fs.readFileSync(`${root}docs/js/ai.js`, "utf8").match(/cad\.js\?v=(\d+)/)[1];
const E = await import(new URL(`../docs/js/cad.js?v=${ver}`, import.meta.url));
const M = await import(new URL("../docs/js/macro.js", import.meta.url));
const A = await import(new URL("../docs/js/ai.js", import.meta.url));
const wasm = fileURLToPath(new URL("./node_modules/replicad-opencascadejs/dist/replicad_single.wasm", import.meta.url));
R.setOC(await opencascade({ locateFile: () => wasm }));
E.useKernel(R);
M.useHelpers(fs.readFileSync(`${root}docs/assets/macro-helpers.bas`, "utf8"));
M.useFeatureHelpers(fs.readFileSync(`${root}docs/assets/macro-features.bas`, "utf8"));
M.useDrawingHelpers(fs.readFileSync(`${root}docs/assets/macro-drawing.bas`, "utf8"));

const PI = Math.PI;
const plate = (L, W, T) => ({ id: "F1", type: "extrude", name: "Plate", plane: "Top", sketch: [{ type: "rect", cx: L / 2, cy: -W / 2, w: L, h: W }], depth: T });
const hole = (id, pts, d, T) => ({ id, type: "hole", name: "Hole", plane: "Top", offset: T, direction: "reverse", points: pts, diameter: d, through: true });
const cases = [
  ["linear pattern 4 x 2", [plate(100, 50, 10), hole("F2", [[10, -10]], 5, 10),
    { id: "F3", type: "pattern", name: "Hole pattern", kind: "linear", features: ["F2"], axis: "X", count: 4, spacing: 20, axis2: "Z", count2: 2, spacing2: 20 }],
    100 * 50 * 10 - 8 * PI * 6.25 * 10, 8],
  ["circular pattern 6", [{ id: "F1", type: "extrude", name: "Disk", plane: "Top", sketch: [{ type: "circle", d: 100 }], depth: 10 },
    hole("F2", [[40, 0]], 8, 10), { id: "F3", type: "pattern", name: "Bolt holes", kind: "circular", features: ["F2"], axis: "Y", count: 6 }],
    PI * 2500 * 10 - 6 * PI * 16 * 10, 6],
  ["mirror", [{ id: "F1", type: "extrude", name: "Plate", plane: "Top", sketch: [{ type: "rect", w: 100, h: 50 }], depth: 10 },
    { id: "F2", type: "cut", name: "Pocket", plane: "Top", offset: 10, direction: "reverse", sketch: [{ type: "rect", cx: 30, w: 10, h: 10 }], depth: 3 },
    { id: "F3", type: "pattern", name: "Mirror pocket", kind: "mirror", features: ["F2"], axis: "X", at: 0 }],
    100 * 50 * 10 - 2 * 300, 0],
  ["rib in a corner", [{ id: "F1", type: "extrude", name: "Angle", plane: "Front", sketch: [{ type: "profile", start: [0, 0], segments: [{ line_to: [40, 0] }, { line_to: [40, 5] }, { line_to: [5, 5] }, { line_to: [5, 40] }, { line_to: [0, 40] }] }], depth: 30 },
    { id: "F2", type: "rib", name: "Gusset", plane: "Front", offset: 15, points: [[5, 25], [25, 5]], thickness: 4 }],
    (40 * 5 + 35 * 5) * 30 + 200 * 4, 0],
  ["sweep, round bar with a bend", [{ id: "F1", type: "sweep", name: "Bar", plane: "Front", path: { start: [0, 0], segments: [{ line_to: [0, 50] }, { arc_to: [20, 70], center: [20, 50], ccw: false }, { line_to: [60, 70] }] }, profile: { type: "circle", d: 10 }}],
    PI * 25 * (50 + (PI * 20) / 2 + 40), 0],
  ["sweep, tube", [{ id: "F1", type: "sweep", name: "Tube", plane: "Front", path: { start: [0, 0], segments: [{ line_to: [0, 50] }] }, profile: { type: "circle", d: 10, inner_d: 6 } }],
    PI * (25 - 9) * 50, 0],
  ["loft, square to square", [{ id: "F1", type: "loft", name: "Frustum", sections: [
    { plane: "Top", offset: 0, sketch: [{ type: "rect", w: 40, h: 40 }] }, { plane: "Top", offset: 30, sketch: [{ type: "rect", w: 20, h: 20 }] }] }],
    (30 / 3) * (1600 + 400 + 800), 0],
  ["sheet metal L, sharp", [{ id: "F1", type: "sheet_metal", name: "Bracket", plane: "Front", path: { start: [0, 8], segments: [{ line_to: [0, 0] }, { line_to: [8, 0] }] }, thickness: 1, width: 6 }],
    15 * 6, 0],
  ["sheet metal L, R1", [{ id: "F1", type: "sheet_metal", name: "Bracket", plane: "Front", path: { start: [0, 8], segments: [{ line_to: [0, 0] }, { line_to: [8, 0] }] }, thickness: 1, bend_radius: 1, width: 6 }],
    (12 + (3 * PI) / 4) * 6, 0],
];
let bad = 0;
for (const [label, features, vol, holes] of cases) {
  const raw = { name: "T", features, check: holes ? { holes } : undefined };
  const t = A.tryBuild(raw);
  if (t.error) { bad++; console.log("FAIL", label, t.error); continue; }
  const r = t.result, dv = Math.abs(r.volume_mm3 - vol) / vol;
  const macro = M.render(r.steps, "T");
  const ok = dv < 1e-4 && !t.mismatch.length && /End Sub/.test(macro);
  if (!ok) bad++;
  console.log(ok ? "ok  " : "FAIL", label, "volume", r.volume_mm3, "expected", +vol.toFixed(3), "holes", r.holes, t.mismatch.join("; "));
}
// Every round hole is made by Hole Wizard: patterns of holes and through cuts of circles included.
for (const [label, features, nHoles] of [
  ["pattern of holes", [plate(100, 50, 10), hole("F2", [[10, -10]], 5, 10),
    { id: "F3", type: "pattern", name: "Hole pattern", kind: "linear", features: ["F2"], axis: "X", count: 4, spacing: 20 },
    { id: "F4", type: "pattern", name: "Mirror holes", kind: "mirror", features: ["F2"], axis: "Z", at: 25 }], 5],
  ["through cut of circles", [plate(100, 50, 10), { id: "F2", type: "cut", name: "Holes", plane: "Top", offset: 10, direction: "reverse", through: true,
    sketch: [{ type: "circle", cx: 20, cy: -20, d: 6 }, { type: "circle", cx: 50, cy: -20, d: 6 }, { type: "circle", cx: 80, cy: -20, d: 8 }] }], 3],
]) {
  const t = A.tryBuild({ name: "T", features });
  const cuts = t.result?.steps.filter((s) => s.kind === "cut") || [];
  const ok = !t.error && cuts.length && cuts.every((s) => s.wizard) && t.result.holes === nHoles;
  if (!ok) bad++;
  console.log(ok ? "ok  " : "FAIL", label, "->", t.error || cuts.map((s) => `${s.name}${s.wizard ? " (Hole Wizard)" : " (sketch)"}`).join(", "), "holes", t.result?.holes);
}
// JIS thread sizes as SOLIDWORKS names them: whole pitches keep ".0".
for (const [thread, want] of [["M6", "M6x1.0"], ["M6x1", "M6x1.0"], ["M6x1.0", "M6x1.0"], ["M16", "M16x2.0"], ["M8", "M8x1.25"], ["M4x0.7", "M4x0.7"]]) {
  const t = A.tryBuild({ name: "T", features: [plate(40, 40, 20), { ...hole("F2", [[20, -20]], 3, 20), thread }] });
  const got = t.result?.steps.find((s) => s.wizard)?.wizard.size;
  if (got !== want) bad++;
  console.log(got === want ? "ok  " : "FAIL", "thread", thread, "->", got || t.error);
}
// The drawing check: hole sizes read off the drawing are compared with the part.
{
  const raw = { name: "T", features: [plate(100, 50, 10), hole("F2", [[10, -10], [30, -10]], 5, 10)], check: { size: [100, 10, 50], holes: 2, hole_sizes: [{ d: 5, count: 1 }, { d: 6, count: 1 }] } };
  const t = A.tryBuild(raw);
  const hit = t.mismatch.some((m) => /Ø6/.test(m));
  if (!hit) bad++;
  console.log(hit ? "ok  " : "FAIL", "drawing check flags a wrong hole size:", t.mismatch.join("; "));
}
// Bad plans are refused with a message the AI can act on.
for (const [label, features, want] of [
  ["pattern of a later feature", [plate(10, 10, 2), { id: "F2", type: "pattern", kind: "linear", features: ["F3"], axis: "X", count: 2, spacing: 3 }, hole("F3", [[2, -2]], 1, 2)], /earlier feature/],
  ["circular pattern on the wrong axis", [plate(10, 10, 2), hole("F2", [[2, -2]], 1, 2), { id: "F3", type: "pattern", kind: "circular", features: ["F2"], axis: "X", count: 3 }], /axis must be Y/],
]) {
  const t = A.tryBuild({ name: "T", features });
  const ok = t.error && want.test(t.error);
  if (!ok) bad++;
  console.log(ok ? "ok  " : "FAIL", label, "->", (t.error || "built").split("\n").pop());
}
// The 2D drawing: added only when asked for, and its VBA blocks are balanced
// (SOLIDWORKS is not available here, so this is a structure check, not a run).
function vbaProblems(text) {
  const stack = [], out = [], defs = new Set();
  for (const raw of text.split("\r\n")) {
    const l = raw.replace(/'.*$/, "").trim();
    let m;
    if ((m = l.match(/^(?:Private |Public )?(Sub|Function) (\w+)/))) { defs.add(m[2]); stack.push(m[1]); }
    else if ((m = l.match(/^End (Sub|Function|If|With)$/))) { if (stack.pop() !== m[1]) out.push(`unbalanced ${l}`); }
    else if (/^If .* Then$/.test(l)) stack.push("If");
    else if (/^(For|Do)\b/.test(l)) stack.push(l.split(" ")[0]);
    else if (/^Next\b/.test(l)) { if (stack.pop() !== "For") out.push(`unbalanced ${l}`); }
    else if (/^Loop\b/.test(l)) { if (stack.pop() !== "Do") out.push(`unbalanced ${l}`); }
    else if (/^(Const|Dim) /.test(l) && stack.length === 0 && defs.size) out.push(`module-level line after a procedure: ${l}`);
  }
  if (stack.length) out.push(`not closed: ${stack.join(", ")}`);
  // GetOpenFileName's OpenOptions is ByRef Long: a literal there is error 13 in SOLIDWORKS 2018.
  if (/GetOpenFileName\((?:[^"()]|"[^"]*")*?,\s*\d+\s*,\s*\w+\s*,\s*\w+\s*\)/.test(text.replace(/ _\r\n\s*/g, " "))) out.push("GetOpenFileName gets a literal OpenOptions");
  for (const call of text.matchAll(/\b(Drw\w+|MakeDrawing)\b/g)) if (!defs.has(call[1])) out.push(`calls undefined ${call[1]}`);
  return [...new Set(out)];
}
{
  const t = A.tryBuild({ name: "Base plate", features: [plate(100, 50, 10), hole("F2", [[10, -10]], 5, 10)] });
  const plain = M.render(t.result.steps, "Base plate"), withDrw = M.render(t.result.steps, "Base plate", { drawing: true });
  const probs = [...vbaProblems(withDrw), ...vbaProblems(M.drawingMacro()),
    ...vbaProblems(fs.readFileSync(`${root}docs/assets/AUTO_DESIGN_3D.swb`, "utf8").replace(/\r?\n/g, "\r\n"))];
  const ok = !/MakeDrawing/.test(plain) && /MakeDrawing\(Part, "Base plate"\)/.test(withDrw) && !probs.length;
  if (!ok) bad++;
  console.log(ok ? "ok  " : "FAIL", "2D drawing macro", probs.join("; "));
}
console.log(bad ? `${bad} failure(s)` : "all feature checks passed");
process.exit(bad ? 1 : 0);
