Function SidePlane(idx As Long, offM As Double) As Object
    ' A plane parallel to Planes(idx), offM along +X/+Y/+Z (a negative offset goes the other way).
    Dim pl As Object, o As Variant
    CurPlane = idx
    If Abs(offM) < 0.0000001 Then
        Set SidePlane = Planes(idx)
        Exit Function
    End If
    Part.ClearSelection2 True
    Planes(idx).Select2 False, 0
    Set pl = fm.InsertRefPlane(8, Abs(offM), 0, 0, 0, 0)
    o = PlaneOrigin(pl)
    If IsArray(o) Then
        If (o(2 - idx) < 0) <> (offM < 0) Then
            Part.ClearSelection2 True
            pl.Select2 False, 0
            Part.Extension.DeleteSelection2 0
            Part.ClearSelection2 True
            Planes(idx).Select2 False, 0
            Set pl = fm.InsertRefPlane(8 + 256, Abs(offM), 0, 0, 0, 0)
        End If
    End If
    Set SidePlane = pl
End Function

Function NearV(expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    ' Volume within 0.5 % and centre of mass within 0.5 mm, allowing for Hole Wizard drill points.
    Dim mp As Object, c As Variant, v As Double, dx As Double, dy As Double, dz As Double
    NearV = False
    On Error Resume Next
    Set mp = Part.Extension.CreateMassProperty
    v = mp.Volume * 1E+09
    c = mp.CenterOfMass
    If Err.Number <> 0 Then
        Err.Clear
        Exit Function
    End If
    On Error GoTo 0
    If Not IsArray(c) Or v <= 0 Then Exit Function
    dx = c(0) * 1000 - ex: dy = c(1) * 1000 - ey: dz = c(2) * 1000 - ez
    NearV = (Abs(v - VolAdj - expV) / expV <= 0.005) And (dx * dx + dy * dy + dz * dz <= 0.25)
End Function

Function NativeDone(f As Object, label As String, byUndo As Boolean, expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    ' True when SOLIDWORKS made the feature and the part matches; otherwise the feature is taken out again.
    NativeDone = False
    If f Is Nothing Then Exit Function
    Part.EditRebuild3
    If NearV(expV, ex, ey, ez) Then
        VolAdj = VolNow() - expV
        On Error Resume Next
        f.Name = label
        On Error GoTo 0
        Part.ClearSelection2 True
        NativeDone = True
        Exit Function
    End If
    LogLine "  " & label & ": SOLIDWORKS feature gave " & VolumeNow()
    On Error Resume Next
    If byUndo Then
        Part.EditUndo2 1
    Else
        Part.ClearSelection2 True
        f.Select2 False, 0
        Part.Extension.DeleteSelection2 0
    End If
    On Error GoTo 0
    Part.EditRebuild3
End Function

Function PickFeats(names As String, mark As Long) As Long
    Dim p As Variant, k As Long
    p = Split(names, ";")
    For k = 0 To UBound(p)
        If p(k) <> "" Then
            If Part.Extension.SelectByID2(p(k), "BODYFEATURE", 0, 0, 0, True, mark, Nothing, 0) Then PickFeats = PickFeats + 1
        End If
    Next k
End Function

Sub DropSketch(nm As String)
    ' Remove a sketch left over when the feature that should use it was not made.
    On Error Resume Next
    If PickSketch(nm) Then Part.Extension.DeleteSelection2 0
    Part.ClearSelection2 True
    Err.Clear
End Sub

Function LinPattern(label As String, names As String, ax1 As Long, n1 As Long, s1 As Double, ax2 As Long, n2 As Long, s2 As Double, _
                    expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    ' Linear Pattern of the named features; a direction is the normal of a base plane.
    Dim f As Object, a As Long, b As Long, k As Long
    LinPattern = False
    For a = 0 To 1
        For b = 0 To IIf(ax2 >= 0, 1, 0)
            For k = 0 To 1
                Part.ClearSelection2 True
                Planes(ax1).Select2 True, 1
                If ax2 >= 0 Then Planes(ax2).Select2 True, 2
                If PickFeats(names, 4) = 0 Then
                    LogLine "  " & label & ": features to pattern not found (" & names & ")"
                    Exit Function
                End If
                Set f = Nothing
                On Error Resume Next
                If k = 0 Then
                    Set f = fm.FeatureLinearPattern4(n1, Abs(s1), n2, Abs(s2), (a = 1), (b = 1), "NULL", "NULL", False, False, _
                        False, False, False, False, 0, 0, False, False)
                Else
                    Set f = fm.FeatureLinearPattern2(n1, Abs(s1), n2, Abs(s2), (a = 1), (b = 1), "NULL", "NULL", False)
                End If
                Err.Clear
                On Error GoTo 0
                If NativeDone(f, label, False, expV, ex, ey, ez) Then
                    LinPattern = True
                    Exit Function
                End If
            Next k
        Next b
    Next a
End Function

Function CirPattern(label As String, names As String, ia As Long, offA As Double, ib As Long, offB As Double, n As Long, stepRad As Double, _
                    expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    ' Circular Pattern about an axis where two planes cross; the axis stays in the tree.
    Dim pa As Object, pb As Object, ax As Object, f As Object, c As Long, k As Long
    CirPattern = False
    Set pa = SidePlane(ia, offA)
    Set pb = SidePlane(ib, offB)
    Part.ClearSelection2 True
    pa.Select2 True, 0
    pb.Select2 True, 0
    On Error Resume Next
    Part.InsertAxis2 True
    Set ax = Part.FeatureByPositionReverse(0)
    Err.Clear
    On Error GoTo 0
    If ax Is Nothing Then Exit Function
    If ax.GetTypeName2 <> "RefAxis" Then
        LogLine "  " & label & ": pattern axis not made"
        Exit Function
    End If
    For c = 0 To 1
        For k = 0 To 1
            Part.ClearSelection2 True
            ax.Select2 True, 1
            If PickFeats(names, 4) = 0 Then Exit Function
            Set f = Nothing
            On Error Resume Next
            If k = 0 Then
                Set f = fm.FeatureCircularPattern4(n, stepRad, (c = 1), "NULL", False, False, False)
            Else
                Set f = fm.FeatureCircularPattern2(n, stepRad, (c = 1), "NULL", False)
            End If
            Err.Clear
            On Error GoTo 0
            If NativeDone(f, label, False, expV, ex, ey, ez) Then
                CirPattern = True
                Exit Function
            End If
        Next k
    Next c
End Function

Function MirPattern(label As String, names As String, idx As Long, atM As Double, _
                    expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    Dim pl As Object, f As Object, k As Long
    MirPattern = False
    Set pl = SidePlane(idx, atM)
    For k = 0 To 1
        Part.ClearSelection2 True
        pl.Select2 True, 2
        If PickFeats(names, 1) = 0 Then Exit Function
        Set f = Nothing
        On Error Resume Next
        If k = 0 Then
            Set f = fm.InsertMirrorFeature2(False, False, False, False, 0)
        Else
            Set f = fm.InsertMirrorFeature(False, False, False, False)
        End If
        Err.Clear
        On Error GoTo 0
        If NativeDone(f, label, False, expV, ex, ey, ez) Then
            MirPattern = True
            Exit Function
        End If
    Next k
End Function

Function RibFeat(label As String, nm As String, tM As Double, expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    ' Rib from an open sketch line, thickness on both sides of the sketch.
    Dim f As Object, r As Long
    RibFeat = False
    For r = 0 To 1
        PickSketch nm
        Set f = Nothing
        On Error Resume Next
        Set f = fm.InsertRib(True, False, tM, 0, (r = 1), False, False, 0, False)
        Err.Clear
        On Error GoTo 0
        If NativeDone(f, label, False, expV, ex, ey, ez) Then
            RibFeat = True
            Exit Function
        End If
    Next r
    DropSketch nm
End Function

Function SheetFlange(label As String, nm As String, tM As Double, rM As Double, wM As Double, endC As Long, _
                     expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    ' Sheet metal Base Flange from the open sketch: bends, Sheet-Metal and Flat-Pattern in the tree.
    Dim f As Object, a As Long, b As Long
    SheetFlange = False
    For a = 0 To 1
        For b = 0 To 1
            PickSketch nm
            Set f = Nothing
            On Error Resume Next
            Set f = fm.InsertSheetMetalBaseFlange2(tM, (a = 1), rM, wM, 0, (b = 1), endC, 0, 0, Nothing, False, 0, 0, 0, 0.5, _
                False, False, False, False)
            Err.Clear
            On Error GoTo 0
            If NativeDone(f, label, True, expV, ex, ey, ez) Then
                SheetFlange = True
                Exit Function
            End If
        Next b
    Next a
    DropSketch nm
End Function

Function SweepFeat(label As String, profNm As String, pathNm As String, expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    Dim f As Object
    Part.ClearSelection2 True
    Part.Extension.SelectByID2 profNm, "SKETCH", 0, 0, 0, True, 1, Nothing, 0
    Part.Extension.SelectByID2 pathNm, "SKETCH", 0, 0, 0, True, 4, Nothing, 0
    On Error Resume Next
    Set f = fm.InsertProtrusionSwept3(False, 0, 0, 0, False, 0, 0, False, 0, 0, 0, 0, True, True, True, 0, True)
    Err.Clear
    On Error GoTo 0
    SweepFeat = NativeDone(f, label, False, expV, ex, ey, ez)
End Function

Function LoftFeat(label As String, names As String, expV As Double, ex As Double, ey As Double, ez As Double) As Boolean
    Dim f As Object, p As Variant, k As Long
    Part.ClearSelection2 True
    p = Split(names, ";")
    For k = 0 To UBound(p)
        If p(k) <> "" Then Part.Extension.SelectByID2 p(k), "SKETCH", 0, 0, 0, True, 1, Nothing, 0
    Next k
    On Error Resume Next
    Set f = fm.InsertProtrusionBlend(False, True, False, 1, 0, 0, 1, 1, True, True, False, 0, 0, 0, True, True, True)
    Err.Clear
    On Error GoTo 0
    LoftFeat = NativeDone(f, label, False, expV, ex, ey, ez)
End Function
