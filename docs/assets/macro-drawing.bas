' ---------- 2D drawing (.SLDDRW) from the part ----------
' Laid out like a shop drawing: the main view looks at the largest face and carries ordinate
' dimensions (edges and hole centres from one corner), hole callouts grouped by size
' ("4x dia 4.2 THRU, M5x0.8 - 6H THRU"), a side view with the thickness, a top view for
' parts that are not plates, a shaded isometric, centre marks, and the title block filled
' from custom properties; a PDF is saved beside it. The drawing template is chosen once on this PC and remembered.
Function DrwHas(p As String) As Boolean
    DrwHas = False
    If p = "" Then Exit Function
    On Error Resume Next
    DrwHas = (Dir(p) <> "")
    On Error GoTo 0
End Function

Function DrwTemplate(ask As Boolean) As String
    ' A .drwdot drawing template or a .slddrt sheet format, picked once and kept in the registry.
    Dim t As String, cfg As String, disp As String, opts As Long
    t = GetSetting("AUTO3D", "Drawing", "Template", "")
    If ask Or Not DrwHas(t) Then
        t = swApp.GetOpenFileName("AUTO3D: choose your drawing template (.drwdot) or sheet format (.slddrt). Cancel = SOLIDWORKS default", _
            t, "Drawing template or sheet format (*.drwdot;*.slddrt)|*.drwdot;*.slddrt|", opts, cfg, disp)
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

Function DrwDate() As String
    ' 24-NOV-2026, with English month names whatever the Windows language is.
    DrwDate = Format(Day(Date), "00") & "-" & Split("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC")(Month(Date) - 1) & "-" & Year(Date)
End Function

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
    DrwProp cpm, "date", DrwDate()
    DrwProp cpm, "DrawnDate", DrwDate()
End Sub

Function DrwStd(s As Double) As Double
    ' Largest usual drawing scale (JIS Z 8314, with 1:3 and 1:4) that is not bigger than s.
    Dim k As Variant
    For Each k In Array(10, 5, 2, 1, 0.5, 1 / 3, 0.25, 0.2, 0.1, 0.05, 0.02, 0.01)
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
    If w <= 0 Or h <= 0 Then Exit Function
    a = w / (0.7071 * (X + Z))
    b = h / (0.8165 * Y + 0.4082 * (X + Z))
    If b < a Then a = b
    DrwIsoFit = a * 0.85
End Function

Function DrwFreeName(base As String, ext As String) As String
    ' Never overwrite a file that is already there: Part.SLDDRW, Part_2.SLDDRW, ...
    Dim k As Long
    DrwFreeName = base & ext
    k = 1
    Do While DrwHas(DrwFreeName)
        k = k + 1
        DrwFreeName = base & "_" & k & ext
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

Sub DrwAutoDim(drw As Object, v As Object, ByVal scheme As Long, ByVal hPlace As Long, ByVal vPlace As Long)
    ' SOLIDWORKS Auto Dimension on one view: 2 = ordinate (edges and hole centres), 1 = baseline.
    If v Is Nothing Then Exit Sub
    On Error Resume Next
    drw.ActivateView v.Name
    DrwPick drw, v
    drw.AutoDimension 1, scheme, hPlace, scheme, vPlace
    drw.ClearSelection2 True
    On Error GoTo 0
End Sub

Sub DrwScale(sh As Object, ByVal s As Double)
    On Error Resume Next
    If s >= 1 Then
        sh.SetScale s, 1, True, False
    Else
        sh.SetScale 1, CLng(1 / s), True, False
    End If
    On Error GoTo 0
End Sub

Sub DrwPlace(v As Object, ByVal x As Double, ByVal y As Double)
    ' Puts a view's centre at x, y on the sheet (metres).
    Dim pos(1) As Double
    If v Is Nothing Then Exit Sub
    pos(0) = x: pos(1) = y
    On Error Resume Next
    v.Position = pos
    On Error GoTo 0
End Sub

