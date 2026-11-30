// Gemoll (1908) – Etappe 4: Eintragsindex
// Eintragsanfänge über den Hängeeinzug (ABBYY-Zeilenkoordinaten), Lemma per Tesseract (grc) aus einem
// Sammelbild pro Spalte, Zuordnung über Lemmaliste + alphabetische Ordnung innerhalb der Spaltengrenzen
// aus seitenindex.csv. Korrekturen aus eintraege_korrekturen.csv werden bei jedem Lauf angewendet.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

static partial class GemollBuild
{
    class Ent
    {
        public int Col, T, B;              // Originalkoordinaten (ABBYY)
        public int Y;                      // Bildkoordinate (WebP) der Zeilenoberkante
        public string Ocr = "";            // erkannter Zeilenanfang
        public List<Cand> Cands = new List<Cand>();
        public string Val = "", N = "";
        public double Conf;
        public int Flags;                  // 1 = von Hand, 2 = unsicher, 4 = korrigiert (Lemmaliste)
    }

    static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    // einfache CSV (Semikolon, Anführungszeichen) lesen
    static List<Dictionary<string, string>> ReadCsv(string path)
    {
        var rows = new List<Dictionary<string, string>>();
        if (!File.Exists(path)) return rows;
        var text = File.ReadAllText(path, Encoding.UTF8).TrimStart('﻿');
        var recs = new List<List<string>>(); var row = new List<string>(); var f = new StringBuilder(); bool q = false;
        for (int i = 0; i < text.Length; i++)
        {
            char c = text[i];
            if (q) { if (c == '"') { if (i + 1 < text.Length && text[i + 1] == '"') { f.Append('"'); i++; } else q = false; } else f.Append(c); }
            else if (c == '"') q = true;
            else if (c == ';') { row.Add(f.ToString()); f.Clear(); }
            else if (c == '\n' || c == '\r')
            {
                if (c == '\r' && i + 1 < text.Length && text[i + 1] == '\n') i++;
                row.Add(f.ToString()); f.Clear();
                if (row.Count > 1 || row[0] != "") recs.Add(row);
                row = new List<string>();
            }
            else f.Append(c);
        }
        if (f.Length > 0 || row.Count > 0) { row.Add(f.ToString()); recs.Add(row); }
        if (recs.Count == 0) return rows;
        var head = recs[0].Select(h => h.Trim()).ToList();
        foreach (var r in recs.Skip(1))
        {
            var d = new Dictionary<string, string>();
            for (int i = 0; i < head.Count; i++) d[head[i]] = i < r.Count ? r[i].Trim() : "";
            rows.Add(d);
        }
        return rows;
    }

    static string G(Dictionary<string, string> d, string k) { string v; return d.TryGetValue(k, out v) ? v : ""; }

    static void JStr(StringBuilder sb, string s)
    {
        sb.Append('"');
        foreach (char c in s ?? "")
        {
            if (c == '"' || c == '\\') sb.Append('\\').Append(c);
            else if (c < 0x20) sb.AppendFormat("\\u{0:x4}", (int)c);
            else sb.Append(c);
        }
        sb.Append('"');
    }

