' ---------- 2D drawing (.SLDDRW) from the part ----------
' Front, top and right views (hidden lines shown), an isometric view, the model's dimensions,
' Hole Wizard callouts, centre marks and centre lines, and the title block filled from the
' part's custom properties. The drawing template is chosen once on this PC and remembered.
Function DrwHas(p As String) As Boolean
    DrwHas = False
    If p = "" Then Exit Function
    On Error Resume Next
    DrwHas = (Dir(p) <> "")
    On Error GoTo 0
End Function

Function DrwTemplate(ask As Boolean) As String
    ' A .drwdot drawing template or a .slddrt sheet format, picked once and kept in the registry.
    Dim t As String, cfg As String, disp As String
    t = GetSetting("AUTO3D", "Drawing", "Template", "")
    If ask Or Not DrwHas(t) Then
        t = swApp.GetOpenFileName("AUTO3D: choose your drawing template (.drwdot) or sheet format (.slddrt). Cancel = SOLIDWORKS default", _
            t, "Drawing template or sheet format (*.drwdot;*.slddrt)|*.drwdot;*.slddrt|", 0, cfg, disp)
        SaveSetting "AUTO3D", "Drawing", "Template", t
    End If
    DrwTemplate = t
End Function

Function DrwName(ask As Boolean) As String
    ' Initials for DSGN. and DRW. in the title block, asked once.
    Dim v As String
    v = GetSetting("AUTO3D", "Drawing", "Name", Chr(1))
    If ask Or v = Chr(1) Then
        If v = Chr(1) Then v = Environ("USERNAME")
        v = InputBox("Name for DSGN. / DRW. in the title block (empty = leave blank):", "AUTO3D drawing", v)
        SaveSetting "AUTO3D", "Drawing", "Name", v
    End If
    DrwName = v
End Function

Sub DrwProp(cpm As Object, nm As String, v As String)
    ' Fills a custom property only when it is empty, so values typed in SOLIDWORKS are kept.
    Dim cur As String, res As String
    If v = "" Then Exit Sub
    On Error Resume Next
    cpm.Get4 nm, False, cur, res
    If Trim(cur) = "" Then
        cpm.Add3 nm, 30, v, 2
    End If
    On Error GoTo 0
End Sub

Sub DrwProps(mdl As Object, title As String)
    ' Names the sheet format reads with $PRPSHEET; other templates ignore the ones they do not use.
    Dim cpm As Object, mat As String, db As String, who As String
    Set cpm = mdl.Extension.CustomPropertyManager("")
    If cpm Is Nothing Then Exit Sub
    who = DrwName(False)
    On Error Resume Next
    mat = mdl.GetMaterialPropertyName2("", db)
    On Error GoTo 0
    DrwProp cpm, "Title", title
    DrwProp cpm, "Description", title
    DrwProp cpm, "Material", mat
    DrwProp cpm, "QTY.", "1"
    DrwProp cpm, "DSGN.", who
    DrwProp cpm, "DRW.", who
    DrwProp cpm, "DrawnBy", who
    DrwProp cpm, "date", Format(Date, "dd-mmm-yyyy")
    DrwProp cpm, "DrawnDate", Format(Date, "dd-mmm-yyyy")
End Sub

Function DrwStd(s As Double) As Double
    ' Largest standard scale (JIS Z 8314 / ISO 5455) that is not bigger than s.
    Dim k As Variant
    For Each k In Array(10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01)
        If k <= s * 1.0001 Then
            DrwStd = k
            Exit Function
        End If
    Next k
    DrwStd = s
End Function

Function DrwIsoFit(w As Double, h As Double, X As Double, Y As Double, Z As Double) As Double
    ' Scale at which the isometric view of an X x Y x Z box fits in w x h (with room to spare).
    Dim a As Double, b As Double
    a = w / (0.7071 * (X + Z))
    b = h / (0.8165 * Y + 0.4082 * (X + Z))
    If b < a Then a = b
    DrwIsoFit = a * 0.85
End Function

Function DrwFreeName(base As String) As String
    ' Never overwrite a drawing that is already there: Part.SLDDRW, Part_2.SLDDRW, ...
    Dim k As Long
    DrwFreeName = base & ".SLDDRW"
    k = 1
    Do While DrwHas(DrwFreeName)
        k = k + 1
        DrwFreeName = base & "_" & k & ".SLDDRW"
    Loop