Sub DrwDropSame(drw As Object, v As Object, ByVal size As Double)
    ' Deletes this view's dimensions that repeat a size the main view already gives.
    Dim dd As Variant, k As Long
    If v Is Nothing Then Exit Sub
    On Error Resume Next
    dd = v.GetDisplayDimensions
    If Not IsArray(dd) Then Exit Sub
    drw.ClearSelection2 True
    For k = 0 To UBound(dd)
        If Abs(dd(k).GetDimension2(0).SystemValue - size) < 0.000005 Then dd(k).GetAnnotation.Select3 True, Nothing
    Next k
    drw.Extension.DeleteSelection2 0
    drw.ClearSelection2 True
    On Error GoTo 0
End Sub

Sub DrwTidy(drw As Object, v As Object)
    ' Pulls dimensions that Auto Dimension left far from the view back next to it (and so onto
    ' the sheet), then Auto Arrange spaces them evenly.
    Dim dd As Variant, ol As Variant, an As Object, p As Variant, k As Long, n As Long, x As Double, y As Double
    If v Is Nothing Then Exit Sub
    On Error Resume Next
    ol = v.GetOutline
    dd = v.GetDisplayDimensions
    If Not IsArray(dd) Or Not IsArray(ol) Then Exit Sub
    drw.ClearSelection2 True
    For k = 0 To UBound(dd)
        Set an = dd(k).GetAnnotation
        p = an.GetPosition
        If IsArray(p) Then
            x = p(0): y = p(1)
            If x < ol(0) - 0.02 Then x = ol(0) - 0.012
            If x > ol(2) + 0.02 Then x = ol(2) + 0.012
            If y < ol(1) - 0.02 Then y = ol(1) - 0.012
            If y > ol(3) + 0.02 Then y = ol(3) + 0.012
            If x <> p(0) Or y <> p(1) Then an.SetPosition2 x, y, 0
        End If
        If an.Select3(True, Nothing) Then n = n + 1
    Next k
    If n > 0 Then drw.Extension.AlignDimensions 0, 0.006
    drw.ClearSelection2 True
    On Error GoTo 0
End Sub

Function DrwCallouts(drw As Object, v As Object, done As String) As String
    ' One hole callout per hole size seen end-on in this view, with "4x" when SOLIDWORKS
    ' does not count them itself (holes that are not Hole Wizard holes, e.g. from a STEP file).
    ' Texts go in a column just right of the view's top corner. Returns the keys done so far.
    Dim ents As Variant, e As Variant, c As Object, cp As Variant, j As Long, n As Long
    Dim keys() As String, cnt() As Long, edg() As Object, key As String
    Dim ol As Variant, dd As Object, txt As String
    DrwCallouts = done
    If v Is Nothing Then Exit Function
    On Error Resume Next
    ents = v.GetVisibleEntities2(Nothing, 1)
    If Not IsArray(ents) Then Exit Function
    For Each e In ents
        Set c = Nothing
        Set c = e.GetCurve
        If Not c Is Nothing Then
            If c.IsCircle And e.GetStartVertex Is Nothing Then
                cp = c.CircleParams
                key = Format(cp(6) * 2000, "0.00") & "|" & Format(Abs(cp(3)), "0.0") & Format(Abs(cp(4)), "0.0") & Format(Abs(cp(5)), "0.0")
                If InStr(done, "#" & key & "#") = 0 Then
                    For j = 0 To n - 1
                        If keys(j) = key Then Exit For
                    Next j
                    If j = n Then
                        ReDim Preserve keys(n): ReDim Preserve cnt(n): ReDim Preserve edg(n)
                        keys(n) = key: Set edg(n) = e
                        n = n + 1
                    End If
                    cnt(j) = cnt(j) + 1
                End If
            End If
        End If
    Next e
    If n = 0 Then Exit Function
    ol = v.GetOutline
    For j = 0 To n - 1
        drw.ClearSelection2 True
        drw.ActivateView v.Name
        If edg(j).Select4(False, Nothing) Then
            Set dd = drw.AddHoleCallout2(ol(2) + 0.005, ol(3) - j * 0.009, 0)
            If Not dd Is Nothing Then
                txt = dd.GetText(0) & dd.GetText(1) & dd.GetText(3)
                If cnt(j) > 1 And InStr(txt, "NUM_INST") = 0 And Not (txt Like "*#x*" Or txt Like "*# x*") Then
                    dd.SetText 1, cnt(j) & "x " & dd.GetText(1)
                End If
            End If
        End If
        DrwCallouts = DrwCallouts & "#" & keys(j) & "#"
    Next j
    drw.ClearSelection2 True
    On Error GoTo 0