    // ---------- Etappe 4 ----------
    static int Entries()
    {
        string dwebp = FindTool("dwebp.exe"), tesseract = FindTool("tesseract.exe");
        string tmp = Path.Combine(Path.GetTempPath(), "gemoll_build"); Directory.CreateDirectory(tmp);
        string work = Path.Combine(Out, "work"); Directory.CreateDirectory(work);

        var pagesJs = File.ReadAllText(Path.Combine(Out, "pages.js"));
        var scale = new Dictionary<int, double>();
        foreach (Match m in Regex.Matches(pagesJs, @"\[(\d+),""([^""]*)"",\d+,\d+,\d+,\d+,([\d.]+)\]"))
            scale[int.Parse(m.Groups[1].Value)] = double.Parse(m.Groups[3].Value, Inv);

        Log("ABBYY lesen …");
        var abbyy = ReadAbbyy();

        // Eintragsanfänge je Seite/Spalte
        var ents = new Dictionary<int, List<Ent>[]>();
        var layouts = new Dictionary<int, Layout>();
        foreach (var leaf in scale.Keys.OrderBy(k => k))
        {
            var lay = Analyze(abbyy[leaf]); layouts[leaf] = lay;
            var arr = new List<Ent>[2];
            for (int c = 0; c < 2; c++)
                arr[c] = lay.Cols[c].Starts.Select(l => new Ent { Col = c, T = l.T, B = l.B, Y = (int)Math.Round(l.T * scale[leaf]) }).ToList();
            ents[leaf] = arr;
        }
        Log("Eintragsanfänge (Einzug): " + ents.Values.Sum(a => a[0].Count + a[1].Count));

        // Fettdruck-Prüfung über den Schwärzungsgrad am Zeilenanfang (zwischengespeichert)
        string inkFile = Path.Combine(work, "ink.tsv");
        var ink = new ConcurrentDictionary<string, double>();
        if (File.Exists(inkFile))
            foreach (var line in File.ReadAllLines(inkFile)) { var p = line.Split('\t'); if (p.Length == 2) ink[p[0]] = double.Parse(p[1], Inv); }
        Func<int, int, OLine, string> ik = (leaf, c, l) => leaf + "|" + c + "|" + l.T + "|" + l.L;
        var inkTodo = layouts.Where(kv => Enumerable.Range(0, 2).Any(c => kv.Value.Cols[c].Starts.Any(l => !ink.ContainsKey(ik(kv.Key, c, l))))).Select(kv => kv.Key).ToList();
        if (inkTodo.Count > 0)
        {
            Log("Schwärzungsgrad messen: " + inkTodo.Count + " Seiten");
            Parallel.ForEach(inkTodo, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, leaf =>
            {
                string png = Path.Combine(tmp, "i" + leaf + ".png");
                Run(dwebp, "-quiet \"" + Path.Combine(Out, "pages", leaf.ToString("D4") + ".webp") + "\" -o \"" + png + "\"");
                using (var bmp = new Bitmap(png))
                    for (int c = 0; c < 2; c++)
                        foreach (var l in layouts[leaf].Cols[c].Starts) ink[ik(leaf, c, l)] = Ink(bmp, scale[leaf], l.L, l);
                File.Delete(png);
            });
            File.WriteAllLines(inkFile, ink.OrderBy(k => k.Key, StringComparer.Ordinal).Select(k => k.Key + "\t" + k.Value.ToString("0.0000", Inv)));
        }
        int dropped = 0;
        foreach (var leaf in ents.Keys.ToList())
            for (int c = 0; c < 2; c++)
            {
                var keep = layouts[leaf].Cols[c].Starts.Where(l => ink[ik(leaf, c, l)] >= InkMin).Select(l => l.T).ToList();
                dropped += ents[leaf][c].RemoveAll(e => !keep.Contains(e.T));
            }
        Log("Eintragsanfänge (fett): " + ents.Values.Sum(a => a[0].Count + a[1].Count) + ", verworfen (nicht fett): " + dropped);

        // OCR (Sammelbild je Spalte), zwischengespeichert
        string cacheFile = Path.Combine(work, "ocr_entries.tsv");
        var cache = new ConcurrentDictionary<string, string>();
        if (File.Exists(cacheFile))
            foreach (var line in File.ReadAllLines(cacheFile, Encoding.UTF8)) { var p = line.Split('\t'); if (p.Length == 2) cache[p[0]] = p[1]; }
        Func<int, Ent, string> key = (leaf, e) => leaf + "|" + e.Col + "|" + e.T;
        var todo = ents.Where(kv => kv.Value.Any(a => a.Any(e => !cache.ContainsKey(key(kv.Key, e))))).Select(kv => kv.Key).ToList();
        Log("Seiten mit neuer OCR: " + todo.Count);
        int done = 0;
        Parallel.ForEach(todo, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, leaf =>
        {
            try { OcrLeaf(dwebp, tesseract, tmp, leaf, scale[leaf], layouts[leaf], ents[leaf], cache, key); }
            catch (Exception ex) { Log("Fehler Blatt " + leaf + ": " + ex.Message); }
            int d = Interlocked.Increment(ref done);
            if (d % 50 == 0) Log("  " + d + " / " + todo.Count + " Seiten");
        });
        if (todo.Count > 0)
            File.WriteAllLines(cacheFile, cache.OrderBy(k => k.Key, StringComparer.Ordinal).Select(k => k.Key + "\t" + k.Value), new UTF8Encoding(false));
        foreach (var kv in ents) foreach (var a in kv.Value) foreach (var e in a) { string v; e.Ocr = cache.TryGetValue(key(kv.Key, e), out v) ? v : ""; }

        // Spaltengrenzen aus dem (korrigierten) Seitenindex
        var bounds = new Dictionary<int, string[]>();
        foreach (var r in ReadCsv(Path.Combine(Out, "seitenindex.csv")))
        {
            int leaf; if (!int.TryParse(G(r, "blatt"), out leaf)) continue;
            bounds[leaf] = new[] { Norm(G(r, "sp1_von")), Norm(G(r, "sp1_bis")), Norm(G(r, "sp2_von")), Norm(G(r, "sp2_bis")) };
        }

        // Korrekturen von Hand
        var corr = ReadCsv(Path.Combine(Out, "eintraege_korrekturen.csv"));
        int applied = 0;

        Log("Lemmaliste laden …");
        var lex = Lexicon.Load(Root);
        LoadCorrCache(Path.Combine(work, "lexcorr.tsv"));

        foreach (var leaf in ents.Keys.OrderBy(k => k))
        {
            double s = scale[leaf];
            for (int c = 0; c < 2; c++)
            {
                var list = ents[leaf][c];
                // Kandidaten aus der OCR
                foreach (var e in list)
                {
                    string raw = LemmaFromLine(e.Ocr);
                    Action<string, double, string> add = (v, conf, src) =>
                    {
                        string n = Norm(v); if (n.Length < 2) return;
                        var ex = e.Cands.FirstOrDefault(x => x.N == n);
                        if (ex == null) e.Cands.Add(new Cand { Val = v, N = n, Conf = conf, Src = src });
                        else if (conf > ex.Conf) { ex.Conf = conf; ex.Src = src; ex.Val = v; }
                    };
                    double dist; string cn = CorrectCached(lex, raw, out dist);
                    if (cn != null) add(lex.Display[cn], dist == 0 ? 0.95 : Math.Max(0.5, 0.88 - 0.15 * dist), dist == 0 ? "ocr" : "lex");
                    if (Norm(raw).Length >= 2) add(raw, 0.7, "ocr");
                    if (Norm(raw).Contains('χ')) add(raw.Replace('χ', 'κ'), 0.66, "ocr");
                }
                // Spaltenkopf als Kandidat für den ersten/letzten Eintrag
                string[] b; bounds.TryGetValue(leaf, out b);
                string lo = b != null ? b[c * 2] : "", hi = b != null ? b[c * 2 + 1] : "";
                if (list.Count > 0 && lo.Length > 0 && !list[0].Cands.Any(x => x.N == lo)) list[0].Cands.Add(new Cand { Val = lo, N = lo, Conf = 0.75, Src = "kopf" });
                if (list.Count > 1 && hi.Length > 0 && !list[list.Count - 1].Cands.Any(x => x.N == hi)) list[list.Count - 1].Cands.Add(new Cand { Val = hi, N = hi, Conf = 0.75, Src = "kopf" });

                // Korrekturen dieser Spalte anwenden
                foreach (var k in corr.Where(r => G(r, "blatt") == leaf.ToString() && G(r, "spalte") == (c + 1).ToString()))
                {
                    int y; if (!int.TryParse(G(k, "y"), out y)) continue;
                    string act = G(k, "aktion").ToLowerInvariant(), lemma = G(k, "lemma");
                    var near = list.OrderBy(e => Math.Abs(e.Y - y)).FirstOrDefault(e => Math.Abs(e.Y - y) <= 14);
                    if (act == "loeschen" || act == "löschen") { if (near != null) { list.Remove(near); applied++; } }
                    else if (Norm(lemma).Length > 0)
                    {
                        var target = near;
                        if (act == "neu" || target == null)
                        {
                            target = new Ent { Col = c, Y = y, T = (int)Math.Round(y / s), B = (int)Math.Round(y / s) + 35 };
                            list.Add(target);
                        }
                        target.Cands.Clear();
                        target.Cands.Add(new Cand { Val = lemma, N = Norm(lemma), Conf = 5, Src = "hand" });
                        target.Flags |= 1; applied++;
                    }
                }
                list.Sort((x, y2) => x.Y.CompareTo(y2.Y));

                // Grenzen weich berücksichtigen: Werte außerhalb [lo, hi] abwerten
                foreach (var e in list)
                    foreach (var cd in e.Cands)
                        if (cd.Src != "hand" && OutOfBounds(cd.N, lo, hi)) cd.Conf *= 0.45;

                ChooseSequence(list);
            }
        }

        SaveCorrCache(Path.Combine(work, "lexcorr.tsv"));

        // Ausgabe: entries.js
        var sb = new StringBuilder("GST.put(\"gemoll/entries\",{\"cols\":[");
        int total = 0, unsure = 0, manual = 0, lexHit = 0; bool firstCol = true;
        foreach (var leaf in ents.Keys.OrderBy(k => k))
        {
            double s = scale[leaf]; var lay = layouts[leaf];
            string[] b; bounds.TryGetValue(leaf, out b);
            for (int c = 0; c < 2; c++)
            {
                var col = lay.Cols[c];
                if (col.Lines.Count == 0) continue;
                int x0 = (int)((col.Left - 14) * s), x1 = (int)((col.Right + 8) * s);
                int y0 = (int)((col.Lines.Min(l => l.T) - 6) * s), y1 = (int)((col.Lines.Max(l => l.B) + 6) * s);
                var firstLine = col.Lines.OrderBy(l => l.T).First();
                int cont = col.Starts.Count == 0 || col.Starts[0].T > firstLine.T + 5 ? 1 : 0;   // Spalte beginnt mitten im Eintrag
                if (!firstCol) sb.Append(',');
                firstCol = false;
                sb.AppendFormat(Inv, "[{0},{1},{2},{3},{4},{5},{6},", leaf, c, x0, x1, y0, y1, cont);
                JStr(sb, b != null ? b[c * 2] : ""); sb.Append(','); JStr(sb, b != null ? b[c * 2 + 1] : ""); sb.Append(",[");
                bool fe = true;
                foreach (var e in ents[leaf][c])
                {
                    if (!fe) sb.Append(',');
                    fe = false;
                    string rawN = Norm(LemmaFromLine(e.Ocr));
                    sb.Append('['); JStr(sb, e.N); sb.Append(','); JStr(sb, e.Val); sb.AppendFormat(Inv, ",{0},{1},{2}", e.Y, (int)Math.Round(Math.Min(1, e.Conf) * 100), e.Flags);
                    if (rawN.Length >= 2 && rawN != e.N) { sb.Append(','); JStr(sb, rawN); }   // Roh-OCR zusätzlich für die unscharfe Suche
                    sb.Append(']');
                    total++; if ((e.Flags & 2) != 0) unsure++; if ((e.Flags & 1) != 0) manual++; if ((e.Flags & 2) == 0 && e.Conf >= 0.9) lexHit++;
                }
                sb.Append("]]");
            }
        }
        sb.Append("]});\n");
        File.WriteAllText(Path.Combine(Out, "entries.js"), sb.ToString(), new UTF8Encoding(false));
        Log(string.Format("Einträge: {0}, sicher (≥0,9): {1} ({2:P0}), unsicher: {3}, von Hand: {4}, Korrekturen angewendet: {5}",
            total, lexHit, lexHit / (double)Math.Max(1, total), unsure, manual, applied));
        Log(string.Format("entries.js: {0:N0} KB", new FileInfo(Path.Combine(Out, "entries.js")).Length / 1024.0));
        return 0;
    }

