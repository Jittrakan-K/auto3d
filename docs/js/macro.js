// Writes the SOLIDWORKS macro (.swb). Same text as app/sw_macro.py, checked by tools/parity.mjs.
// It runs in SOLIDWORKS 2018 and newer and saves an SLDPRT in that version, with a Feature Tree.
let HELPERS = "", FEATURE_HELPERS = "";
export function useHelpers(text) { HELPERS = text; }
// Subs for pattern, mirror, rib, sheet metal, sweep and loft; added only to macros that use them,
// so a macro for the original feature set stays the same as the desktop app's.
export function useFeatureHelpers(text) { FEATURE_HELPERS = text; }
// Subs that turn the saved part into a 2D drawing (docs/assets/macro-drawing.bas); added only
// when the drawing is asked for, so the default macro still matches the desktop app's.
let DRAWING_HELPERS = "";
export function useDrawingHelpers(text) { DRAWING_HELPERS = text; }

const ascii = (text, fallback) => (text || "").replace(/[^A-Za-z0-9 _.\-]/g, "").trim() || fallback;

// Python repr(round(v, 12)), so the macro matches the desktop app digit for digit.
export function num(v) {
  let x = Number(Number(v).toFixed(12));
  if (Object.is(x, -0)) x = 0;
  if (Number.isInteger(x) && Math.abs(x) < 1e16) return x.toFixed(1);
  const a = Math.abs(x);
  if (a !== 0 && (a < 1e-4 || a >= 1e16)) {
    const [m, e] = x.toExponential().split("e");
    const n = Number(e);
    return `${m}e${n < 0 ? "-" : "+"}${String(Math.abs(n)).padStart(2, "0")}`;
  }
  return String(x);
}
const m = (mm) => num(Number(mm) / 1000);
const vb = (f) => (f ? "True" : "False");
const rad = (deg) => (deg * Math.PI) / 180;

function entity(s) {
  if (s.t === "line") return `    SkLine ${m(s.a[0])}, ${m(s.a[1])}, ${m(s.b[0])}, ${m(s.b[1])}`;
  if (s.t === "circle") return `    SkCircle ${m(s.c[0])}, ${m(s.c[1])}, ${m(s.r)}`;
  return `    SkArc ${m(s.c[0])}, ${m(s.c[1])}, ${m(s.a[0])}, ${m(s.a[1])}, ${m(s.b[0])}, ${m(s.b[1])}, ${s.ccw ? 1 : -1}`;
}
const expect = (s) => `${num(s.volume_after)}, ${num(s.center_after[0])}, ${num(s.center_after[1])}, ${num(s.center_after[2])}`;

// Hole Wizard call; falls back to the plain sketch cut written after it when SOLIDWORKS refuses.
function wizardLine(step, last) {
  const w = step.wizard;
  const vals = w.vals.map((v, k) => {
    if (v === -1) return "-1";
    if (w.type === 4) return k === 0 ? m(v) : String(v); // thread depth in metres; the rest are codes
    if (w.type === 1 && k === 1) return num(rad(w.csk_angle_deg));
    return m(v);
  }).join(",");
  const pts = w.points.map((p) => p.map(m).join(",")).join(";");
  const label = ascii(step.name, step.id);
  return `    If HoleWiz("${label}", ${w.type}, ${w.fastener}, "${w.size}", ${vb(w.through)}, ${w.end === "through_all" ? 1 : 2}, ` +
    `${w.dia === -1 ? "-1" : m(w.dia)}, ${w.through ? "0.0" : m(w.depth)}, "${vals}", "${pts}", ${num(w.dir[0])}, ${num(w.dir[1])}, ${num(w.dir[2])}, ${expect(last)}) Then\n` +
    "        WizFlag 1\n        Exit Sub\n    End If\n    WizFlag 0";
}

const PLANE_IDX = { Front: 0, Top: 1, Right: 2 };
const AX_IDX = { Z: 0, Y: 1, X: 2 };
const sketchOn = (idx, offset, segs) => [`    BeginSketch SidePlane(${idx}, ${m(offset)})`, ...segs.map(entity), "    nm = EndSketch()"];
const openLines = (pts) => pts.slice(1).map((p, i) => ({ t: "line", a: pts[i], b: p }));