End Function

Sub DrwPick(drw As Object, v As Object)
    drw.ClearSelection2 True
    drw.Extension.SelectByID2 v.Name, "DRAWINGVIEW", 0, 0, 0, False, 0, Nothing, 0
End Sub

Function DrwDims(v As Object) As Long
    DrwDims = 0
    If v Is Nothing Then Exit Function
    On Error Resume Next
    DrwDims = v.GetDimensionCount4
    On Error GoTo 0
End Function

Sub DrwTidy(drw As Object, v As Object)
    ' Auto Arrange the dimensions of one view so they do not sit on top of each other.
    Dim dd As Variant, k As Long, n As Long
    If v Is Nothing Then Exit Sub
    On Error Resume Next
    dd = v.GetDisplayDimensions
    If Not IsArray(dd) Then Exit Sub
    drw.ClearSelection2 True
    For k = 0 To UBound(dd)
        If dd(k).GetAnnotation.Select3(True, Nothing) Then n = n + 1
    Next k
    If n > 0 Then drw.Extension.AlignDimensions 0, 0.006
    drw.ClearSelection2 True
    On Error GoTo 0
End Sub

Function MakeDrawing(mdl As Object, title As String) As String
    ' Makes and saves the drawing next to the part; returns a line for the closing message.
    Dim drw As Object, sh As Object, vF As Object, vT As Object, vR As Object, vI As Object
    Dim path As String, tpl As String, fmt As String, outPath As String, p As Variant, box As Variant
    Dim X As Double, Y As Double, Z As Double, W As Double, H As Double, g As Double
    Dim x0 As Double, x1 As Double, y0 As Double, y1 As Double, s As Double, si As Double, a As Double
    Dim fx As Double, fy As Double, rx As Double, ty As Double, cx As Double, cy As Double, slack As Double
    Dim e As Long, wn As Long, n As Long

    path = mdl.GetPathName
    If path = "" Then
        MakeDrawing = "Drawing: save the part first."
        Exit Function
    End If
    DrwProps mdl, title
    mdl.Save3 1, e, wn
    box = mdl.GetPartBox(True)
    If Not IsArray(box) Then
        MakeDrawing = "Drawing: the part has no solid body."
        Exit Function
    End If
    X = Abs(box(3) - box(0)): Y = Abs(box(4) - box(1)): Z = Abs(box(5) - box(2))
    If X < 0.0001 Then X = 0.0001
    If Y < 0.0001 Then Y = 0.0001
    If Z < 0.0001 Then Z = 0.0001

    tpl = DrwTemplate(False)
    If LCase(Right(tpl, 7)) = ".slddrt" Then
        fmt = tpl
        tpl = ""
    End If
    If tpl = "" Then tpl = swApp.GetUserPreferenceStringValue(10)
    Set drw = swApp.NewDocument(tpl, 12, 0.297, 0.21)
    If drw Is Nothing Then
        MakeDrawing = "Drawing: SOLIDWORKS could not open the template " & tpl
        Exit Function
    End If
    p = drw.GetSheetNames
    If IsArray(p) Then drw.ActivateSheet p(0)
    Set sh = drw.GetCurrentSheet
    On Error Resume Next
    If fmt <> "" Then
        sh.SetTemplateName fmt
        sh.ReloadTemplate False
    End If
    ' Centre marks on holes and slots, centre lines on cylinders, as each view is made.
    drw.Extension.SetUserPreferenceToggle 189, 0, True
    drw.Extension.SetUserPreferenceToggle 308, 0, True
    drw.Extension.SetUserPreferenceToggle 402, 0, True
    drw.Extension.SetUserPreferenceToggle 190, 0, True
    On Error GoTo 0
    p = sh.GetProperties2
    W = 0.297: H = 0.21
    If IsArray(p) Then
        If p(5) > 0.05 And p(6) > 0.05 Then W = p(5): H = p(6)
    End If

    ' Free area: above the title block strip at the bottom, below the logo row at the top.
    g = 0.02
    x0 = 0.012: x1 = W - 0.012: y0 = 0.064: y1 = H - 0.022
    s = (x1 - x0 - 3 * g) / (X + Z)
    a = (y1 - y0 - 2.5 * g) / (Y + Z)
    If a < s Then s = a
    If s <= 0 Then s = 0.01
    s = DrwStd(s)
    On Error Resume Next
    If s >= 1 Then
        sh.SetScale s, 1, True, False
    Else
        sh.SetScale 1, CLng(1 / s), True, False
    End If
    On Error GoTo 0

    slack = (y1 - y0) - (s * (Y + Z) + 2.5 * g)
    If slack < 0 Then slack = 0
    fx = x0 + g + s * X / 2
    fy = y0 + g + slack / 2 + s * Y / 2
    rx = fx + s * X / 2 + g + s * Z / 2
    ty = fy + s * Y / 2 + g + s * Z / 2

    Set vF = drw.CreateDrawViewFromModelView3(path, "*Front", fx, fy, 0)
    If vF Is Nothing Then
        MakeDrawing = "Drawing: SOLIDWORKS could not place the front view of " & path
        Exit Function
    End If
    On Error Resume Next
    vF.UseSheetScale = True
    vF.SetDisplayMode3 False, 1, False, True
    On Error GoTo 0
    DrwPick drw, vF
    Set vT = drw.CreateUnfoldedViewAt3(fx, ty, 0, False)
    DrwPick drw, vF
    Set vR = drw.CreateUnfoldedViewAt3(rx, fy, 0, False)
    drw.ClearSelection2 True

    ' Isometric in the larger free corner: above the right view, or right of it.
    cx = x1 - (fx + s * X / 2 + g * 0.5)
    cy = y1 - (fy + s * Y / 2 + g * 0.5)
    si = DrwIsoFit(cx, cy, X, Y, Z)
    a = DrwIsoFit(x1 - (rx + s * Z / 2 + g), y1 - y0, X, Y, Z)
    If a > si Then
        si = a
        cx = (rx + s * Z / 2 + g + x1) / 2
        cy = (y0 + y1) / 2
    Else
        cx = (fx + s * X / 2 + g * 0.5 + x1) / 2
        cy = (fy + s * Y / 2 + g * 0.5 + y1) / 2
    End If
    If si > s Then si = s
    a = DrwStd(si)
    If a >= si * 0.5 Then si = a
    Set vI = drw.CreateDrawViewFromModelView3(path, "*Isometric", cx, cy, 0)
    If Not vI Is Nothing Then
        On Error Resume Next
        vI.UseSheetScale = False
        vI.ScaleDecimal = si
        vI.SetDisplayMode3 False, 2, False, True
        On Error GoTo 0
    End If

    ' The part's own dimensions (sketch and feature), Hole Wizard callouts and cosmetic threads.
    drw.ClearSelection2 True
    On Error Resume Next
    drw.InsertModelAnnotations3 0, 32768 + 1048576 + 131072 + 1, True, False, False, False
    On Error GoTo 0
    n = DrwDims(vF) + DrwDims(vT) + DrwDims(vR)
    If n = 0 Then
        ' A part without sketch dimensions (an imported STEP): dimension the outline instead.
        On Error Resume Next
        drw.ActivateView vF.Name
        DrwPick drw, vF
        drw.AutoDimension 1, 1, -1, 1, -1
        If Not vR Is Nothing Then
            drw.ActivateView vR.Name
            DrwPick drw, vR
            drw.AutoDimension 1, 1, -1, 1, 1
        End If
        On Error GoTo 0
        n = DrwDims(vF) + DrwDims(vT) + DrwDims(vR)
    End If
    DrwTidy drw, vF
    DrwTidy drw, vT
    DrwTidy drw, vR

    drw.ClearSelection2 True
    drw.ForceRebuild3 False
    drw.ViewZoomtofit2
    outPath = DrwFreeName(Left(path, InStrRev(path, ".") - 1))
    e = drw.SaveAs3(outPath, 0, 1)
    If e <> 0 Then
        MakeDrawing = "Drawing made but not saved (error " & e & "). Save it from SOLIDWORKS."
    Else
        MakeDrawing = "Drawing (scale " & IIf(s >= 1, s & ":1", "1:" & CLng(1 / s)) & ", " & n & " dimensions): " & outPath
    End If
End Function