    // Spaltengrenzen weich prüfen: nur die ersten drei Buchstaben vergleichen (Grenzwerte können selbst OCR-Fehler enthalten)
    static bool OutOfBounds(string n, string lo, string hi)
    {
        Func<string, string> p = x => x.Length > 3 ? x.Substring(0, 3) : x;
        if (lo.Length > 0 && string.CompareOrdinal(p(n), p(lo)) < 0) return true;
        if (hi.Length > 0 && string.CompareOrdinal(p(n), p(hi)) > 0) return true;
        return false;
    }

    // Zwischenspeicher für die Lemma-Korrektur (OCR-Norm -> korrigierte Norm, Abstand)
    static ConcurrentDictionary<string, Tuple<string, double>> CorrCache = new ConcurrentDictionary<string, Tuple<string, double>>();
    static int CorrCacheLoaded;
    static void LoadCorrCache(string path)
    {
        if (!File.Exists(path)) return;
        foreach (var line in File.ReadAllLines(path, Encoding.UTF8))
        {
            var p = line.Split('\t');
            if (p.Length == 3) CorrCache[p[0]] = Tuple.Create(p[1] == "" ? null : p[1], double.Parse(p[2], Inv));
        }
        CorrCacheLoaded = CorrCache.Count;
    }
    static void SaveCorrCache(string path)
    {
        if (CorrCache.Count == CorrCacheLoaded) return;
        File.WriteAllLines(path, CorrCache.OrderBy(k => k.Key, StringComparer.Ordinal)
            .Select(k => k.Key + "\t" + (k.Value.Item1 ?? "") + "\t" + k.Value.Item2.ToString(Inv)), new UTF8Encoding(false));
    }
    static string CorrectCached(Lexicon lex, string raw, out double dist)
    {
        string n = Norm(raw);
        Tuple<string, double> hit;
        if (!CorrCache.TryGetValue(n, out hit))
        {
            double d; string c = lex.Correct(raw, out d);
            hit = Tuple.Create(c, d); CorrCache[n] = hit;
        }
        dist = hit.Item2;
        return hit.Item1;
    }