// Native SOLIDWORKS feature for a step: the sketches it needs, then a call that returns
// True when SOLIDWORKS made it and it matches. When it is False the plain feature after it is built.
function nativeLines(step, last) {
  const n = step.native, label = ascii(step.name, step.id), idx = PLANE_IDX[step.plane];
  const pre = ["    Dim nm As String"];
  let call;
  if (n.type === "pattern") {
    const names = n.sources.join(";");
    if (n.kind === "linear") {
      call = `LinPattern("${label}", "${names}", ${n.ax1}, ${n.n1}, ${m(n.s1)}, ${n.ax2}, ${n.n2}, ${m(n.s2)}, ${expect(last)})`;
    } else if (n.kind === "circular") {
      const k = { X: 0, Y: 1, Z: 2 }[n.axis];
      const others = [0, 1, 2].filter((j) => j !== k); // the two planes that cross on the axis
      const pl = others.map((j) => [AX_IDX["XYZ"[j]], m(n.center[j])]).flat().join(", ");
      call = `CirPattern("${label}", "${names}", ${pl}, ${n.n}, ${num(rad(n.step_deg))}, ${expect(last)})`;
    } else {
      call = `MirPattern("${label}", "${names}", ${n.plane}, ${m(n.at)}, ${expect(last)})`;
    }
  } else if (n.type === "rib") {
    pre.push(...sketchOn(idx, step.offset, openLines(n.points)));
    call = `RibFeat("${label}", nm, ${m(step.depth)}, ${expect(last)})`;
  } else if (n.type === "sheet") {
    pre.push(...sketchOn(idx, step.offset, openLines(n.points)));
    call = `SheetFlange("${label}", nm, ${m(n.t)}, ${m(n.r)}, ${m(step.depth)}, ${step.direction === "both" ? 6 : 0}, ${expect(last)})`;
  } else if (n.type === "sweep") {
    pre.push("    Dim pathNm As String", ...sketchOn(idx, step.offset, step.path), "    pathNm = nm");
    const s = n.start, ax = AX_IDX[s.axis], at = s.a["XYZ".indexOf(s.axis)];
    pre.push(...sketchOn(ax, at, n.profile));
    call = `SweepFeat("${label}", nm, pathNm, ${expect(last)})`;
  } else if (n.type === "loft") {
    pre.push("    Dim names As String");
    for (const sec of step.sections) pre.push(...sketchOn(idx, sec.offset, sec.loops.flat()), '    names = names & nm & ";"');
    call = `LoftFeat("${label}", names, ${expect(last)})`;
  }
  if (n.fallback === false) return [...pre, `    If Not ${call} Then Problems = Problems & "${label} (make this feature by hand in SOLIDWORKS)" & vbCrLf`].join("\n");
  return [...pre, `    If ${call} Then`, "        WizFlag 1", "        Exit Sub", "    End If", "    WizFlag 0"].join("\n");
}

function stepSub(i, step, steps) {
  const label = ascii(step.name, step.id);
  const lines = [`Sub Step${i}()`];
  const group = steps.filter((s) => s === step || s.id.startsWith(`${step.id}_`));
  if (step.wizard) {
    lines.push(wizardLine(step, group[group.length - 1]));
  } else if (step.native) {
    lines.push(nativeLines(step, group[group.length - 1]));
    if (step.native.fallback === false) { lines.push("End Sub"); return lines.join("\n"); }
  } else if (steps.some((s) => (s.wizard || s.native) && step.id.startsWith(`${s.id}_`))) {
    lines.push("    If WizFlag() Then Exit Sub"); // already made by Hole Wizard or the native feature
  }
  if (step.kind === "fillet" || step.kind === "chamfer") {
    lines.push("    Part.ClearSelection2 True");
    for (const [x, y, z] of step.edge_points) lines.push(`    PickEdge ${m(x)}, ${m(y)}, ${m(z)}`);
    lines.push(`    ${step.kind === "fillet" ? "FinishFillet" : "FinishChamfer"} "${label}", ${m(step.size)}, ${expect(step)}`);
  } else {
    const idx = { Front: 0, Top: 1, Right: 2 }[step.plane];
    if (!step.native) lines.push("    Dim nm As String");
    lines.push(`    BeginSketch OffsetPlane(${idx}, ${m(Math.max(step.offset, 0))})`);
    for (const loop of step.loops) for (const s of loop) lines.push(entity(s));
    if (step.axis) {
      const [[ax, ay], [bx, by]] = step.axis;
      lines.push(`    SkCenterLine ${m(ax)}, ${m(ay)}, ${m(bx)}, ${m(by)}`);
    }
    lines.push("    nm = EndSketch()");
    if (step.kind === "revolve") {
      lines.push(`    Revolve "${label}", nm, ${vb(step.is_cut)}, ${num(rad(step.angle_deg))}, ${expect(step)}`);
    } else {
      const isCut = step.kind === "cut", both = step.direction === "both";
      const [sd, t1, t2] = isCut && step.through && both ? [false, 1, 1]
        : isCut && step.through ? [true, 1, 0] : both ? [true, 6, 0] : [true, 0, 0];
      const depth = step.through ? "0.01" : m(step.depth);
      const [t0, start] = step.offset < 0 ? [3, m(Math.abs(step.offset))] : [0, "0.0"];
      lines.push(`    Solid "${label}", nm, ${vb(isCut)}, ${vb(sd)}, ${t1}, ${t2}, ${depth}, ${num(rad(step.draft_deg))}, ${t0}, ${start}, ` +
        `${vb(step.direction === "reverse")}, ${expect(step)}`);
    }
  }
  lines.push("End Sub");
  return lines.join("\n");
}

