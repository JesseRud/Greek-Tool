// Gemoll (1908) – Aufbereitung des Internet-Archive-Scans für das Greek Study Tool
// Etappen:  pages   – Wörterbuchseiten (JPEG 2000) -> WebP 1400 px, q60, plus Seitenliste mit Skalierung
//           index   – Seitenindex aus Kolumnentiteln (Tesseract) -> seitenindex_auto.csv / seitenindex.csv
//           entries – Eintragsindex (Hängeeinzug + Tesseract), wendet eintraege_korrekturen.csv an -> entries.js
// Aufruf:   GemollBuild.exe <projektordner> <etappe>
// Rohdaten in data\gemoll_raw bleiben unverändert; Ergebnisse in data\gemoll.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

static partial class GemollBuild
{
    const string Id = "bub_gb_3Ig_AQAAMAAJ";
    const int FirstLeaf = 8, LastLeaf = 826;   // Wörterbuchteil: S. 1–819 (Blatt = Seite + 7)
    const int TargetWidth = 1400, Quality = 60;

    static string Root, Raw, Out, Tools;

    static void Log(string s) { Console.WriteLine("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + s); }

    static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        Root = args[0];
        Raw = Path.Combine(Root, "data", "gemoll_raw");
        Out = Path.Combine(Root, "data", "gemoll");
        Tools = Path.Combine(Root, "tools");
        string stage = args.Length > 1 ? args[1] : "pages";
        if (stage == "pages") return Pages(args.Contains("--force"));
        if (stage == "index") return Index();
        if (stage == "entries") return Entries();
        if (stage == "ink") return InkDebug(int.Parse(args[2]));
        if (stage == "layout") { var pg = ReadAbbyy()[int.Parse(args[2])]; var lay = Analyze(pg); Console.WriteLine("W=" + pg.W + " Split=" + lay.Split);
            for (int c = 0; c < 2; c++) Console.WriteLine("Spalte " + c + ": Rand " + lay.Cols[c].Left + ", Zeilen " + lay.Cols[c].Lines.Count + ", Anfänge " + lay.Cols[c].Starts.Count + " | L-Werte: " + string.Join(",", lay.Cols[c].Lines.Select(l => l.L).OrderBy(x => x).Take(25)));
            return 0; }
        Console.Error.WriteLine("Unbekannte Etappe: " + stage);
        return 1;
    }

    static string FindTool(string name)
    {
        var f = Directory.GetFiles(Tools, name, SearchOption.AllDirectories).FirstOrDefault();
        if (f == null) throw new FileNotFoundException(name + " nicht in tools\\ gefunden");
        return f;
    }

    static int Run(string exe, string arguments)
    {
        var psi = new ProcessStartInfo(exe, arguments) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        using (var p = Process.Start(psi))
        {
            p.StandardOutput.ReadToEnd(); p.StandardError.ReadToEnd();
            p.WaitForExit();
            return p.ExitCode;
        }
    }

    // PNG-Kopf lesen (Breite/Höhe), ohne das Bild zu dekodieren
    static void PngSize(string path, out int w, out int h)
    {
        var b = new byte[24];
        using (var f = File.OpenRead(path)) f.Read(b, 0, 24);
        w = (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19];
        h = (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23];
    }

    // ---------- Hilfen: Normalisierung, Vergleich ----------
    // wie im Tool: Kleinbuchstaben, ohne Diakritika, ς/ϲ -> σ, nur griechische Buchstaben
    public static string Norm(string s)
    {
        if (s == null) return "";
        var d = s.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (char c0 in d)
        {
            if (c0 >= '̀' && c0 <= 'ͯ') continue;
            char c = char.ToLowerInvariant(c0);
            if (c == 'ς' || c == 'ϲ') c = 'σ';
            else if (c == 'ϐ') c = 'β'; else if (c == 'ϑ') c = 'θ'; else if (c == 'ϕ') c = 'φ'; else if (c == 'ϰ') c = 'κ'; else if (c == 'ϱ') c = 'ρ';
            if (c >= 'α' && c <= 'ω') sb.Append(c);
        }
        return sb.ToString();
    }

    public static int Lev(string a, string b)
    {
        var d = new int[b.Length + 1];
        for (int j = 0; j <= b.Length; j++) d[j] = j;
        for (int i = 1; i <= a.Length; i++)
        {
            int prev = d[0]; d[0] = i;
            for (int j = 1; j <= b.Length; j++)
            {
                int tmp = d[j];
                d[j] = Math.Min(Math.Min(d[j] + 1, d[j - 1] + 1), prev + (a[i - 1] == b[j - 1] ? 0 : 1));
                prev = tmp;
            }
        }
        return d[b.Length];
    }

    public static double Sim(string a, string b)
    {
        if (a.Length == 0 || b.Length == 0) return 0;
        return 1.0 - Lev(a, b) / (double)Math.Max(a.Length, b.Length);
    }

    // ---------- ABBYY lesen (direkt aus .gz) ----------
    public class OLine { public int L, T, R, B; public int[] CL, CR; }   // CL/CR: Zeichenränder (für das Teilen an der Spaltengrenze)
    public class OPage { public int W, H; public List<OLine> Lines = new List<OLine>(); }

    public static List<OPage> ReadAbbyy()
    {
        var pages = new List<OPage>();
        var s = new System.Xml.XmlReaderSettings { DtdProcessing = System.Xml.DtdProcessing.Ignore, IgnoreWhitespace = true };
        using (var fs = File.OpenRead(Path.Combine(Raw, Id + "_abbyy.gz")))
        using (var z = new GZipStream(fs, CompressionMode.Decompress))
        using (var r = System.Xml.XmlReader.Create(z, s))
        {
            OPage page = null; OLine line = null;
            var chars = new List<int[]>();   // l, r je Zeichen (ohne Leerzeichen)
            r.Read();
            while (!r.EOF)
            {
                if (r.NodeType == System.Xml.XmlNodeType.Element)
                {
                    if (r.LocalName == "page") { page = new OPage { W = int.Parse(r.GetAttribute("width")), H = int.Parse(r.GetAttribute("height")) }; pages.Add(page); }
                    else if (r.LocalName == "line" && page != null)
                    {
                        line = new OLine { L = int.Parse(r.GetAttribute("l")), T = int.Parse(r.GetAttribute("t")), R = int.Parse(r.GetAttribute("r")), B = int.Parse(r.GetAttribute("b")) };
                        chars.Clear();
                        if (r.IsEmptyElement) { page.Lines.Add(line); line = null; }
                    }
                    else if (r.LocalName == "charParams" && line != null)
                    {
                        int cl = int.Parse(r.GetAttribute("l")), cr = int.Parse(r.GetAttribute("r"));
                        string c = r.ReadElementContentAsString();
                        if (c.Trim().Length > 0) chars.Add(new[] { cl, cr });
                        continue;   // ReadElementContentAsString steht bereits auf dem nächsten Knoten
                    }
                }
                else if (r.NodeType == System.Xml.XmlNodeType.EndElement && r.LocalName == "line" && line != null)
                {
                    SplitLine(page, line, chars);
                    line = null;
                }
                r.Read();
            }
        }
        return pages;
    }

    // Zeile an großen Lücken teilen (ABBYY fasst auf manchen Seiten beide Spalten zu einer Zeile zusammen)
    const int GapSplit = 42;
    static void SplitLine(OPage page, OLine line, List<int[]> chars)
    {
        if (chars.Count < 2) { page.Lines.Add(line); return; }
        chars.Sort((a, b) => a[0].CompareTo(b[0]));
        int from = 0, end = chars[0][1];
        for (int i = 1; i <= chars.Count; i++)
        {
            if (i == chars.Count || chars[i][0] - end > GapSplit)
            {
                var seg = chars.GetRange(from, i - from);
                page.Lines.Add(new OLine { L = seg[0][0], T = line.T, R = end, B = line.B, CL = seg.Select(c => c[0]).ToArray(), CR = seg.Select(c => c[1]).ToArray() });
                from = i;
            }
            if (i < chars.Count) end = from == i ? chars[i][1] : Math.Max(end, chars[i][1]);
        }
    }

    // Zeile, die über die Spaltengrenze reicht (Trennlinie als „|“ erkannt), an der Grenze teilen
    static IEnumerable<OLine> CutAtGutter(OLine l, int split)
    {
        if (l.CL == null || l.L >= split - 80 || l.R <= split + 80) { yield return l; yield break; }
        int li = -1, ri = -1;
        for (int i = 0; i < l.CL.Length; i++)
        {
            if (l.CR[i] < split - 12) li = i;
            else if (l.CL[i] > split + 12 && ri < 0) ri = i;
        }
        if (li >= 0) yield return new OLine { L = l.CL[0], T = l.T, R = l.CR[li], B = l.B };
        if (ri >= 0) yield return new OLine { L = l.CL[ri], T = l.T, R = l.CR[l.CL.Length - 1], B = l.B };
        if (li < 0 && ri < 0) yield return l;
    }

    // Seitengeometrie: Kopfzeile, Spalten, Eintragsanfänge (Hängeeinzug) – alles in Originalkoordinaten
    public class Column { public int Left, Right; public double MarginA, MarginB; public List<OLine> Lines = new List<OLine>(); public List<OLine> Starts = new List<OLine>(); }
    public class Layout { public int HeadTop = -1, HeadBottom = -1, Split; public Column[] Cols = new Column[2]; }

    public static Layout Analyze(OPage p)
    {
        var lay = new Layout();
        var lines = p.Lines.Where(l => l.B - l.T >= 12 && l.R - l.L >= 8 && l.T < p.H * 0.955).ToList();
        // Kopfzeile: oberste Zeilen oberhalb von ~10 % der Seite
        var head = lines.Where(l => l.T < p.H * 0.1 && l.B - l.T < 70).ToList();
        var bodyTop = 0;
        if (head.Count > 0)
        {
            int firstB = head.Min(l => l.B);
            head = head.Where(l => l.T < firstB).ToList();
            lay.HeadTop = head.Min(l => l.T); lay.HeadBottom = head.Max(l => l.B);
            bodyTop = lay.HeadBottom + 8;
        }
        // Spaltentrennung: Rand der rechten Spalte = häufigster Zeilenanfang im mittleren Seitenbereich
        // (robust gegen rechtsbündige „Von“-Verweise und Einzelausreißer)
        var body = lines.Where(l => l.T > bodyTop).ToList();
        int rightMargin = MarginPeak(body.Where(l => l.L > p.W * 0.38 && l.L < p.W * 0.66).Select(l => l.L).ToList(), 6);
        lay.Split = rightMargin > 0 ? rightMargin - 25 : p.W / 2;
        body = body.SelectMany(l => CutAtGutter(l, lay.Split - 8)).ToList();
        for (int c = 0; c < 2; c++)
        {
            var col = new Column();
            col.Lines = body.Where(l => c == 0 ? l.L < lay.Split - 40 : l.L >= lay.Split - 40).OrderBy(l => l.T).ToList();
            if (col.Lines.Count > 0)
            {
                // linker Spaltenrand: der am weitesten links liegende deutliche Häufungspunkt der Zeilenanfänge
                // (Eintragsanfänge am Rand, Folgezeilen ~15–20 px eingerückt)
                var ls = col.Lines.Select(l => l.L).ToList();
                int margin = LeftCluster(ls, Math.Max(3, (int)(ls.Count * 0.12)));
                col.Left = margin;
                col.Right = col.Lines.Max(l => l.R);
                // Eintragsbeginn: am Rand (Spiritus/Apostroph dürfen etwas in den Rand ragen).
                // Der Rand wird örtlich bestimmt, weil schief gescannte Seiten einen wandernden Rand haben
                // (Drift bis ~20 px über die Seite ≈ Größe des Hängeeinzugs).
                var cand = col.Lines.Where(l => l.R - l.L > 40 && l.L < margin + 60).ToList();
                double a, b; FitMargin(cand, margin, out a, out b);
                col.MarginA = a; col.MarginB = b;
                col.Starts = cand.Where(l => { double m = a + b * l.T; return l.L <= m + 7 && l.L >= m - 30; }).ToList();
            }
            lay.Cols[c] = col;
        }
        return lay;
    }

    // Spaltenrand als Gerade L = a + b·T (schiefe Scans): kleinster Zeilenanfang je 200-px-Abschnitt,
    // Abschnitte mit nur eingerücktem Text (Formenlisten, Kästen) iterativ verwerfen
    static void FitMargin(List<OLine> lines, int fallback, out double a, out double b)
    {
        a = fallback; b = 0;
        var pts = lines.GroupBy(l => l.T / 200)
            .Select(g => { var ls = g.Select(l => l.L).OrderBy(x => x).ToList(); return new[] { g.Average(l => (double)l.T), (double)(ls.Count > 1 && ls[1] - ls[0] > 25 ? ls[1] : ls[0]) }; })
            .ToList();
        for (int iter = 0; iter < 4 && pts.Count >= 2; iter++)
        {
            double n = pts.Count, sx = pts.Sum(p => p[0]), sy = pts.Sum(p => p[1]), sxx = pts.Sum(p => p[0] * p[0]), sxy = pts.Sum(p => p[0] * p[1]);
            double den = n * sxx - sx * sx;
            if (Math.Abs(den) < 1e-6) { a = sy / n; b = 0; }
            else { b = (n * sxy - sx * sy) / den; a = (sy - b * sx) / n; }
            if (Math.Abs(b) > 0.02) { b = 0; a = pts.Min(p => p[1]); }   // unplausible Schräglage
            double aa = a, bb = b;
            var keep = pts.Where(p => p[1] - (aa + bb * p[0]) <= 8).ToList();
            if (keep.Count == pts.Count || keep.Count < 2) break;
            pts = keep;
        }
    }

    // häufigster Wert (Histogramm mit Fensterbreite w)
    static int MarginPeak(List<int> xs, int w)
    {
        if (xs.Count < 8) return 0;
        int best = 0, bestCount = 0;
        foreach (var x in xs.Distinct())
        {
            int cnt = xs.Count(v => Math.Abs(v - x) <= w);
            if (cnt > bestCount || (cnt == bestCount && x < best)) { bestCount = cnt; best = x; }
        }
        return best;
    }

    // linkester Häufungspunkt mit mindestens minCount Zeilen im Fenster ±4 px; Rückgabe: dessen kleinster Wert
    static int LeftCluster(List<int> xs, int minCount)
    {
        var sorted = xs.OrderBy(x => x).ToList();
        foreach (var x in sorted)
        {
            int cnt = sorted.Count(v => v >= x && v <= x + 8);
            if (cnt >= minCount) return x;
        }
        return sorted[Math.Min(sorted.Count - 1, sorted.Count / 40)];
    }

    // ---------- OCR eines Bildausschnitts mit Tesseract (grc) ----------
    static string Ocr(string dwebp, string tesseract, int leaf, double scale, int x, int y, int w, int h, string tmpName)
    {
        int sx = (int)(x * scale), sy = (int)(y * scale), sw = (int)(w * scale), sh = (int)(h * scale);
        sx = Math.Max(0, sx); sy = Math.Max(0, sy);
        string png = Path.Combine(Path.GetTempPath(), "gemoll_build", tmpName + ".png");
        string webp = Path.Combine(Out, "pages", leaf.ToString("D4") + ".webp");
        if (Run(dwebp, "-quiet -crop " + sx + " " + sy + " " + sw + " " + sh + " -scale " + (sw * 2) + " " + (sh * 2) + " \"" + webp + "\" -o \"" + png + "\"") != 0) return "";
        var psi = new ProcessStartInfo(tesseract, "\"" + png + "\" stdout -l grc --psm 7")
        { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8 };
        string text;
        using (var pr = Process.Start(psi)) { text = pr.StandardOutput.ReadToEnd(); pr.StandardError.ReadToEnd(); pr.WaitForExit(); }
        File.Delete(png);
        return System.Text.RegularExpressions.Regex.Replace(text, @"\s+", " ").Trim();
    }

    // Kolumnentitel "ἀβουκόλητος—ἀγάασθαι" -> (erstes, letztes)
    static string[] SplitHead(string t)
    {
        t = System.Text.RegularExpressions.Regex.Replace(t, "[\"“”„'’·:;.,!?()\\[\\]|]", " ");
        var parts = System.Text.RegularExpressions.Regex.Split(t, @"\s*(?:[—–]+|-{2,}|\s-\s|-(?=\s)|(?<=\s)-)\s*")
            .Select(x => x.Trim()).Where(x => Norm(x).Length > 0).ToList();
        if (parts.Count >= 2) return new[] { FirstWord(parts[0]), FirstWord(parts[parts.Count - 1]) };
        // kein Trennstrich erkannt: an einfachem Bindestrich oder Leerzeichen trennen
        var words = t.Split(new[] { ' ', '-' }, StringSplitOptions.RemoveEmptyEntries).Where(x => Norm(x).Length > 1).ToList();
        if (words.Count >= 2) return new[] { words[0], words[words.Count - 1] };
        return new[] { words.FirstOrDefault() ?? "", "" };
    }

    static string FirstWord(string s)
    {
        var w = s.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault(x => Norm(x).Length > 0);
        return w ?? "";
    }

    // erstes Wort einer Eintragszeile (Lemma), ohne Silbentrennstriche
    static string LemmaFromLine(string t)
    {
        t = System.Text.RegularExpressions.Regex.Replace(t ?? "", "^[^\\p{L}]+", "");
        // Homographen-Nummern vor dem Lemma überspringen: „1. σπιλάς“, „I. σπίλος“ (OCR liest I oft als griech. Ι/ι/l)
        for (int k = 0; k < 2; k++)
        {
            var num = System.Text.RegularExpressions.Regex.Match(t, @"^(?:[IΙιl|1-9]{1,3}|V|II|ΙΙ)\s*[.,:]?\s+(?=\p{L})");
            if (!num.Success) break;
            t = t.Substring(num.Length);
        }
        var m = System.Text.RegularExpressions.Regex.Match(t, @"^[\p{L}\p{M}’'᾽\-]+");
        return m.Success ? m.Value.Replace("-", "").Trim('\'', '’') : "";
    }

    // ---------- OCR-Korrektur über bekannte Lemmata (Pape, LSJ, Wiktionary aus data\lex) ----------
    public class Lexicon
    {
        public Dictionary<string, string> Display = new Dictionary<string, string>();       // norm -> Anzeigeform
        public Dictionary<char, List<string>> ByFirst = new Dictionary<char, List<string>>();
        public Dictionary<string, List<string>> ByMid = new Dictionary<string, List<string>>(); // Buchstaben 2–3

        public static Lexicon Load(string root)
        {
            var lx = new Lexicon();
            var entryRe = new System.Text.RegularExpressions.Regex(@"""l"":""([^""]+)""([^}]*)");
            foreach (var f in Directory.GetFiles(Path.Combine(root, "data", "lex"), "*.js"))
            {
                foreach (System.Text.RegularExpressions.Match m in entryRe.Matches(File.ReadAllText(f, Encoding.UTF8)))
                {
                    string l = m.Groups[1].Value, n = Norm(l);
                    if (n.Length < 2) continue;
                    bool pape = m.Groups[2].Value.Contains("\"pa\":1");
                    string old;
                    if (!lx.Display.TryGetValue(n, out old) || (pape && !old.StartsWith("\u0001"))) lx.Display[n] = (pape ? "\u0001" : "") + l;
                }
            }
            foreach (var k in lx.Display.Keys.ToList())
            {
                lx.Display[k] = lx.Display[k].TrimStart('\u0001');
                List<string> a;
                if (!lx.ByFirst.TryGetValue(k[0], out a)) { a = new List<string>(); lx.ByFirst[k[0]] = a; }
                a.Add(k);
                if (k.Length >= 3)
                {
                    string mid = k.Substring(1, 2);
                    if (!lx.ByMid.TryGetValue(mid, out a)) { a = new List<string>(); lx.ByMid[mid] = a; }
                    a.Add(k);
                }
            }
            return lx;
        }

        // typische Verwechslungen der OCR in der fetten Kopf-/Lemmaschrift
        static readonly string[] Confusions = { "κχ", "ει", "οω", "νυ", "ηι", "ησ", "ιλ", "ρφ", "θο", "γν", "ζξ", "πτ", "ασ", "οσ", "μν" };
        static bool Confusable(char a, char b)
        {
            foreach (var p in Confusions) if ((p[0] == a && p[1] == b) || (p[0] == b && p[1] == a)) return true;
            return false;
        }

        public static double WLev(string a, string b, double limit)
        {
            var d = new double[b.Length + 1];
            for (int j = 0; j <= b.Length; j++) d[j] = j;
            for (int i = 1; i <= a.Length; i++)
            {
                double prev = d[0]; d[0] = i; double rowMin = d[0];
                for (int j = 1; j <= b.Length; j++)
                {
                    double tmp = d[j];
                    double sub = a[i - 1] == b[j - 1] ? 0 : (Confusable(a[i - 1], b[j - 1]) ? 0.35 : 1);
                    d[j] = Math.Min(Math.Min(d[j] + 1, d[j - 1] + 1), prev + sub);
                    prev = tmp; if (d[j] < rowMin) rowMin = d[j];
                }
                if (rowMin > limit) return 99;
            }
            return d[b.Length];
        }

        // beste bekannte Form; dist = gewichtete Abweichung (0 = exakt)
        public string Correct(string ocr, out double dist)
        {
            string n = Norm(ocr); dist = 99;
            if (n.Length < 2) return null;
            if (Display.ContainsKey(n)) { dist = 0; return n; }
            double limit = Math.Min(2.5, 0.22 * n.Length + 0.5);
            var cands = new HashSet<string>();
            List<string> a;
            foreach (char f in new[] { n[0], Alt(n[0]) }) if (ByFirst.TryGetValue(f, out a)) foreach (var c in a) cands.Add(c);
            if (n.Length >= 3 && ByMid.TryGetValue(n.Substring(1, 2), out a)) foreach (var c in a) cands.Add(c);
            string best = null;
            foreach (var c in cands)
            {
                if (Math.Abs(c.Length - n.Length) > 2) continue;
                double dd = WLev(n, c, limit);
                if (dd < dist || (dd == dist && best != null && string.CompareOrdinal(c, best) < 0)) { dist = dd; best = c; }
            }
            return dist <= limit ? best : null;
        }
        static char Alt(char c) { foreach (var p in Confusions) { if (p[0] == c) return p[1]; if (p[1] == c) return p[0]; } return c; }
    }

    // ---------- Etappe 3: Seitenindex ----------
    static int Index()
    {
        string dwebp = FindTool("dwebp.exe"), tesseract = FindTool("tesseract.exe");
        Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "gemoll_build"));
        string work = Path.Combine(Out, "work"); Directory.CreateDirectory(work);
        Log("ABBYY lesen …");
        var abbyy = ReadAbbyy();
        Log("ABBYY: " + abbyy.Count + " Seiten");

        // Seitenliste (Skalierung, Druckseite)
        var pagesJs = File.ReadAllText(Path.Combine(Out, "pages.js"));
        var meta = new Dictionary<int, Tuple<string, double>>();
        foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(pagesJs, @"\[(\d+),""([^""]*)"",\d+,\d+,\d+,\d+,([\d.]+)\]"))
            meta[int.Parse(m.Groups[1].Value)] = Tuple.Create(m.Groups[2].Value, double.Parse(m.Groups[3].Value, System.Globalization.CultureInfo.InvariantCulture));

        // OCR-Zwischenspeicher
        string cacheFile = Path.Combine(work, "ocr_index.tsv");
        var cache = new System.Collections.Concurrent.ConcurrentDictionary<string, string>();
        if (File.Exists(cacheFile))
            foreach (var line in File.ReadAllLines(cacheFile, Encoding.UTF8)) { var p = line.Split('\t'); if (p.Length == 2) cache[p[0]] = p[1]; }
        int before = cache.Count;

        var layouts = new Dictionary<int, Layout>();
        var jobs = new List<Tuple<string, int, int, int, int, int>>(); // key, leaf, x, y, w, h (Original)
        foreach (var leaf in meta.Keys.OrderBy(k => k))
        {
            var p = abbyy[leaf];
            var lay = Analyze(p);
            layouts[leaf] = lay;
            int margin = 6;
            if (lay.HeadTop >= 0)
            {
                int y = lay.HeadTop - margin, h = lay.HeadBottom - lay.HeadTop + 2 * margin;
                int l0 = lay.Cols[0].Left > 0 ? lay.Cols[0].Left - 10 : (int)(p.W * 0.06);
                int r1 = lay.Cols[1].Right > 0 ? lay.Cols[1].Right + 10 : (int)(p.W * 0.94);
                int cm = (lay.Split + (lay.Cols[0].Right > 0 ? lay.Cols[0].Right : lay.Split)) / 2; // Seitenmitte zwischen den Spalten
                jobs.Add(Tuple.Create(leaf + "|hL", leaf, l0, y, cm - 55 - l0, h));
                jobs.Add(Tuple.Create(leaf + "|hR", leaf, cm + 55, y, r1 - cm - 55, h));
            }
            for (int c = 0; c < 2; c++)
            {
                var col = lay.Cols[c];
                if (col.Starts.Count == 0) continue;
                int w = Math.Max(200, (col.Right - col.Left) * 55 / 100);
                var first = col.Starts.First(); var last = col.Starts.Last();
                jobs.Add(Tuple.Create(leaf + "|e" + c + "F", leaf, col.Left - 6, first.T - 5, w, first.B - first.T + 10));
                jobs.Add(Tuple.Create(leaf + "|e" + c + "L", leaf, col.Left - 6, last.T - 5, w, last.B - last.T + 10));
            }
        }
        WriteReviewBoxes(jobs, meta);
        var todo = jobs.Where(j => !cache.ContainsKey(j.Item1)).ToList();
        Log("OCR-Ausschnitte: " + jobs.Count + ", davon neu: " + todo.Count);
        int done = 0;
        Parallel.ForEach(todo, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, j =>
        {
            string text = Ocr(dwebp, tesseract, j.Item2, meta[j.Item2].Item2, j.Item3, j.Item4, j.Item5, j.Item6, j.Item1.Replace('|', '_'));
            cache[j.Item1] = text.Replace('\t', ' ');
            int d = Interlocked.Increment(ref done);
            if (d % 400 == 0) Log("  " + d + " / " + todo.Count);
        });
        if (cache.Count != before)
            File.WriteAllLines(cacheFile, cache.OrderBy(k => k.Key, StringComparer.Ordinal).Select(k => k.Key + "\t" + k.Value), new UTF8Encoding(false));

        // Werte je Seite zusammenstellen (OCR -> bekannte Lemmata)
        Log("Lemmaliste laden …");
        var lex = Lexicon.Load(Root);
        Log("Bekannte Lemmata: " + lex.Display.Count);
        var rows = new List<IndexRow>();
        var cands = new List<List<Cand>>();   // pro Feld (4 je Seite) mögliche Werte
        foreach (var leaf in meta.Keys.OrderBy(k => k))
        {
            Func<string, string> get = k => { string v; return cache.TryGetValue(leaf + "|" + k, out v) ? v : ""; };
            var hl = SplitHead(get("hL")); var hr = SplitHead(get("hR"));
            var row = new IndexRow { Leaf = leaf, Page = meta[leaf].Item1 };
            string[] entry = { LemmaFromLine(get("e0F")), LemmaFromLine(get("e0L")), LemmaFromLine(get("e1F")), LemmaFromLine(get("e1L")) };
            string[] head = { hl[0], hl[1], hr[0], hr[1] };
            for (int i = 0; i < 4; i++)
            {
                string h = head[i], e = entry[i];
                row.Ocr[i] = h; row.Entry[i] = e;
                var list = new List<Cand>();
                Action<string, double, string> add = (v, c, src) =>
                {
                    string n = Norm(v);
                    if (n.Length < 2 && src != "fest") return;
                    var ex = list.FirstOrDefault(x => x.N == n);
                    if (ex == null) list.Add(new Cand { Val = v, N = n, Conf = c, Src = src });
                    else if (c > ex.Conf) { ex.Conf = c; ex.Src = src; ex.Val = v; }
                };
                double dh, de;
                string ch = lex.Correct(h, out dh), ce = lex.Correct(e, out de);
                if (ch != null) add(lex.Display[ch], dh == 0 ? 0.97 : Math.Max(0.55, 0.9 - 0.15 * dh), dh == 0 ? "Kopf" : "Kopf*");
                if (Norm(h).Length >= 3) add(h, 0.72, "Kopf?");
                if (Norm(h).Contains('χ')) add(h.Replace('χ', 'κ'), 0.68, "Kopf κ");
                if (ce != null) add(lex.Display[ce], ce == ch ? 0.97 : 0.5, "Eintrag");
                else if (Norm(e).Length >= 3) add(e, 0.4, "Eintrag?");
                if (leaf == FirstLeaf && i == 0) add("α", 1, "fest");
                cands.Add(list);
            }
            rows.Add(row);
        }

        // Auswahl: Folge sp1_von <= sp1_bis <= sp2_von <= sp2_bis <= nächste Seite … mit maximaler Konfidenz
        // (dynamische Programmierung; Felder ohne passenden Kandidaten werden übersprungen und markiert)
        int S = cands.Count; const int Window = 10; const double SkipPenalty = 0.45;
        var best = new double[S][]; var from = new Tuple<int, int>[S][];
        for (int k = 0; k < S; k++)
        {
            best[k] = new double[cands[k].Count]; from[k] = new Tuple<int, int>[cands[k].Count];
            for (int c = 0; c < cands[k].Count; c++)
            {
                double b = cands[k][c].Conf - SkipPenalty * k; Tuple<int, int> fr = null;   // Start (alles davor übersprungen)
                for (int j = Math.Max(0, k - Window); j < k; j++)
                    for (int c2 = 0; c2 < cands[j].Count; c2++)
                    {
                        if (string.CompareOrdinal(cands[j][c2].N, cands[k][c].N) > 0) continue;
                        double v = best[j][c2] + cands[k][c].Conf - SkipPenalty * (k - j - 1);
                        if (v > b) { b = v; fr = Tuple.Create(j, c2); }
                    }
                best[k][c] = b; from[k][c] = fr;
            }
        }
        var chosen = new int[S]; for (int k = 0; k < S; k++) chosen[k] = -1;
        double top = double.MinValue; Tuple<int, int> cur = null;
        for (int k = Math.Max(0, S - Window); k < S; k++)
            for (int c = 0; c < cands[k].Count; c++)
            {
                double v = best[k][c] - SkipPenalty * (S - 1 - k);
                if (v > top) { top = v; cur = Tuple.Create(k, c); }
            }
        while (cur != null) { chosen[cur.Item1] = cur.Item2; cur = from[cur.Item1][cur.Item2]; }

        string[] slotName = { "sp1_von", "sp1_bis", "sp2_von", "sp2_bis" };
        for (int k = 0; k < S; k++)
        {
            var r = rows[k / 4]; int i = k % 4;
            if (chosen[k] >= 0)
            {
                var c = cands[k][chosen[k]];
                r.Vals[i] = c.Val; r.Conf[i] = c.Conf; r.Src[i] = c.Src;
            }
            else
            {
                var c = cands[k].OrderByDescending(x => x.Conf).FirstOrDefault();
                r.Vals[i] = c != null ? c.Val : ""; r.Conf[i] = c != null ? c.Conf * 0.4 : 0; r.Src[i] = c != null ? c.Src : "-";
                r.Flags.Add(slotName[i] + (c == null ? " fehlt" : " passt nicht ins Alphabet"));
            }
        }

        // CSV (Semikolon, UTF-8 mit BOM für Excel)
        var csv = new StringBuilder();
        csv.AppendLine("blatt;druckseite;erstes_lemma;letztes_lemma;konfidenz;sp1_von;sp1_bis;sp2_von;sp2_bis;pruefung;quelle;ocr_kopf;ocr_eintraege");
        int low = 0, flagged = 0;
        foreach (var r in rows)
        {
            double conf = r.Conf.Min();
            if (conf < 0.7) low++;
            if (r.Flags.Count > 0) flagged++;
            csv.AppendLine(string.Join(";", new[] {
                r.Leaf.ToString(), r.Page, r.Vals[0], r.Vals[3], conf.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture),
                r.Vals[0], r.Vals[1], r.Vals[2], r.Vals[3], string.Join(", ", r.Flags),
                string.Join("/", r.Src), string.Join(" | ", r.Ocr), string.Join(" | ", r.Entry) }.Select(CsvField)));
        }
        string auto = Path.Combine(Out, "seitenindex_auto.csv");
        File.WriteAllText(auto, csv.ToString(), new UTF8Encoding(true));
        string main = Path.Combine(Out, "seitenindex.csv");
        if (!File.Exists(main)) File.Copy(auto, main);
        else Log("seitenindex.csv existiert bereits (von Hand korrigiert?) – nicht überschrieben; neue Fassung: seitenindex_auto.csv");
        Log(string.Format("Seitenindex: {0} Seiten, Konfidenz < 0,7: {1}, Alphabet-Ausreißer: {2}", rows.Count, low, flagged));
        return 0;
    }

    // Ausschnitt-Positionen für die Prüfansicht (in Bildkoordinaten der WebP-Seiten)
    static void WriteReviewBoxes(List<Tuple<string, int, int, int, int, int>> jobs, Dictionary<int, Tuple<string, double>> meta)
    {
        var inv = System.Globalization.CultureInfo.InvariantCulture;
        var sb = new StringBuilder("window.GEMOLL_BOXES={");
        bool first = true;
        foreach (var g in jobs.GroupBy(j => j.Item2).OrderBy(g => g.Key))
        {
            double s = meta[g.Key].Item2;
            if (!first) sb.Append(',');
            first = false;
            sb.Append('"').Append(g.Key).Append("\":{");
            bool f2 = true;
            foreach (var j in g)
            {
                string kind = j.Item1.Substring(j.Item1.IndexOf('|') + 1);
                if (!f2) sb.Append(',');
                f2 = false;
                sb.AppendFormat(inv, "\"{0}\":[{1},{2},{3},{4}]", kind,
                    (int)Math.Max(0, j.Item3 * s), (int)Math.Max(0, j.Item4 * s), (int)(j.Item5 * s), (int)(j.Item6 * s));
            }
            sb.Append('}');
        }
        sb.Append("};\n");
        File.WriteAllText(Path.Combine(Out, "review_boxes.js"), sb.ToString(), new UTF8Encoding(false));
    }

    static string CsvField(string s)
    {
        s = s ?? "";
        return s.IndexOfAny(new[] { ';', '"', '\n' }) >= 0 ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;
    }

    public class Cand { public string Val, N, Src; public double Conf; }

    public class IndexRow
    {
        public int Leaf; public string Page;
        public string[] Vals = new string[4], Src = new string[4], Entry = new string[4], Ocr = new string[4];
        public double[] Conf = new double[4];
        public List<string> Flags = new List<string>();
    }

    // ---------- Etappe 2: Seitenbilder ----------
    static int Pages(bool force)
    {
        string opj = FindTool("opj_decompress.exe"), cwebp = FindTool("cwebp.exe");
        string pagesDir = Path.Combine(Out, "pages");
        string tmp = Path.Combine(Path.GetTempPath(), "gemoll_build");
        Directory.CreateDirectory(pagesDir); Directory.CreateDirectory(tmp);

        // Druckseiten aus page_numbers.json (Blatt -> Seite)
        var pageNo = new Dictionary<int, string>();
        var json = File.ReadAllText(Path.Combine(Raw, Id + "_page_numbers.json"));
        foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(json, "\"pageNumber\":\\s*\"([^\"]*)\"[^}]*?\"leafNum\":\\s*(\\d+)"))
            pageNo[int.Parse(m.Groups[2].Value)] = m.Groups[1].Value;

        // benötigte JP2 aus dem ZIP holen (nur Wörterbuchseiten)
        var todo = new List<int>();
        using (var zip = ZipFile.OpenRead(Path.Combine(Raw, Id + "_jp2.zip")))
        {
            foreach (var e in zip.Entries)
            {
                var name = Path.GetFileNameWithoutExtension(e.Name);
                int us = name.LastIndexOf('_'); int leaf;
                if (us < 0 || !int.TryParse(name.Substring(us + 1), out leaf) || leaf < FirstLeaf || leaf > LastLeaf) continue;
                if (!force && File.Exists(Path.Combine(pagesDir, leaf.ToString("D4") + ".webp")) && File.Exists(Path.Combine(tmp, leaf + ".size"))) continue;
                e.ExtractToFile(Path.Combine(tmp, leaf + ".jp2"), true);
                todo.Add(leaf);
            }
        }
        Log("Zu konvertieren: " + todo.Count + " Seiten");

        int done = 0, failed = 0;
        Parallel.ForEach(todo, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, leaf =>
        {
            string jp2 = Path.Combine(tmp, leaf + ".jp2"), png = Path.Combine(tmp, leaf + ".png");
            string webp = Path.Combine(pagesDir, leaf.ToString("D4") + ".webp");
            try
            {
                if (Run(opj, "-i \"" + jp2 + "\" -o \"" + png + "\"") != 0) throw new Exception("opj_decompress");
                int w, h; PngSize(png, out w, out h);
                if (Run(cwebp, "-quiet -q " + Quality + " -m 6 -resize " + TargetWidth + " 0 \"" + png + "\" -o \"" + webp + "\"") != 0) throw new Exception("cwebp");
                File.WriteAllText(Path.Combine(tmp, leaf + ".size"), w + " " + h);
            }
            catch (Exception ex) { Interlocked.Increment(ref failed); Log("Fehler Blatt " + leaf + ": " + ex.Message); }
            finally { File.Delete(jp2); if (File.Exists(png)) File.Delete(png); }
            int d = Interlocked.Increment(ref done);
            if (d % 50 == 0) Log("  " + d + " / " + todo.Count);
        });

        // Seitenliste: Blatt, Druckseite, Originalgröße, Bildgröße, Skalierung (Original -> Bild)
        var sb = new StringBuilder("GST.put(\"gemoll/pages\",[");
        long total = 0; int count = 0;
        for (int leaf = FirstLeaf; leaf <= LastLeaf; leaf++)
        {
            string webp = Path.Combine(pagesDir, leaf.ToString("D4") + ".webp");
            string sizeFile = Path.Combine(tmp, leaf + ".size");
            if (!File.Exists(webp) || !File.Exists(sizeFile)) { Log("fehlt: Blatt " + leaf); continue; }
            var parts = File.ReadAllText(sizeFile).Split(' ');
            int ow = int.Parse(parts[0]), oh = int.Parse(parts[1]);
            int ih = (int)Math.Round(oh * (double)TargetWidth / ow);
            string pn; pageNo.TryGetValue(leaf, out pn);
            if (count > 0) sb.Append(',');
            sb.AppendFormat(System.Globalization.CultureInfo.InvariantCulture, "[{0},\"{1}\",{2},{3},{4},{5},{6:0.######}]",
                leaf, pn ?? "", ow, oh, TargetWidth, ih, TargetWidth / (double)ow);
            total += new FileInfo(webp).Length; count++;
        }
        sb.Append("]);\n");
        File.WriteAllText(Path.Combine(Out, "pages.js"), sb.ToString(), new UTF8Encoding(false));
        Log(string.Format("Fertig: {0} Seiten, {1:N0} MB, Fehler: {2}", count, total / 1048576.0, failed));
        return failed == 0 ? 0 : 2;
    }
}