    // Beste alphabetisch aufsteigende Auswahl innerhalb einer Spalte (Einträge ohne passenden Kandidaten: unsicher)
    static void ChooseSequence(List<Ent> list)
    {
        int n = list.Count; const double Skip = 0.35;
        var best = new double[n][]; var from = new Tuple<int, int>[n][];
        for (int k = 0; k < n; k++)
        {
            var cs = list[k].Cands; best[k] = new double[cs.Count]; from[k] = new Tuple<int, int>[cs.Count];
            for (int c = 0; c < cs.Count; c++)
            {
                double b = cs[c].Conf - Skip * k; Tuple<int, int> fr = null;
                for (int j = Math.Max(0, k - 12); j < k; j++)
                    for (int c2 = 0; c2 < list[j].Cands.Count; c2++)
                    {
                        if (string.CompareOrdinal(list[j].Cands[c2].N, cs[c].N) > 0) continue;
                        double v = best[j][c2] + cs[c].Conf - Skip * (k - j - 1);
                        if (v > b) { b = v; fr = Tuple.Create(j, c2); }
                    }
                best[k][c] = b; from[k][c] = fr;
            }
        }
        var chosen = Enumerable.Repeat(-1, n).ToArray();
        double top = double.MinValue; Tuple<int, int> cur = null;
        for (int k = Math.Max(0, n - 12); k < n; k++)
            for (int c = 0; c < list[k].Cands.Count; c++)
            {
                double v = best[k][c] - Skip * (n - 1 - k);
                if (v > top) { top = v; cur = Tuple.Create(k, c); }
            }
        while (cur != null) { chosen[cur.Item1] = cur.Item2; cur = from[cur.Item1][cur.Item2]; }
        for (int k = 0; k < n; k++)
        {
            var e = list[k];
            if (chosen[k] >= 0)
            {
                var c = e.Cands[chosen[k]];
                e.Val = c.Val; e.N = c.N; e.Conf = c.Conf;
                if (c.Src == "lex") e.Flags |= 4;
            }
            else
            {
                // kein passender Kandidat: Anzeige = OCR, Suchschlüssel leer (Position ergibt sich aus den Nachbarn)
                e.Val = LemmaFromLine(e.Ocr); e.N = ""; e.Conf = 0; e.Flags |= 2;
            }
        }
    }