export function render(steps, partName, { drawing = false } = {}) {
  const fileName = ascii(partName, "AutoDesign_Part").replaceAll(" ", "_");
  const calls = steps.map((_, i) => `    Step${i + 1}`).join("\n");
  const subs = steps.map((s, i) => stepSub(i + 1, s, steps)).join("\n\n");
  const head = `' AUTO DESIGN 3D macro for SOLIDWORKS 2018 (build 2026-12-11c)
' Tools > Macro > Run, choose this .swb file (or paste it into a new macro).
' It builds the part, then saves ${fileName}.SLDPRT next to this macro.
Option Explicit
Dim swApp As Object
Dim Part As Object
Dim fm As Object
Dim sm As Object
Dim Planes(2) As Object
Dim Problems As String
Dim CurPlane As Long
Dim Kox As Double, Koy As Double, Kux As Double, Kuy As Double, Kvx As Double, Kvy As Double, KMir As Long
Dim EdgePts As String, VolAdj As Double

Sub main()
    Dim tpl As String, folder As String, target As String
    Set swApp = Application.SldWorks
    tpl = swApp.GetUserPreferenceStringValue(8)
    If tpl = "" Then tpl = swApp.GetDocumentTemplate(1, "", 0, 0, 0)
    Set Part = swApp.NewDocument(tpl, 0, 0, 0)
    If Part Is Nothing Then
        MsgBox "Cannot create a new part. Set the default part template in System Options."
        Exit Sub
    End If
    Set fm = Part.FeatureManager
    Set sm = Part.SketchManager
    If Not FindPlanes() Then
        MsgBox "Front, Top and Right planes were not found in the template."
        Exit Sub
    End If
${calls}
    DefineAllSketches
    Part.ClearSelection2 True
    Part.EditRebuild3
    folder = swApp.GetCurrentMacroPathFolder
    target = folder & "\\${fileName}.SLDPRT"
    Part.SaveAs3 target, 0, 1
${drawing ? `    target = target & vbCrLf & MakeDrawing(Part, "${ascii(partName, fileName)}")\n` : ""}    If Problems = "" Then
        MsgBox "Done. All features match the STEP model." & vbCrLf & target
    Else
        MsgBox "Saved, but check these features:" & vbCrLf & Problems & vbCrLf & target
    End If
End Sub
`;
  const extra = (steps.some((s) => s.native) ? "\n" + FEATURE_HELPERS : "") + (drawing ? "\n" + DRAWING_HELPERS : "");
  return crlf(head + "\n" + subs + "\n" + HELPERS + extra);
}

const crlf = (text) => text.split(/\r\n|\n|\r/).filter((_, i, a) => !(i === a.length - 1 && _ === "")).join("\r\n") + "\r\n";

// Stand-alone macro: makes the drawing of the part open in SOLIDWORKS, or of a STEP / SLDPRT
// file it asks for (any part, also one from a supplier).
export function drawingMacro() {
  return crlf(`' AUTO3D drawing macro for SOLIDWORKS 2018 (build 2026-12-11h)
' Makes a 2D drawing (.SLDDRW) of a STEP or SOLIDWORKS part, with your company template.
' Tools > Macro > Run and choose this .swb file (or paste it into a .swp on a toolbar button).
' With a part open it draws that part; otherwise it asks for a .SLDPRT, .STEP or .STP file.
' The drawing and a PDF of it are saved next to the part.
Option Explicit
Dim swApp As Object

Sub main()
    Dim mdl As Object, nm As String
    Set swApp = Application.SldWorks
    Set mdl = swApp.ActiveDoc
    If Not mdl Is Nothing Then
        If mdl.GetType <> 1 Then Set mdl = Nothing
    End If
    If mdl Is Nothing Then Set mdl = OpenForDrawing()
    If mdl Is Nothing Then
        If MsgBox("Change the drawing template or the name for DSGN./DRW.?", vbYesNo, "AUTO3D drawing") = vbYes Then
            DrwTemplate True
            DrwName True
        End If
        Exit Sub
    End If
    nm = Mid(mdl.GetPathName, InStrRev(mdl.GetPathName, "\\") + 1)
    If InStrRev(nm, ".") > 0 Then nm = Left(nm, InStrRev(nm, ".") - 1)
    MsgBox MakeDrawing(mdl, nm)
End Sub
` + "\n" + DRAWING_HELPERS);
}