End Function

Function MakeDrawing(mdl As Object, title As String) As String
    ' Makes and saves the drawing next to the part; returns a line for the closing message.
    Dim drw As Object, sh As Object, vM As Object, vT As Object, vR As Object, vI As Object
    Dim path As String, tpl As String, fmt As String, outPath As String, p As Variant, box As Variant
    Dim X As Double, Y As Double, Z As Double, A As Double, B As Double, T As Double, W As Double, H As Double
    Dim x0 As Double, x1 As Double, y0 As Double, y1 As Double, s As Double, si As Double, q As Double
    Dim gL As Double, gT As Double, gM As Double, gB As Double, plate As Boolean, mainView As String
    Dim fx As Double, fy As Double, rx As Double, ty As Double, cx As Double, cy As Double, slack As Double
    Dim e As Long, wn As Long, done As String, autoSc As Boolean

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
    X = Abs(box(3) - box(0)) + 0.000001: Y = Abs(box(4) - box(1)) + 0.000001: Z = Abs(box(5) - box(2)) + 0.000001
    ' The main view looks along the thinnest size, so it shows the largest face (a plate face-on).
    If Z <= X And Z <= Y Then
        mainView = "*Front": A = X: B = Y: T = Z
    ElseIf Y <= X Then
        mainView = "*Top": A = X: B = Z: T = Y
    Else
        mainView = "*Right": A = Z: B = Y: T = X
    End If
    q = A: If B < q Then q = B
    plate = (T < 0.4 * q)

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
    ' Room is left for the ordinate dimensions (left, and above a plate or below the main view
    ' of a part that also gets a top view), and for the callouts between main and side view.
    x0 = 0.012: x1 = W - 0.012: y0 = 0.064: y1 = H - 0.022
    gL = 0.02: gM = 0.045
    If plate Then
        gB = 0.008: gT = 0.02
    Else
        gB = 0.02: gT = 0.012
    End If
    s = (x1 - x0 - gL - gM - 0.012) / (A + T)
    If plate Then
        q = (y1 - y0 - gT - gB) / B
    Else
        q = (y1 - y0 - gB - gT - 0.006) / (B + T)
    End If
    If q < s Then s = q
    If s <= 0 Then s = 0.01
    s = DrwStd(s)
    DrwScale sh, s

    If plate Then
        slack = (y1 - y0) - (s * B + gT + gB)
    Else
        slack = (y1 - y0) - (s * (B + T) + gB + gT + 0.006)
    End If
    If slack < 0 Then slack = 0
    fx = x0 + gL + s * A / 2
    fy = y0 + gB + slack / 2 + s * B / 2
    rx = fx + s * A / 2 + gM + s * T / 2
    ty = fy + s * B / 2 + gT + s * T / 2

    ' "Automatically scale new drawing views" would change the sheet scale on the first view
    ' and push the views into each other: off while the views are made, then put back.
    autoSc = swApp.GetUserPreferenceToggle(86)
    swApp.SetUserPreferenceToggle 86, False
    Set vM = drw.CreateDrawViewFromModelView3(path, mainView, fx, fy, 0)
    If vM Is Nothing Then
        swApp.SetUserPreferenceToggle 86, autoSc
        MakeDrawing = "Drawing: SOLIDWORKS could not place the main view of " & path
        Exit Function
    End If
    On Error Resume Next
    vM.UseSheetScale = True
    vM.SetDisplayMode3 False, 2, False, True
    On Error GoTo 0
    DrwPick drw, vM
    Set vR = drw.CreateUnfoldedViewAt3(rx, fy, 0, False)
    If Not plate Then
        DrwPick drw, vM
        Set vT = drw.CreateUnfoldedViewAt3(fx, ty, 0, False)
    End If
    drw.ClearSelection2 True
    swApp.SetUserPreferenceToggle 86, autoSc
    DrwScale sh, s
    DrwPlace vM, fx, fy
    DrwPlace vR, rx, fy
    DrwPlace vT, fx, ty

    ' Shaded isometric in the larger free corner: above the side view, or right of it.
    cx = x1 - (fx + s * A / 2 + gM * 0.5)
    cy = y1 - (fy + s * B / 2 + 0.008)
    si = DrwIsoFit(cx, cy, X, Y, Z)
    q = DrwIsoFit(x1 - (rx + s * T / 2 + 0.012), y1 - y0, X, Y, Z)
    If q > si Then
        si = q
        cx = (rx + s * T / 2 + 0.012 + x1) / 2
        cy = (y0 + y1) / 2
    Else
        cx = (fx + s * A / 2 + gM * 0.5 + x1) / 2
        cy = (y1 - cy + y1) / 2
    End If
    If si > s Then si = s
    If si <= 0 Then si = s / 2
    q = DrwStd(si)
    If q >= si * 0.5 Then si = q
    Set vI = drw.CreateDrawViewFromModelView3(path, "*Isometric", cx, cy, 0)
    If Not vI Is Nothing Then
        On Error Resume Next
        vI.UseSheetScale = False
        vI.ScaleDecimal = si
        vI.SetDisplayMode3 False, 7, False, True
        DrwPlace vI, cx, cy
        On Error GoTo 0
    End If

    ' Ordinate dimensions on the main view, baseline on the side view without the height the
    ' main view already gives; dimensions pulled in next to their view and auto-arranged;
    ' then the hole callouts, main view first.
    If plate Then
        DrwAutoDim drw, vM, 2, 1, -1
    Else
        DrwAutoDim drw, vM, 2, -1, -1
    End If
    DrwAutoDim drw, vR, 1, 1, 1
    DrwDropSame drw, vR, B
    DrwTidy drw, vM
    DrwTidy drw, vR
    done = DrwCallouts(drw, vM, "")
    done = DrwCallouts(drw, vR, done)
    done = DrwCallouts(drw, vT, done)

    drw.ClearSelection2 True
    drw.ForceRebuild3 False
    drw.ViewZoomtofit2
    outPath = DrwFreeName(Left(path, InStrRev(path, ".") - 1), ".SLDDRW")
    e = drw.SaveAs3(outPath, 0, 1)
    If e <> 0 Then
        MakeDrawing = "Drawing made but not saved (error " & e & "). Save it from SOLIDWORKS."
    Else
        MakeDrawing = "Drawing (scale " & IIf(s >= 1, s & ":1", "1:" & CLng(1 / s)) & ", " & _
            (DrwDims(vM) + DrwDims(vR) + DrwDims(vT)) & " dimensions): " & outPath
        ' A PDF beside it, to print or send without SOLIDWORKS.
        outPath = Left(outPath, Len(outPath) - 7) & ".PDF"
        If drw.SaveAs3(outPath, 0, 1) = 0 Then MakeDrawing = MakeDrawing & vbCrLf & "PDF: " & outPath
    End If