    const double InkMin = 0.14;   // Schwelle Fettdruck (gemessen: Lemmata 0,16–0,28, Fließtext 0,10–0,19)

    // Schwärzungsgrad am Zeilenanfang: fettes Lemma (Grotesk) ist deutlich „dunkler“ als normaler Text
    public static double Ink(Bitmap page, double s, int left, OLine l)
    {
        int x0 = Math.Max(0, (int)((left - 4) * s)), x1 = Math.Min(page.Width - 1, (int)((left + 150) * s));
        int y0 = Math.Max(0, (int)((l.T + 4) * s)), y1 = Math.Min(page.Height - 1, (int)((l.B - 4) * s));
        if (x1 <= x0 || y1 <= y0) return 0;
        var rect = new Rectangle(x0, y0, x1 - x0, y1 - y0);
        var data = page.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        try
        {
            int dark = 0, total = rect.Width * rect.Height;
            var buf = new byte[data.Stride * rect.Height];
            System.Runtime.InteropServices.Marshal.Copy(data.Scan0, buf, 0, buf.Length);
            for (int y = 0; y < rect.Height; y++)
                for (int x = 0; x < rect.Width; x++)
                {
                    int p = y * data.Stride + x * 3;
                    if (buf[p] + buf[p + 1] + buf[p + 2] < 3 * 110) dark++;
                }
            return dark / (double)total;
        }
        finally { page.UnlockBits(data); }
    }

    static int InkDebug(int leaf)
    {
        string dwebp = FindTool("dwebp.exe"), tmp = Path.Combine(Path.GetTempPath(), "gemoll_build");
        Directory.CreateDirectory(tmp);
        var pagesJs = File.ReadAllText(Path.Combine(Out, "pages.js"));
        var m = Regex.Match(pagesJs, @"\[" + leaf + @",""[^""]*"",\d+,\d+,\d+,\d+,([\d.]+)\]");
        double s = double.Parse(m.Groups[1].Value, Inv);
        var lay = Analyze(ReadAbbyy()[leaf]);
        string png = Path.Combine(tmp, "ink" + leaf + ".png");
        Run(dwebp, "-quiet \"" + Path.Combine(Out, "pages", leaf.ToString("D4") + ".webp") + "\" -o \"" + png + "\"");
        var cache = new Dictionary<string, string>();
        foreach (var line in File.ReadAllLines(Path.Combine(Out, "work", "ocr_entries.tsv"), Encoding.UTF8)) { var p = line.Split('\t'); if (p.Length == 2) cache[p[0]] = p[1]; }
        using (var bmp = new Bitmap(png))
            for (int c = 0; c < 2; c++)
                foreach (var l in lay.Cols[c].Starts)
                {
                    string t; cache.TryGetValue(leaf + "|" + c + "|" + l.T, out t);
                    Console.WriteLine(string.Format(Inv, "{0} T={1,5} L={2,4} ink={3:0.000}  {4}", c, l.T, l.L, Ink(bmp, s, l.L, l), t));
                }
        File.Delete(png);
        return 0;
    }