End Function

Function OpenForDrawing() As Object
    ' Asks for a STEP or SOLIDWORKS part and opens it. A STEP file is saved as .SLDPRT beside
    ' it first, because a drawing has to point at a SOLIDWORKS part.
    ' OpenOptions is ByRef Long: a literal 0 there is a Type mismatch (error 13) in SOLIDWORKS 2018.
    Dim f As String, cfg As String, disp As String, opts As Long, mdl As Object, e As Long, wn As Long, tgt As String
    Set OpenForDrawing = Nothing
    f = swApp.GetOpenFileName("AUTO3D: choose the part to make a drawing of", "", _
        "Parts (*.sldprt;*.step;*.stp)|*.sldprt;*.step;*.stp|", opts, cfg, disp)
    If f = "" Then Exit Function
    If LCase(Right(f, 7)) = ".sldprt" Then
        Set mdl = swApp.OpenDoc6(f, 1, 1, "", e, wn)
    Else
        Set mdl = swApp.LoadFile4(f, "r", Nothing, e)
        If Not mdl Is Nothing Then
            If mdl.GetType = 1 Then
                tgt = DrwFreeName(Left(f, InStrRev(f, ".") - 1), ".SLDPRT")
                If mdl.SaveAs3(tgt, 0, 1) <> 0 Then
                    MsgBox "The STEP file opened but could not be saved as " & tgt
                    Set mdl = Nothing
                End If
            End If
        End If
    End If
    If mdl Is Nothing Then MsgBox "SOLIDWORKS could not open " & f & " (error " & e & ")"
    Set OpenForDrawing = mdl
End Function