    // Sammelbild aller Lemma-Ausschnitte einer Spalte -> Tesseract (TSV) -> Text je Zeile
    static void OcrLeaf(string dwebp, string tesseract, string tmp, int leaf, double s, Layout lay, List<Ent>[] ents,
                        ConcurrentDictionary<string, string> cache, Func<int, Ent, string> key)
    {
        string pagePng = Path.Combine(tmp, "p" + leaf + ".png");
        Run(dwebp, "-quiet \"" + Path.Combine(Out, "pages", leaf.ToString("D4") + ".webp") + "\" -o \"" + pagePng + "\"");
        using (var page = new Bitmap(pagePng))
        {
            for (int c = 0; c < 2; c++)
            {
                var list = ents[c];
                if (list.Count == 0) continue;
                var col = lay.Cols[c];
                int cw = (int)(Math.Min(360, (col.Right - col.Left) * 0.52) * s);
                var rects = list.Select(e => new Rectangle(
                    Math.Max(0, (int)((col.Left - 10) * s)), Math.Max(0, (int)((e.T - 5) * s)),
                    cw, (int)((e.B - e.T + 10) * s))).ToList();
                int maxH = rects.Max(r => r.Height), slotH = maxH * 2 + 28, W = cw * 2 + 40;
                string mont = Path.Combine(tmp, "m" + leaf + "_" + c + ".png");
                using (var bmp = new Bitmap(W, slotH * rects.Count + 20))
                using (var g = Graphics.FromImage(bmp))
                {
                    g.Clear(Color.White);
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    for (int i = 0; i < rects.Count; i++)
                    {
                        var r = rects[i];
                        r.Width = Math.Min(r.Width, page.Width - r.X); r.Height = Math.Min(r.Height, page.Height - r.Y);
                        if (r.Width <= 0 || r.Height <= 0) continue;
                        g.DrawImage(page, new Rectangle(20, i * slotH + 14, r.Width * 2, r.Height * 2), r, GraphicsUnit.Pixel);
                    }
                    bmp.Save(mont, ImageFormat.Png);
                }
                var psi = new ProcessStartInfo(tesseract, "\"" + mont + "\" stdout -l grc --psm 6 tsv")
                { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8 };
                string tsv;
                using (var pr = Process.Start(psi)) { tsv = pr.StandardOutput.ReadToEnd(); pr.StandardError.ReadToEnd(); pr.WaitForExit(); }
                File.Delete(mont);
                var words = new List<Tuple<int, int, string>>[list.Count];
                foreach (var line in tsv.Split('\n').Skip(1))
                {
                    var f = line.Split('\t');
                    if (f.Length < 12 || f[0] != "5" || f[11].Trim().Length == 0) continue;
                    int left = int.Parse(f[6]), top = int.Parse(f[7]), h = int.Parse(f[9]);
                    int slot = (top + h / 2) / slotH;
                    if (slot < 0 || slot >= list.Count) continue;
                    if (words[slot] == null) words[slot] = new List<Tuple<int, int, string>>();
                    words[slot].Add(Tuple.Create(top / 8, left, f[11].Trim()));
                }
                for (int i = 0; i < list.Count; i++)
                {
                    string text = words[i] == null ? "" : string.Join(" ", words[i].OrderBy(w => w.Item2).Take(5).Select(w => w.Item3));   // einzeiliger Ausschnitt: von links nach rechts
                    cache[key(leaf, list[i])] = text.Replace('\t', ' ');
                }
            }
        }
        File.Delete(pagePng);
    }
}
