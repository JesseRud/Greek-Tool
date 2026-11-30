// Greek Study Tool – Datenaufbereitung
// Liest PerseusDL (Treebank, LSJ, canonical-greekLit) und Wiktionary (kaikki.org)
// und erzeugt JS-Datendateien für die HTML-Oberfläche (funktionieren auch per file://).
// C# 5 (kompatibel mit dem csc.exe des .NET Framework 4).
using System;
using System.Collections.Generic;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using System.Xml.Linq;
using System.Web.Script.Serialization;

static class G
{
    // ---------- Normalisierung ----------
    static bool IsSpacingMark(char c)
    {
        return c == '\'' || c == '’' || c == 'ʼ' || c == '΄' || c == '΅' || c == '᾽' ||
               c == '᾿' || c == '῀' || c == '῁' || (c >= '῍' && c <= '῏') ||
               (c >= '῝' && c <= '῟') || (c >= '῭' && c <= '`') || c == '´' ||
               c == '῾' || c == '´' || c == '`';
    }

    // Suchschlüssel: ohne Akzente/Hauchzeichen, klein, σ statt ς
    public static string Norm(string s)
    {
        string d = s.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(d.Length);
        foreach (char c in d)
        {
            if (c >= '̀' && c <= 'ͯ') continue;
            if (IsSpacingMark(c)) continue;
            char l = char.ToLowerInvariant(c);
            if (l == 'ς' || l == 'ϲ') l = 'σ';
            else if (l == 'ϐ') l = 'β';
            else if (l == 'ϑ') l = 'θ';
            else if (l == 'ϕ') l = 'φ';
            sb.Append(l);
        }
        return sb.ToString();
    }

    // Anzeigeform: ohne Längenzeichen, Gravis -> Akut
    public static string Clean(string s)
    {
        string d = s.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(d.Length);
        foreach (char c in d)
        {
            if (c == '̄' || c == '̆') continue;
            sb.Append(c == '̀' ? '́' : c);
        }
        return sb.ToString().Normalize(NormalizationForm.FormC).Trim();
    }

    public static string StripLength(string s)
    {
        string d = s.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(d.Length);
        foreach (char c in d) if (c != '̄' && c != '̆') sb.Append(c);
        return sb.ToString().Normalize(NormalizationForm.FormC).Trim();
    }

    public static bool IsGreek(string s)
    {
        bool any = false;
        foreach (char c in s)
        {
            if ((c >= 'Ͱ' && c <= 'Ͽ') || (c >= 'ἀ' && c <= '῿')) any = true;
            else if (char.IsLetter(c)) return false;
        }
        return any;
    }

    public static bool IsGreekish(string s)
    {
        foreach (char c in s)
            if ((c >= 'Ͱ' && c <= 'Ͽ') || (c >= 'ἀ' && c <= '῿')) return true;
        return false;
    }

    const string GreekLetters ="αβγδεζηθικλμνξοπρστυφχψωϝ";
    const string LatinKeys = "abgdezhqiklmncoprstufxywv";

    public static string FileKey(string norm)
    {
        var sb = new StringBuilder();
        for (int i = 0; i < Math.Min(2, norm.Length); i++)
        {
            int k = GreekLetters.IndexOf(norm[i]);
            sb.Append(k >= 0 ? LatinKeys[k] : '_');
        }
        return sb.Length == 0 ? "_" : sb.ToString();
    }

    // ---------- Beta-Code -> Unicode ----------
    static readonly Dictionary<char, char> BL = new Dictionary<char, char>();
    static G()
    {
        string b = "abgdezhqiklmncoprstufxywv";
        string g = "αβγδεζηθικλμνξοπρστυφχψωϝ";
        for (int i = 0; i < b.Length; i++) BL[b[i]] = g[i];
    }
    static char Comb(char d)
    {
        switch (d)
        {
            case ')': return '̓';
            case '(': return '̔';
            case '/': return '́';
            case '\\': return '̀';
            case '=': return '͂';
            case '+': return '̈';
            case '|': return 'ͅ';
        }
        return d;
    }
    const string Dia = ")(/\\=+|";

    public static string Beta(string b)
    {
        var sb = new StringBuilder();
        int i = 0;
        while (i < b.Length)
        {
            char c = b[i];
            if (c == '*')
            {
                i++;
                var dia = new StringBuilder();
                while (i < b.Length && Dia.IndexOf(b[i]) >= 0) { dia.Append(b[i]); i++; }
                if (i < b.Length && BL.ContainsKey(char.ToLowerInvariant(b[i])))
                {
                    sb.Append(char.ToUpperInvariant(BL[char.ToLowerInvariant(b[i])]));
                    i++;
                    foreach (char d in dia.ToString()) sb.Append(Comb(d));
                }
                continue;
            }
            char lc = char.ToLowerInvariant(c);
            if (lc >= 'a' && lc <= 'z' && BL.ContainsKey(lc))
            {
                char g = BL[lc];
                if (lc == 's')
                {
                    if (i + 1 < b.Length && b[i + 1] == '1') { g = 'σ'; i++; }
                    else if (i + 1 < b.Length && b[i + 1] == '2') { g = 'ς'; i++; }
                    else if (i + 1 < b.Length && b[i + 1] == '3') { g = 'ϲ'; i++; }
                    else
                    {
                        int j = i + 1;
                        while (j < b.Length && (Dia.IndexOf(b[j]) >= 0 || b[j] == '^' || b[j] == '_')) j++;
                        if (j >= b.Length || !char.IsLetter(b[j])) g = 'ς';
                    }
                }
                sb.Append(g);
                i++;
                continue;
            }
            if (Dia.IndexOf(c) >= 0) { sb.Append(Comb(c)); i++; continue; }
            if (c == '^' || c == '_') { i++; continue; }
            if (c == ':') { sb.Append('·'); i++; continue; }
            if (c == '\'') { sb.Append('’'); i++; continue; }
            if (c == '#') { sb.Append('ʹ'); i++; while (i < b.Length && char.IsDigit(b[i])) i++; continue; }
            sb.Append(c);
            i++;
        }
        return sb.ToString().Normalize(NormalizationForm.FormC);
    }

    // ---------- JSON-Ausgabe ----------
    public static void Json(StringBuilder sb, object o)
    {
        if (o == null) { sb.Append("null"); return; }
        var s = o as string;
        if (s != null) { Str(sb, s); return; }
        if (o is int || o is long) { sb.Append(o.ToString()); return; }
        if (o is bool) { sb.Append((bool)o ? "1" : "0"); return; }
        var d = o as IDictionary<string, object>;
        if (d != null)
        {
            sb.Append('{');
            bool first = true;
            foreach (var kv in d)
            {
                if (!first) sb.Append(',');
                first = false;
                Str(sb, kv.Key);
                sb.Append(':');
                Json(sb, kv.Value);
            }
            sb.Append('}');
            return;
        }
        var e = o as System.Collections.IEnumerable;
        if (e != null)
        {
            sb.Append('[');
            bool first = true;
            foreach (var x in e)
            {
                if (!first) sb.Append(',');
                first = false;
                Json(sb, x);
            }
            sb.Append(']');
            return;
        }
        Str(sb, o.ToString());
    }

    public static void Str(StringBuilder sb, string s)
    {
        sb.Append('"');
        foreach (char c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': break;
                case '\t': sb.Append(' '); break;
                default:
                    if (c < 0x20 || c == (char)0x2028 || c == (char)0x2029) sb.AppendFormat("\\u{0:x4}", (int)c);
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
    }

    public static void WriteJs(string path, string key, object data)
    {
        var sb = new StringBuilder();
        sb.Append("GST.put(");
        Str(sb, key);
        sb.Append(',');
        Json(sb, data);
        sb.Append(");\n");
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        File.WriteAllText(path, sb.ToString(), new UTF8Encoding(false));
    }

    public static string Esc(string s)
    {
        return s.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
    }

    public static readonly Regex WS = new Regex(@"\s+", RegexOptions.Compiled);
}

// ---------- Morphologie ----------
class MRow
{
    public string Form, Lemma, Tag, Dial;
    public int Count;
    public int Src; // 1 = Treebank, 2 = Wiktionary
    public bool Plain; // in Wiktionary auch ohne Dialektangabe (Standardform)
    public string OutDial { get { return Plain ? null : Dial; } }
}

class Lex
{
    public string L, Pos, Head, LsjShort, PapeShort;
    public bool Pape;
    public List<string> De = new List<string>();
    public List<string> En = new List<string>();
    public bool Lsj;
    public int Freq;
}

static class Tags
{
    public static readonly Dictionary<string, string> PosMap = new Dictionary<string, string>
    {
        {"noun","n"},{"name","n"},{"verb","v"},{"adj","a"},{"adv","d"},{"pron","p"},{"det","l"},
        {"article","l"},{"num","m"},{"prep","r"},{"postp","r"},{"conj","c"},{"particle","g"},{"intj","i"},
        {"participle","v"},{"suffix","-"},{"prefix","-"}
    };

    public static readonly Dictionary<string, KeyValuePair<int, char>> TagMap = new Dictionary<string, KeyValuePair<int, char>>();
    static void M(string t, int pos, char v) { TagMap[t] = new KeyValuePair<int, char>(pos, v); }
    static Tags()
    {
        M("first-person", 1, '1'); M("second-person", 1, '2'); M("third-person", 1, '3');
        M("singular", 2, 's'); M("plural", 2, 'p'); M("dual", 2, 'd');
        M("present", 3, 'p'); M("imperfect", 3, 'i'); M("perfect", 3, 'r'); M("pluperfect", 3, 'l');
        M("future", 3, 'f'); M("aorist", 3, 'a'); M("future-perfect", 3, 't');
        M("indicative", 4, 'i'); M("subjunctive", 4, 's'); M("optative", 4, 'o'); M("infinitive", 4, 'n');
        M("imperative", 4, 'm'); M("participle", 4, 'p');
        M("active", 5, 'a'); M("middle", 5, 'm'); M("passive", 5, 'p'); M("mediopassive", 5, 'e');
        M("masculine", 6, 'm'); M("feminine", 6, 'f'); M("neuter", 6, 'n');
        M("nominative", 7, 'n'); M("genitive", 7, 'g'); M("dative", 7, 'd'); M("accusative", 7, 'a'); M("vocative", 7, 'v');
        M("locative", 7, 'l');
        M("comparative", 8, 'c'); M("superlative", 8, 's');
    }

    public static readonly Dictionary<string, string> Dialects = new Dictionary<string, string>
    {
        {"Epic","episch"},{"Homeric","homerisch"},{"Attic","attisch"},{"Doric","dorisch"},{"Ionic","ionisch"},
        {"Aeolic","äolisch"},{"Koine","Koine"},{"Laconian","lakonisch"},{"Boeotian","böotisch"},
        {"Arcadocypriot","arkadokyprisch"},{"Lesbian","lesbisch"},{"poetic","poetisch"},{"Byzantine","byzantinisch"},
        {"Old-Attic","altattisch"},{"Cretan","kretisch"},{"Thessalian","thessalisch"},{"Elean","elisch"}
    };

    public static ConcurrentDictionary<string, int> Unknown = new ConcurrentDictionary<string, int>();

    public static string Build(string pos, IEnumerable<string> tags, out string dial)
    {
        char[] t = "---------".ToCharArray();
        string p;
        if (pos != null && PosMap.TryGetValue(pos, out p)) t[0] = p[0];
        dial = null;
        var dl = new List<string>();
        foreach (var tg in tags)
        {
            KeyValuePair<int, char> kv;
            if (TagMap.TryGetValue(tg, out kv)) { t[kv.Key] = kv.Value; continue; }
            string d;
            if (Dialects.TryGetValue(tg, out d)) { if (!dl.Contains(d)) dl.Add(d); continue; }
            if (tg == "contracted") { dl.Add("kontrahiert"); continue; }
            if (tg == "unaugmented") { dl.Add("ohne Augment"); continue; }
            if (tg == "apocopic") { dl.Add("apokopiert"); continue; }
            Unknown.AddOrUpdate(tg, 1, (k, v) => v + 1);
        }
        var tl = tags as ICollection<string> ?? tags.ToList();
        if (tl.Contains("middle") && tl.Contains("passive")) t[5] = 'e';
        if (t[4] == 'p' || t[4] == 'n') t[0] = 'v';
        if (dl.Count > 0) dial = string.Join(", ", dl);
        return new string(t);
    }
}

// ---------- Werk-Metadaten & Kategorien ----------
class AuthorInfo
{
    public string De, Cat;
    public AuthorInfo(string de, string cat) { De = de; Cat = cat; }
}

static class Meta
{
    public const string EPOS = "Epos & Lehrgedicht", LYR = "Lyrik & Elegie", TRAG = "Tragödie", KOM = "Komödie",
        HIST = "Geschichtsschreibung", PHIL = "Philosophie", RHET = "Rhetorik & Reden", BIO = "Biographie & Essay",
        GEO = "Geographie & Reisen", ROM = "Roman, Satire & Fabel", MYTH = "Mythographie & Buntschriftstellerei",
        SCI = "Wissenschaft & Medizin", GRAM = "Grammatik, Lexika & Scholien", CHR = "Bibel & christliche Literatur", OTHER = "Weitere Autoren";

    public static readonly string[] CatOrder = { EPOS, LYR, TRAG, KOM, HIST, PHIL, RHET, BIO, GEO, ROM, MYTH, SCI, GRAM, CHR, OTHER };

    // weitere Autoren (v. a. First1KGreek)
    public static readonly Dictionary<string, AuthorInfo> Authors2 = new Dictionary<string, AuthorInfo>
    {
        {"tlg0732", new AuthorInfo("Alexander von Aphrodisias", PHIL)}, {"tlg4015", new AuthorInfo("Johannes Philoponos", PHIL)},
        {"tlg9010", new AuthorInfo("Suda", GRAM)}, {"tlg5026", new AuthorInfo("Homer-Scholien", GRAM)}, {"tlg4102", new AuthorInfo("Katenen zum Neuen Testament", CHR)},
        {"tlg4013", new AuthorInfo("Simplikios", PHIL)}, {"tlg2200", new AuthorInfo("Libanios", RHET)}, {"tlg5023", new AuthorInfo("Euripides-Scholien", GRAM)},
        {"tlg0018", new AuthorInfo("Philon von Alexandria", PHIL)}, {"tlg0087", new AuthorInfo("Ailios Herodianos", GRAM)}, {"tlg4090", new AuthorInfo("Kyrill von Alexandria", CHR)},
        {"tlg3135", new AuthorInfo("Johannes Zonaras", HIST)}, {"tlg0656", new AuthorInfo("Dioskurides", SCI)}, {"tlg2021", new AuthorInfo("Epiphanios von Salamis", CHR)},
        {"tlg2703", new AuthorInfo("Anna Komnene", HIST)}, {"tlg4016", new AuthorInfo("Ammonios", PHIL)}, {"tlg2001", new AuthorInfo("Themistios", PHIL)},
        {"tlg0082", new AuthorInfo("Apollonios Dyskolos", GRAM)}, {"tlg0363", new AuthorInfo("Klaudios Ptolemaios", SCI)}, {"tlg4031", new AuthorInfo("Eustratios", PHIL)},
        {"tlg2034", new AuthorInfo("Porphyrios", PHIL)}, {"tlg4089", new AuthorInfo("Theodoret von Kyrrhos", CHR)}, {"tlg5034", new AuthorInfo("Pindar-Scholien", GRAM)},
        {"tlg2371", new AuthorInfo("Chronicon Paschale", HIST)}, {"tlg1264", new AuthorInfo("Chrysippos", PHIL)}, {"tlg4019", new AuthorInfo("Olympiodoros", PHIL)},
        {"tlg4018", new AuthorInfo("Asklepios von Tralleis", PHIL)}, {"tlg4036", new AuthorInfo("Proklos", PHIL)}, {"tlg2115", new AuthorInfo("Hippolytos von Rom", CHR)},
        {"tlg2048", new AuthorInfo("Sozomenos", CHR)}, {"tlg4034", new AuthorInfo("Michael von Ephesos", PHIL)}, {"tlg2023", new AuthorInfo("Iamblichos", PHIL)},
        {"tlg1764", new AuthorInfo("Vettius Valens", SCI)}, {"tlg1271", new AuthorInfo("Clemens von Rom", CHR)}, {"tlg5037", new AuthorInfo("Sophokles-Scholien", GRAM)},
        {"tlg0559", new AuthorInfo("Heron von Alexandria", SCI)}, {"tlg0563", new AuthorInfo("Maximos von Tyros", RHET)}, {"tlg2057", new AuthorInfo("Sokrates Scholastikos", CHR)},
        {"tlg0530", new AuthorInfo("Pseudo-Galen", SCI)}, {"tlg2035", new AuthorInfo("Athanasios", CHR)}, {"tlg0616", new AuthorInfo("Polyainos", HIST)},
        {"tlg0592", new AuthorInfo("Hermogenes", RHET)}, {"tlg4033", new AuthorInfo("Anonyme Aristoteles-Kommentare", PHIL)}, {"tlg4020", new AuthorInfo("Elias", PHIL)},
        {"tlg4026", new AuthorInfo("Anonyme Aristoteles-Kommentare", PHIL)}, {"tlg0644", new AuthorInfo("Aristophanes von Byzanz", GRAM)}, {"tlg0552", new AuthorInfo("Archimedes", SCI)},
        {"tlg4021", new AuthorInfo("David der Unbesiegbare", PHIL)}, {"tlg4084", new AuthorInfo("Zosimos", HIST)}, {"tlg0615", new AuthorInfo("Aspasios", PHIL)},
        {"tlg0645", new AuthorInfo("Justin der Märtyrer", CHR)}, {"tlg4017", new AuthorInfo("Syrianos", PHIL)}, {"tlg4024", new AuthorInfo("Agathias", HIST)},
        {"tlg4030", new AuthorInfo("Sophonias", PHIL)}, {"tlg0614", new AuthorInfo("Babrios", ROM)}, {"tlg2062", new AuthorInfo("Johannes Chrysostomos", CHR)},
        {"tlg2040", new AuthorInfo("Basilius von Caesarea", CHR)}, {"tlg2017", new AuthorInfo("Gregor von Nyssa", CHR)}, {"tlg0751", new AuthorInfo("Pseudo-Hippokrates", SCI)},
        {"tlg0061", new AuthorInfo("Pseudo-Lukian", ROM)}, {"tlg0007", new AuthorInfo("Plutarch", BIO)}, {"tlg1205", new AuthorInfo("Koriskos", PHIL)},
        {"tlg0640", new AuthorInfo("Alkiphron", ROM)}, {"tlg0284", new AuthorInfo("Ailios Aristeides", RHET)}, {"tlg0083", new AuthorInfo("Dionysios von Halikarnassos (Rhetorik)", RHET)},
        {"tlg0081", new AuthorInfo("Dionysios von Halikarnassos", HIST)}, {"tlg1389", new AuthorInfo("Harpokration", GRAM)}, {"tlg9006", new AuthorInfo("Etymologicum Gudianum", GRAM)},
        {"tlg9004", new AuthorInfo("Anecdota", GRAM)}, {"tlg4040", new AuthorInfo("Photios", GRAM)}, {"tlg1252", new AuthorInfo("Hermias", PHIL)}
    };

    // Kategorie aus dem (englischen) Autorennamen erraten, wenn keine Zuordnung bekannt ist
    public static string GuessCategory(string name)
    {
        string n = (name ?? "").ToLowerInvariant();
        if (System.Text.RegularExpressions.Regex.IsMatch(n, @"scholi|lexic|grammatic|etymolog|glossa|onomast|suda|herodian")) return GRAM;
        if (System.Text.RegularExpressions.Regex.IsMatch(n, @"saint|bishop|patriarch|pope|apostol|martyr|catena|gospel|acta |acts of|apocryph|monach|ecclesiast|christian|clement|ignatius|polycarp|hermas|didache|origen|eusebius|gregor|basil|chrysost|cyril|athanas|theodoret|epiphan")) return CHR;
        if (System.Text.RegularExpressions.Regex.IsMatch(n, @"medic|galen|hippocrat|oribas|aetius|soran|rufus|dioscur|mathemat|astronom|astrolog|mechanic|geoponic|euclid|archimed|hero |ptolem|diophant|pappus")) return SCI;
        if (System.Text.RegularExpressions.Regex.IsMatch(n, @"in aristotel|commentar|neoplaton|platonic|stoic|philosoph")) return PHIL;
        if (System.Text.RegularExpressions.Regex.IsMatch(n, @"chronic|histor|annal")) return HIST;
        if (System.Text.RegularExpressions.Regex.IsMatch(n, @"rhetor|sophist|declam|orat")) return RHET;
        return OTHER;
    }

    public static readonly Dictionary<string, AuthorInfo> Authors = new Dictionary<string, AuthorInfo>
    {
        {"tlg0001", new AuthorInfo("Apollonios von Rhodos", EPOS)},
        {"tlg0003", new AuthorInfo("Thukydides", HIST)},
        {"tlg0004", new AuthorInfo("Diogenes Laertios", PHIL)},
        {"tlg0005", new AuthorInfo("Theokrit", LYR)},
        {"tlg0006", new AuthorInfo("Euripides", TRAG)},
        {"tlg0007", new AuthorInfo("Plutarch", BIO)},
        {"tlg0008", new AuthorInfo("Athenaios", MYTH)},
        {"tlg0009", new AuthorInfo("Sappho", LYR)},
        {"tlg0010", new AuthorInfo("Isokrates", RHET)},
        {"tlg0011", new AuthorInfo("Sophokles", TRAG)},
        {"tlg0012", new AuthorInfo("Homer", EPOS)},
        {"tlg0013", new AuthorInfo("Homerische Hymnen", EPOS)},
        {"tlg0014", new AuthorInfo("Demosthenes", RHET)},
        {"tlg0015", new AuthorInfo("Herodian", HIST)},
        {"tlg0016", new AuthorInfo("Herodot", HIST)},
        {"tlg0017", new AuthorInfo("Isaios", RHET)},
        {"tlg0019", new AuthorInfo("Aristophanes", KOM)},
        {"tlg0020", new AuthorInfo("Hesiod", EPOS)},
        {"tlg0023", new AuthorInfo("Oppian", EPOS)},
        {"tlg0024", new AuthorInfo("Oppian von Apameia", EPOS)},
        {"tlg0026", new AuthorInfo("Aischines", RHET)},
        {"tlg0027", new AuthorInfo("Andokides", RHET)},
        {"tlg0028", new AuthorInfo("Antiphon", RHET)},
        {"tlg0029", new AuthorInfo("Deinarchos", RHET)},
        {"tlg0030", new AuthorInfo("Hypereides", RHET)},
        {"tlg0031", new AuthorInfo("Neues Testament", CHR)},
        {"tlg0032", new AuthorInfo("Xenophon", HIST)},
        {"tlg0033", new AuthorInfo("Pindar", LYR)},
        {"tlg0034", new AuthorInfo("Lykurg", RHET)},
        {"tlg0035", new AuthorInfo("Moschos", LYR)},
        {"tlg0036", new AuthorInfo("Bion", LYR)},
        {"tlg0057", new AuthorInfo("Galen", SCI)},
        {"tlg0058", new AuthorInfo("Aineias Taktikos", SCI)},
        {"tlg0059", new AuthorInfo("Platon", PHIL)},
        {"tlg0060", new AuthorInfo("Diodor", HIST)},
        {"tlg0061", new AuthorInfo("Pseudo-Lukian", ROM)},
        {"tlg0062", new AuthorInfo("Lukian", ROM)},
        {"tlg0063", new AuthorInfo("Dionysios Thrax", SCI)},
        {"tlg0074", new AuthorInfo("Arrian", HIST)},
        {"tlg0081", new AuthorInfo("Dionysios von Halikarnassos", HIST)},
        {"tlg0084", new AuthorInfo("Dionysios Periegetes", GEO)},
        {"tlg0085", new AuthorInfo("Aischylos", TRAG)},
        {"tlg0086", new AuthorInfo("Aristoteles", PHIL)},
        {"tlg0093", new AuthorInfo("Theophrast", PHIL)},
        {"tlg0096", new AuthorInfo("Äsop", ROM)},
        {"tlg0099", new AuthorInfo("Strabon", GEO)},
        {"tlg0199", new AuthorInfo("Bakchylides", LYR)},
        {"tlg0284", new AuthorInfo("Ailios Aristeides", RHET)},
        {"tlg0385", new AuthorInfo("Cassius Dio", HIST)},
        {"tlg0525", new AuthorInfo("Pausanias", GEO)},
        {"tlg0526", new AuthorInfo("Flavius Josephus", HIST)},
        {"tlg0527", new AuthorInfo("Septuaginta", CHR)},
        {"tlg0532", new AuthorInfo("Achilleus Tatios", ROM)},
        {"tlg0533", new AuthorInfo("Kallimachos", LYR)},
        {"tlg0537", new AuthorInfo("Epikur", PHIL)},
        {"tlg0540", new AuthorInfo("Lysias", RHET)},
        {"tlg0541", new AuthorInfo("Menander", KOM)},
        {"tlg0543", new AuthorInfo("Polybios", HIST)},
        {"tlg0544", new AuthorInfo("Sextus Empiricus", PHIL)},
        {"tlg0545", new AuthorInfo("Claudius Ailianos", MYTH)},
        {"tlg0548", new AuthorInfo("Apollodor", MYTH)},
        {"tlg0551", new AuthorInfo("Appian", HIST)},
        {"tlg0553", new AuthorInfo("Artemidor", MYTH)},
        {"tlg0554", new AuthorInfo("Chariton", ROM)},
        {"tlg0555", new AuthorInfo("Clemens von Alexandria", CHR)},
        {"tlg0557", new AuthorInfo("Epiktet", PHIL)},
        {"tlg0561", new AuthorInfo("Longos", ROM)},
        {"tlg0562", new AuthorInfo("Mark Aurel", PHIL)},
        {"tlg0612", new AuthorInfo("Dion Chrysostomos", RHET)},
        {"tlg0627", new AuthorInfo("Hippokrates", SCI)},
        {"tlg0638", new AuthorInfo("Philostratos", BIO)},
        {"tlg0641", new AuthorInfo("Xenophon von Ephesos", ROM)},
        {"tlg0655", new AuthorInfo("Parthenios", MYTH)},
        {"tlg0658", new AuthorInfo("Heliodor", ROM)},
        {"tlg1799", new AuthorInfo("Euklid", SCI)},
        {"tlg2000", new AuthorInfo("Plotin", PHIL)},
        {"tlg2018", new AuthorInfo("Eusebios", CHR)},
        {"tlg2022", new AuthorInfo("Gregor von Nazianz", CHR)},
        {"tlg2040", new AuthorInfo("Basilius", CHR)},
        {"tlg2042", new AuthorInfo("Origenes", CHR)},
        {"tlg2045", new AuthorInfo("Nonnos", EPOS)},
        {"tlg2046", new AuthorInfo("Quintus von Smyrna", EPOS)},
        {"tlg7000", new AuthorInfo("Anthologia Graeca", LYR)},
    };

    // Zuordnung über den (englischen) CTS-Autorennamen für Autoren ohne feste TLG-Zuordnung
    public static readonly Dictionary<string, AuthorInfo> ByName = new Dictionary<string, AuthorInfo>
    {
        {"Aratus", new AuthorInfo("Aratos", EPOS)},
        {"Colluthus", new AuthorInfo("Kolluthos", EPOS)},
        {"Tryphiodorus", new AuthorInfo("Triphiodor", EPOS)},
        {"Lycophron", new AuthorInfo("Lykophron", LYR)},
        {"Aretaeus", new AuthorInfo("Aretaios", SCI)},
        {"Asclepiodotus", new AuthorInfo("Asklepiodotos", SCI)},
        {"Claudius Ptolemaeus", new AuthorInfo("Ptolemaios", SCI)},
        {"Onasander", new AuthorInfo("Onasandros", SCI)},
        {"Harpocration", new AuthorInfo("Harpokration", SCI)},
        {"Agathemerus", new AuthorInfo("Agathemeros", GEO)},
        {"Barnabae", new AuthorInfo("Barnabasbrief", CHR)},
        {"John of Damascus", new AuthorInfo("Johannes von Damaskus", CHR)},
        {"Julian", new AuthorInfo("Kaiser Julian", RHET)},
        {"Demades", new AuthorInfo("Demades", RHET)},
        {"Demetrius of Phaleron", new AuthorInfo("Demetrios von Phaleron", RHET)},
        {"Longinus", new AuthorInfo("Pseudo-Longinos", RHET)},
        {"Callistratus", new AuthorInfo("Kallistratos", RHET)},
        {"Philostratus Minor", new AuthorInfo("Philostratos der Jüngere", BIO)},
        {"Philostratus", new AuthorInfo("Philostratos", BIO)},
        {"Proclus", new AuthorInfo("Proklos", PHIL)},
        {"Procopius", new AuthorInfo("Prokop", HIST)},
        {"Zonaras", new AuthorInfo("Zonaras", HIST)},
        {"Pseudo-Plutarch", new AuthorInfo("Pseudo-Plutarch", BIO)},
    };

    public static readonly Dictionary<string, string> Titles =new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        {"Iliad","Ilias"},{"Odyssey","Odyssee"},{"Theogony","Theogonie"},{"Works and Days","Werke und Tage"},
        {"Shield of Heracles","Der Schild des Herakles"},{"Histories","Historien"},{"The Histories","Historien"},
        {"The Peloponnesian War","Der Peloponnesische Krieg"},{"History of the Peloponnesian War","Der Peloponnesische Krieg"},
        {"Republic","Politeia (Der Staat)"},{"Apology","Apologie des Sokrates"},{"Symposium","Symposion"},
        {"Laws","Nomoi (Gesetze)"},{"Memorabilia","Erinnerungen an Sokrates"},{"Nicomachean Ethics","Nikomachische Ethik"},
        {"Politics","Politik"},{"Poetics","Poetik"},{"Metaphysics","Metaphysik"},{"Rhetoric","Rhetorik"},
        {"Birds","Die Vögel"},{"Frogs","Die Frösche"},{"Clouds","Die Wolken"},{"Wasps","Die Wespen"},{"Knights","Die Ritter"},
        {"Peace","Der Frieden"},{"Acharnians","Die Acharner"},{"Wealth","Der Reichtum (Plutos)"},{"Plutus","Der Reichtum (Plutos)"},
        {"Ecclesiazusae","Die Weibervolksversammlung"},{"Thesmophoriazusae","Die Thesmophoriazusen"},
        {"Bacchae","Die Bakchen"},{"Hippolytus","Hippolytos"},{"Alcestis","Alkestis"},{"Trojan Women","Die Troerinnen"},
        {"Heracles","Herakles"},{"Helen","Helena"},{"Electra","Elektra"},{"Orestes","Orestes"},{"Ion","Ion"},
        {"Iphigenia in Tauris","Iphigenie bei den Taurern"},{"Iphigenia in Aulis","Iphigenie in Aulis"},{"Phoenissae","Die Phönikerinnen"},
        {"Phoenician Women","Die Phönikerinnen"},{"Suppliants","Die Schutzflehenden"},{"Suppliant Women","Die Schutzflehenden"},
        {"Children of Heracles","Die Herakliden"},{"Heraclidae","Die Herakliden"},{"Cyclops","Der Kyklop"},{"Andromache","Andromache"},{"Hecuba","Hekabe"},
        {"Ajax","Aias"},{"Antigone","Antigone"},{"Oedipus Tyrannus","König Ödipus"},{"Oedipus at Colonus","Ödipus auf Kolonos"},
        {"Oedipus Coloneus","Ödipus auf Kolonos"},{"Philoctetes","Philoktet"},{"Trachiniae","Die Trachinierinnen"},{"Trachinian Women","Die Trachinierinnen"},
        {"Agamemnon","Agamemnon"},{"Libation Bearers","Die Choephoren (Weihgussträgerinnen)"},{"Eumenides","Die Eumeniden"},
        {"Persians","Die Perser"},{"Prometheus Bound","Der gefesselte Prometheus"},{"Seven Against Thebes","Sieben gegen Theben"},
        {"Library","Bibliothek"},{"Meditations","Selbstbetrachtungen"},{"Enchiridion","Handbüchlein der Moral"},
        {"Daphnis and Chloe","Daphnis und Chloe"},{"Argonautica","Argonautika"},{"Anabasis","Anabasis"},{"Hellenica","Hellenika"},
        {"Cyropaedia","Kyrupädie"},{"Oeconomicus","Oikonomikos"},{"Phaedo","Phaidon"},{"Phaedrus","Phaidros"},{"Crito","Kriton"},
        {"Euthyphro","Euthyphron"},{"Gorgias","Gorgias"},{"Meno","Menon"},{"Protagoras","Protagoras"},{"Timaeus","Timaios"},
        {"Theaetetus","Theaitetos"},{"Sophist","Sophistes"},{"Statesman","Politikos"},{"Cratylus","Kratylos"},{"Philebus","Philebos"},
        {"Deipnosophistae","Das Gelehrtenmahl (Deipnosophistai)"},{"The Deipnosophists","Das Gelehrtenmahl (Deipnosophistai)"},
        {"Description of Greece","Beschreibung Griechenlands"},{"Geography","Geographie"},{"Fables","Fabeln"},{"Idylls","Idyllen"},
        {"Olympian Odes","Olympische Oden"},{"Pythian Odes","Pythische Oden"},{"Nemean Odes","Nemeische Oden"},{"Isthmian Odes","Isthmische Oden"},
        {"Posthomerica","Posthomerica"},{"Dionysiaca","Dionysiaka"},{"Phaenomena","Phainomena"},{"Elements","Elemente"},
        {"On the Crown","Über die Krone"},{"Philippic 1","Erste Philippika"},{"Philippic 2","Zweite Philippika"},{"Philippic 3","Dritte Philippika"},
        {"Panegyricus","Panegyrikos"},{"Against Eratosthenes","Gegen Eratosthenes"},{"On the Murder of Eratosthenes","Über die Ermordung des Eratosthenes"},
        {"Matthew","Matthäusevangelium"},{"Mark","Markusevangelium"},{"Luke","Lukasevangelium"},{"John","Johannesevangelium"},{"Acts","Apostelgeschichte"},
        {"Romans","Römerbrief"},{"Revelation","Offenbarung"},{"Parallel Lives","Parallelbiographien"},{"Moralia","Moralia"},
    };
}

class Work
{
    public string Id, Tlg, WorkId, Author, AuthorDe, Title, TitleOrig, Cat, File;
    public bool Treebank, Partial, Verse;
    public int Words;
    public string Dir = "texts", Source = "Perseus";   // Ablageordner unter data\, Herkunft
}

static class Program
{
    static string Root, Raw, Out;
    static Dictionary<string, MRow> Morph = new Dictionary<string, MRow>();
    static Dictionary<string, Lex> Lexicon = new Dictionary<string, Lex>();
    static Dictionary<string, int> LemmaFreq = new Dictionary<string, int>();
    static List<Work> Works = new List<Work>();
    static Dictionary<string, string> CtsGroup = new Dictionary<string, string>();
    static Dictionary<string, string> CtsTitle = new Dictionary<string, string>();
    static readonly Regex TrailingDigits = new Regex(@"\d+$", RegexOptions.Compiled);

    static void Log(string s) { Console.WriteLine("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + s); }

    static int Main(string[] args)
    {
        Root = args.Length > 0 ? args[0] : Directory.GetCurrentDirectory();
        Raw = Path.Combine(Root, "raw");
        Out = Path.Combine(Root, "data");
        Console.OutputEncoding = Encoding.UTF8;
        bool skipTexts = args.Contains("--no-texts");

        LoadCtsMeta();
        ProcessTreebank();
        ProcessGorman();
        ProcessSblgnt();
        ProcessWiktDe();
        ProcessWiktEn();
        ProcessLsj();
        ProcessPape();
        if (!skipTexts) ProcessPerseusTexts();
        WriteTextIndex();
        WriteMorph();
        WriteLexicon();

        Log("Unbekannte Wiktionary-Tags (Top 40):");
        foreach (var kv in Tags.Unknown.OrderByDescending(k => k.Value).Take(40)) Console.WriteLine("   " + kv.Key + " " + kv.Value);
        Log("Fertig.");
        return 0;
    }

    static XmlReaderSettings XmlSettings()
    {
        var s = new XmlReaderSettings();
        s.DtdProcessing = DtdProcessing.Ignore;
        s.XmlResolver = null;
        s.IgnoreComments = true;
        return s;
    }

    // ---------- Metadaten aus canonical-greekLit ----------
    static string LitDir()
    {
        var d = Directory.GetDirectories(Raw, "canonical-greekLit-master").FirstOrDefault() ?? Directory.GetDirectories(Raw, "canonical-greekLit*").FirstOrDefault();
        return d == null ? null : Path.Combine(d, "data");
    }

    // alle TEI-Textquellen: (Ordner, Quelle, Ablage unter data\)
    static List<string[]> LitDirs()
    {
        var r = new List<string[]>();
        var p = LitDir(); if (p != null && Directory.Exists(p)) r.Add(new[] { p, "Perseus", "texts" });
        var f = Directory.GetDirectories(Raw, "First1KGreek*").FirstOrDefault();
        if (f != null && Directory.Exists(Path.Combine(f, "data"))) r.Add(new[] { Path.Combine(f, "data"), "First1KGreek", "texts2" });
        return r;
    }

    static string PickLang(XElement parent, string localName)
    {
        var els = parent.Descendants().Where(e => e.Name.LocalName == localName).ToList();
        if (els.Count == 0) return null;
        foreach (var lang in new[] { "eng", "lat", "grc" })
        {
            var e = els.FirstOrDefault(x => (string)x.Attribute(XNamespace.Xml + "lang") == lang);
            if (e != null) return G.WS.Replace(e.Value, " ").Trim();
        }
        return G.WS.Replace(els[0].Value, " ").Trim();
    }

    static void LoadCtsMeta()
    {
        var dirs = LitDirs();
        if (dirs.Count == 0) { Log("Keine TEI-Textquellen gefunden – Metadaten aus Treebank."); return; }
        foreach (var src in dirs)   // Perseus zuerst; spätere Quellen ergänzen nur fehlende Angaben
        foreach (var gdir in Directory.GetDirectories(src[0]))
        {
            var tlg = Path.GetFileName(gdir);
            try
            {
                var cts = Path.Combine(gdir, "__cts__.xml");
                if (File.Exists(cts) && !CtsGroup.ContainsKey(tlg))
                {
                    var name = PickLang(XDocument.Load(cts).Root, "groupname");
                    if (name != null) CtsGroup[tlg] = name;
                }
                foreach (var wdir in Directory.GetDirectories(gdir))
                {
                    var wcts = Path.Combine(wdir, "__cts__.xml");
                    string key = tlg + "." + Path.GetFileName(wdir);
                    if (!File.Exists(wcts) || CtsTitle.ContainsKey(key)) continue;
                    var x = XDocument.Load(wcts);
                    var t = PickLang(x.Root, "title");
                    if (t != null) CtsTitle[key] = t;
                }
            }
            catch (Exception ex) { Log("CTS-Fehler " + tlg + ": " + ex.Message); }
        }
        Log("CTS-Metadaten: " + CtsGroup.Count + " Autoren, " + CtsTitle.Count + " Werke");
    }

    static Work NewWork(string tlg, string wk, string fallbackAuthor, string fallbackTitle)
    {
        var w = new Work();
        w.Tlg = tlg;
        w.WorkId = wk;
        string a;
        w.Author = CtsGroup.TryGetValue(tlg, out a) ? a : (fallbackAuthor ?? tlg);
        AuthorInfo ai;
        if (Meta.Authors.TryGetValue(tlg, out ai) || Meta.Authors2.TryGetValue(tlg, out ai)) { w.AuthorDe = ai.De; w.Cat = ai.Cat; }
        else
        {
            w.AuthorDe = w.Author; w.Cat = Meta.OTHER;
            foreach (var kv in Meta.ByName)
                if (w.Author.StartsWith(kv.Key, StringComparison.OrdinalIgnoreCase)) { w.AuthorDe = kv.Value.De; w.Cat = kv.Value.Cat; break; }
            if (w.Cat == Meta.OTHER) w.Cat = Meta.GuessCategory(w.Author);
        }
        string t;
        w.TitleOrig = CtsTitle.TryGetValue(tlg + "." + wk, out t) ? t : (fallbackTitle ?? wk);
        string de;
        string tkey = Regex.Replace(w.TitleOrig.Trim(), @"^The\s+", "");
        w.Title = Meta.Titles.TryGetValue(w.TitleOrig.Trim(), out de) || Meta.Titles.TryGetValue(tkey, out de) ? de : w.TitleOrig;
        w.Verse = w.Cat == Meta.EPOS || w.Cat == Meta.LYR || w.Cat == Meta.TRAG || w.Cat == Meta.KOM;
        return w;
    }

    // ---------- Morphologie-Sammlung ----------
    static void AddMorph(string form, string lemma, string tag, string dial, int count, int src)
    {
        form = G.Clean(form);
        lemma = G.Clean(lemma);
        if (form.Length == 0 || lemma.Length == 0 || form.Contains(' ')) return;
        if (!char.IsUpper(lemma[0])) form = form.ToLowerInvariant();
        string key = form + "|" + lemma + "|" + tag;
        lock (Morph)
        {
            MRow r;
            if (Morph.TryGetValue(key, out r))
            {
                r.Count += count;
                r.Src |= src;
                if (r.Dial == null) r.Dial = dial;
            }
            else
            {
                r = new MRow { Form = form, Lemma = lemma, Tag = tag, Dial = dial, Count = count, Src = src };
                Morph[key] = r;
            }
            if (src == 2 && dial == null) r.Plain = true;
        }
    }

    static Lex GetLex(string lemma)
    {
        lemma = G.Clean(lemma);
        Lex l;
        lock (Lexicon)
        {
            if (!Lexicon.TryGetValue(lemma, out l))
            {
                l = new Lex { L = lemma };
                Lexicon[lemma] = l;
            }
        }
        return l;
    }

    // ---------- Treebank ----------
    static void ProcessTreebank()
    {
        var dir = Path.Combine(Raw, "treebank_data-master", "v2.1", "Greek", "texts");
        if (!Directory.Exists(dir)) { Log("Treebank fehlt"); return; }
        var fileRe = new Regex(@"^(tlg\d+)\.(tlg\d+)\.[^.]+?(\.(.+))?\.tb\.xml$");
        foreach (var f in Directory.GetFiles(dir, "*.tb.xml").OrderBy(x => x))
        {
            var name = Path.GetFileName(f);
            var m = fileRe.Match(name);
            if (!m.Success) continue;
            string tlg = m.Groups[1].Value, wk = m.Groups[2].Value;
            string author = null, title = null;
            var sections = new List<object>();
            List<object> cur = null;
            string curRef = null;
            int words = 0;
            using (var r = XmlReader.Create(f, XmlSettings()))
            {
                while (r.Read())
                {
                    if (r.NodeType != XmlNodeType.Element) continue;
                    if (r.Name == "author" && author == null) { author = r.ReadElementContentAsString(); continue; }
                    if (r.Name == "title" && title == null) { title = r.ReadElementContentAsString(); continue; }
                    if (r.Name != "word") continue;
                    string form = r.GetAttribute("form");
                    if (string.IsNullOrEmpty(form) || r.GetAttribute("artificial") != null || r.GetAttribute("insertion_id") != null) continue;
                    if (form.StartsWith("[")) continue;
                    string lemma = r.GetAttribute("lemma") ?? "";
                    string tag = (r.GetAttribute("postag") ?? "").PadRight(9, '-');
                    string cite = r.GetAttribute("cite") ?? "";
                    if (cite.Length > 0)
                    {
                        var parts = cite.Split(':');
                        string rf = parts.Length > 4 ? parts[4] : "";
                        if (rf != curRef || cur == null)
                        {
                            curRef = rf;
                            cur = new List<object>();
                            sections.Add(new object[] { rf, cur });
                        }
                    }
                    if (cur == null) { cur = new List<object>(); curRef = ""; sections.Add(new object[] { "", cur }); }
                    lemma = TrailingDigits.Replace(lemma, "").Trim();
                    if (tag[0] == 'u' || !G.IsGreek(form))
                    {
                        cur.Add(form);
                        continue;
                    }
                    words++;
                    if (lemma.Length == 0) lemma = form;
                    cur.Add(new object[] { form, G.StripLength(lemma), tag });
                    AddMorph(form, lemma, tag, null, 1, 1);
                    int c;
                    LemmaFreq.TryGetValue(G.StripLength(lemma), out c);
                    LemmaFreq[G.StripLength(lemma)] = c + 1;
                }
            }
            var w = NewWork(tlg, wk, author, title);
            w.Treebank = true; w.Source = "Perseus-Treebank";
            w.Partial = m.Groups[4].Success && m.Groups[4].Value.Length > 0;
            w.Id = "tb-" + tlg + "." + wk + (w.Partial ? "-" + m.Groups[4].Value : "");
            if (w.Partial) w.Title += " (Auszug " + m.Groups[4].Value + ")";
            w.Words = words;
            w.File = w.Id;
            var data = new Dictionary<string, object>();
            data["id"] = w.Id; data["a"] = w.AuthorDe; data["t"] = w.Title; data["tb"] = 1; data["v"] = w.Verse ? 1 : 0;
            data["s"] = sections;
            G.WriteJs(Path.Combine(Out, "texts", w.Id + ".js"), "text/" + w.Id, data);
            Works.Add(w);
            Log("Treebank " + name + ": " + words + " Wörter");
        }
        Log("Treebank-Formen: " + Morph.Count);
    }

    // Wort eines annotierten Textes übernehmen: in die Abschnittsliste und in den Formenindex
    static void AddAnnotated(List<object> cur, string form, string lemma, string tag)
    {
        lemma = TrailingDigits.Replace(lemma ?? "", "").Trim();
        if (lemma.Length == 0) lemma = form;
        cur.Add(new object[] { form, G.StripLength(lemma), tag });
        AddMorph(form, lemma, tag, null, 1, 1);
        int c;
        string key = G.StripLength(lemma);
        LemmaFreq.TryGetValue(key, out c);
        LemmaFreq[key] = c + 1;
    }

    static void WriteAnnotatedWork(Work w, List<object> sections)
    {
        var data = new Dictionary<string, object>();
        data["id"] = w.Id; data["a"] = w.AuthorDe; data["t"] = w.Title; data["tb"] = 1; data["v"] = w.Verse ? 1 : 0;
        data["s"] = sections;
        G.WriteJs(Path.Combine(Out, w.Dir, w.Id + ".js"), "text/" + w.Id, data);
        Works.Add(w);
    }

    // ---------- Gorman Trees (Vanessa Gorman, CC0): von Hand annotierte Prosa ----------
    static void ProcessGorman()
    {
        var root = Directory.GetDirectories(Raw, "gorman-trees*").FirstOrDefault();
        if (root == null) { Log("Gorman Trees fehlen"); return; }
        var ser = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        var cfg = (Dictionary<string, object>)ser.DeserializeObject(File.ReadAllText(Path.Combine(root, "src", "config.json"), Encoding.UTF8));
        int count = 0, allWords = 0;
        foreach (var col in DictList(cfg["collections"]))
            foreach (var pub in DictList(col["publications"]))
            {
                var sections = new List<object>();
                List<object> cur = null; string curRef = null, docId = null; int words = 0;
                var loci = new List<string>();
                foreach (var sec in DictList(pub["sections"]))
                {
                    var f = Path.Combine(root, "public", "xml", S(sec, "xml") ?? "");
                    if (!File.Exists(f)) continue;
                    loci.Add(S(sec, "locus") ?? "");
                    using (var r = XmlReader.Create(f, XmlSettings()))
                        while (r.Read())
                        {
                            if (r.NodeType != XmlNodeType.Element) continue;
                            if (r.Name == "sentence")
                            {
                                if (docId == null) docId = r.GetAttribute("document_id");
                                string rf = r.GetAttribute("subdoc") ?? "";
                                if (rf != curRef || cur == null) { curRef = rf; cur = new List<object>(); sections.Add(new object[] { rf, cur }); }
                                continue;
                            }
                            if (r.Name != "word" || cur == null) continue;
                            string form = r.GetAttribute("form");
                            if (string.IsNullOrEmpty(form) || r.GetAttribute("artificial") != null || r.GetAttribute("insertion_id") != null || form.StartsWith("[")) continue;
                            string tag = (r.GetAttribute("postag") ?? "").Replace('_', '-').PadRight(9, '-');
                            if (tag[0] == 'u' || !G.IsGreek(form)) { cur.Add(form); continue; }
                            words++;
                            AddAnnotated(cur, form, r.GetAttribute("lemma"), tag);
                        }
                }
                if (words == 0 || docId == null) continue;
                // urn:cts:greekLit:tlg0026.tlg001.perseus-grc1 -> tlg0026 / tlg001
                var urn = docId.Split(':').Last().Split('.');
                var shortId = Regex.Match(docId, @"^(\d{4})-(\d{3})$");          // Kurzform „0014-001“
                if (shortId.Success) urn = new[] { "tlg" + shortId.Groups[1].Value, "tlg" + shortId.Groups[2].Value };
                if (urn.Length < 2) continue;
                var w = NewWork(urn[0], urn[1], S(pub, "author"), S(pub, "work"));
                w.Treebank = true; w.Partial = true; w.Source = "Gorman-Treebank";
                w.Id = "gorman-" + S(pub, "path");
                string range = loci.Count > 0 ? loci.First().Split('-')[0] + "–" + loci.Last().Split('-').Last() : "";
                w.Title += " (annotiert" + (range.Length > 1 ? ", " + range : "") + ")";
                w.Words = words; w.File = w.Id;
                WriteAnnotatedWork(w, sections);
                count++; allWords += words;
            }
        Log("Gorman Trees: " + count + " Werke, " + allWords + " Wörter");
    }

    // ---------- SBL Greek New Testament mit MorphGNT-Annotation ----------
    static readonly Dictionary<string, string> NtBooks = new Dictionary<string, string>
    {
        {"Mt","Matthäusevangelium"},{"Mk","Markusevangelium"},{"Lk","Lukasevangelium"},{"Jn","Johannesevangelium"},{"Ac","Apostelgeschichte"},
        {"Ro","Römerbrief"},{"1Co","1. Korintherbrief"},{"2Co","2. Korintherbrief"},{"Ga","Galaterbrief"},{"Eph","Epheserbrief"},{"Php","Philipperbrief"},
        {"Col","Kolosserbrief"},{"1Th","1. Thessalonicherbrief"},{"2Th","2. Thessalonicherbrief"},{"1Ti","1. Timotheusbrief"},{"2Ti","2. Timotheusbrief"},
        {"Tit","Titusbrief"},{"Phm","Philemonbrief"},{"Heb","Hebräerbrief"},{"Jas","Jakobusbrief"},{"1Pe","1. Petrusbrief"},{"2Pe","2. Petrusbrief"},
        {"1Jn","1. Johannesbrief"},{"2Jn","2. Johannesbrief"},{"3Jn","3. Johannesbrief"},{"Jud","Judasbrief"},{"Re","Offenbarung des Johannes"}
    };

    // MorphGNT: Wortart (2 Zeichen) + Bestimmung (Person, Tempus, Diathese, Modus, Kasus, Numerus, Genus, Grad) -> AGDT-Postag
    static string MorphGntTag(string pos, string p)
    {
        char wa;
        switch (pos)
        {
            case "N-": wa = 'n'; break; case "V-": wa = 'v'; break; case "A-": wa = 'a'; break; case "RA": wa = 'l'; break;
            case "C-": wa = 'c'; break; case "D-": wa = 'd'; break; case "P-": wa = 'r'; break; case "X-": wa = 'g'; break;
            case "I-": wa = 'i'; break; default: wa = pos.StartsWith("R") ? 'p' : '-'; break;
        }
        p = (p ?? "").PadRight(8, '-');
        Func<char, string, string, char> map = (ch, from, to) => { int i = from.IndexOf(ch); return i >= 0 ? to[i] : '-'; };
        var t = new char[9];
        t[0] = wa;
        t[1] = "123".IndexOf(p[0]) >= 0 ? p[0] : '-';
        t[2] = map(p[5], "SP", "sp");
        t[3] = map(p[1], "PIFAXY", "pifarl");
        t[4] = map(p[3], "IDSONP", "imsonp");
        t[5] = map(p[2], "AMP", "amp");
        t[6] = map(p[6], "MFN", "mfn");
        t[7] = map(p[4], "NGDAV", "ngdav");
        t[8] = map(p[7], "CS", "cs");
        return new string(t);
    }

    static void ProcessSblgnt()
    {
        var dir = Directory.GetDirectories(Raw, "sblgnt*").FirstOrDefault();
        if (dir == null) { Log("SBLGNT fehlt"); return; }
        int allWords = 0, books = 0;
        foreach (var f in Directory.GetFiles(dir, "*-morphgnt.txt").OrderBy(x => x))
        {
            var parts = Path.GetFileName(f).Split('-');
            string num = parts[0], code = parts[1];
            var sections = new List<object>();
            List<object> cur = null; string curRef = null; int words = 0;
            foreach (var line in File.ReadLines(f, Encoding.UTF8))
            {
                var c = line.Split(' ');
                if (c.Length < 7) continue;
                string bcv = c[0], rf = int.Parse(bcv.Substring(2, 2)) + "." + int.Parse(bcv.Substring(4, 2));
                if (rf != curRef) { curRef = rf; cur = new List<object>(); sections.Add(new object[] { rf, cur }); }
                string text = c[3], word = c[4], lemma = c[6];
                int i = text.IndexOf(word, StringComparison.Ordinal);
                string pre = i > 0 ? text.Substring(0, i) : "", post = i >= 0 ? text.Substring(i + word.Length) : "";
                if (pre.Length > 0) cur.Add(pre);
                AddAnnotated(cur, word, lemma, MorphGntTag(c[1], c[2]));
                if (post.Length > 0) cur.Add(post);
                words++;
            }
            var w = new Work
            {
                Tlg = "sblgnt", WorkId = num, Author = "SBL Greek New Testament", AuthorDe = "Neues Testament (SBLGNT)", Cat = Meta.CHR,
                Title = NtBooks.ContainsKey(code) ? NtBooks[code] : code, TitleOrig = code, Treebank = true, Source = "SBLGNT", Verse = false
            };
            w.Id = "sblgnt-" + num; w.File = w.Id; w.Words = words;
            WriteAnnotatedWork(w, sections);
            allWords += words; books++;
        }
        Log("SBLGNT: " + books + " Bücher, " + allWords + " Wörter");
    }

    // ---------- Wiktionary ----------
    static IEnumerable<string> StrList(object o)
    {
        var arr = o as object[];
        if (arr == null) { var al = o as System.Collections.ArrayList; if (al != null) arr = al.ToArray(); }
        if (arr == null) yield break;
        foreach (var x in arr) { var s = x as string; if (s != null) yield return s; }
    }
    static IEnumerable<Dictionary<string, object>> DictList(object o)
    {
        var arr = o as object[];
        if (arr == null) { var al = o as System.Collections.ArrayList; if (al != null) arr = al.ToArray(); }
        if (arr == null) yield break;
        foreach (var x in arr) { var d = x as Dictionary<string, object>; if (d != null) yield return d; }
    }
    static string S(Dictionary<string, object> d, string k)
    {
        object o;
        return d.TryGetValue(k, out o) ? o as string : null;
    }

    static readonly HashSet<string> SkipFormTags = new HashSet<string> { "romanization", "table-tags", "inflection-template", "class", "canonical", "transcription", "alternative", "error-unrecognized-form" };
    static readonly Regex FormOfGloss = new Regex(@"^(inflection|form|alternative form|alternative spelling|contraction|contracted form|[a-z -]*(person|singular|plural|dual|participle|infinitive|nominative|genitive|dative|accusative|vocative))\b.* of ", RegexOptions.Compiled);

    static readonly Regex GlossPrefix = new Regex(@"^(\s*\[[0-9a-z, ]+\]\s*)+", RegexOptions.Compiled);

    static void ProcessWiktionaryFile(string path, bool german)
    {
        if (!File.Exists(path)) { Log("fehlt: " + path); return; }
        int n = 0;
        var ser = new ThreadLocal<JavaScriptSerializer>(() => { var s = new JavaScriptSerializer(); s.MaxJsonLength = int.MaxValue; s.RecursionLimit = 1000; return s; });
        Parallel.ForEach(File.ReadLines(path, Encoding.UTF8), new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, line =>
        {
            if (line.Length < 10) return;
            Dictionary<string, object> e;
            try { e = ser.Value.DeserializeObject(line) as Dictionary<string, object>; }
            catch { return; }
            if (e == null || S(e, "lang_code") != "grc") return;
            string word = S(e, "word");
            string pos = S(e, "pos");
            if (word == null || !G.IsGreek(word) || pos == "character" || pos == "romanization" || pos == "symbol") return;
            word = G.StripLength(word);
            if (german && pos == "unknown") pos = null;

            var glosses = new List<string>();
            foreach (var s in DictList(e.ContainsKey("senses") ? e["senses"] : null))
            {
                var tags = StrList(s.ContainsKey("tags") ? s["tags"] : null).ToList();
                var fo = DictList(s.ContainsKey("form_of") ? s["form_of"] : null).FirstOrDefault();
                if (fo == null) fo = DictList(s.ContainsKey("alt_of") ? s["alt_of"] : null).FirstOrDefault();
                var gl = StrList(s.ContainsKey("glosses") ? s["glosses"] : null).ToList();
                if (fo != null && S(fo, "word") != null)
                {
                    string baseW = S(fo, "word");
                    if (!G.IsGreek(baseW)) continue;
                    if (s.ContainsKey("alt_of") && !s.ContainsKey("form_of"))
                    {
                        // Alternativform: Bedeutung übernehmen, Bestimmung wie Grundform
                        string dial0;
                        string t0 = Tags.Build(pos, tags, out dial0);
                        AddMorph(word, baseW, t0, dial0 ?? "Nebenform", 0, 2);
                        continue;
                    }
                    string dial;
                    string t = Tags.Build(pos, tags, out dial);
                    AddMorph(word, baseW, t, dial, 0, 2);
                    continue;
                }
                if (gl.Count == 0) continue;
                string g = GlossPrefix.Replace(gl[gl.Count - 1], "").Trim();
                if (!german && FormOfGloss.IsMatch(g)) continue;
                if (g.Length > 0 && !glosses.Contains(g)) glosses.Add(g);
            }

            if (glosses.Count > 0 && pos != null)
            {
                var lx = GetLex(word);
                lock (lx)
                {
                    if (lx.Pos == null) lx.Pos = pos;
                    var target = german ? lx.De : lx.En;
                    foreach (var g in glosses) if (target.Count < 12 && !target.Contains(g)) target.Add(g);
                    if (!german && lx.Head == null)
                    {
                        var ht = DictList(e.ContainsKey("head_templates") ? e["head_templates"] : null).FirstOrDefault();
                        if (ht != null && S(ht, "expansion") != null) lx.Head = G.StripLength(S(ht, "expansion"));
                    }
                }
                // Grundform selbst als Analyse
                string dl;
                char[] bt = Tags.Build(pos, new string[0], out dl).ToCharArray();
                if (bt[0] == 'n' || bt[0] == 'a') { bt[2] = 's'; bt[7] = 'n'; }
                if (bt[0] == 'v' && word.EndsWith("ω")) { bt[1] = '1'; bt[2] = 's'; bt[3] = 'p'; bt[4] = 'i'; bt[5] = 'a'; }
                else if (bt[0] == 'v' && word.EndsWith("μαι")) { bt[1] = '1'; bt[2] = 's'; bt[3] = 'p'; bt[4] = 'i'; bt[5] = 'e'; }
                else if (bt[0] == 'v' && word.EndsWith("μι")) { bt[1] = '1'; bt[2] = 's'; bt[3] = 'p'; bt[4] = 'i'; bt[5] = 'a'; }
                AddMorph(word, word, new string(bt), null, 0, 2);
            }

            if (!german && pos != null)
            {
                char curTense = '-';
                string curDial = null;
                foreach (var f in DictList(e.ContainsKey("forms") ? e["forms"] : null))
                {
                    string form = S(f, "form");
                    var tags = StrList(f.ContainsKey("tags") ? f["tags"] : null).ToList();
                    if (form != null && tags.Contains("table-tags"))
                    {
                        // Tabellenüberschrift, z. B. "aorist" – gilt für die folgenden Formen
                        string h = form.ToLowerInvariant();
                        curTense = h.Contains("future perfect") ? 't' : h.Contains("pluperfect") ? 'l' : h.Contains("imperfect") ? 'i' :
                                   h.Contains("perfect") ? 'r' : h.Contains("aorist") ? 'a' : h.Contains("future") ? 'f' :
                                   h.Contains("present") ? 'p' : '-';
                        // Dialekt der Tabelle ("Epic aorist", "Ionic declension-2"); Attisch = Standard
                        string first = form.Split(' ')[0];
                        string dd;
                        curDial = first != "Attic" && Tags.Dialects.TryGetValue(first, out dd) ? dd : null;
                        continue;
                    }
                    if (form == null || !G.IsGreek(form) || form.Contains(' ') || form.Contains('-') || form.Contains('—')) continue;
                    if (tags.Count == 0 || tags.Any(SkipFormTags.Contains)) continue;
                    string dial;
                    char[] t = Tags.Build(pos, tags, out dial).ToCharArray();
                    if (new string(t) == "---------") continue;
                    if (t[0] == 'v' && t[3] == '-') t[3] = curTense;
                    if (curDial != null) dial = dial == null ? curDial : (dial.Contains(curDial) ? dial : curDial + ", " + dial);
                    AddMorph(form, word, new string(t), dial, 0, 2);
                }
            }
            int c = Interlocked.Increment(ref n);
            if (c % 20000 == 0) Log("  " + Path.GetFileName(path) + ": " + c + " Einträge");
        });
        Log(Path.GetFileName(path) + ": " + n + " Einträge, Formen gesamt " + Morph.Count + ", Lemmata " + Lexicon.Count);
    }

    static void ProcessWiktDe() { ProcessWiktionaryFile(Path.Combine(Raw, "wikt_de.jsonl"), true); }
    static void ProcessWiktEn() { ProcessWiktionaryFile(Path.Combine(Raw, "wikt_en.jsonl"), false); }

    // ---------- LSJ ----------
    static void RenderLsj(XElement e, bool greek, StringBuilder sb, List<string> trs)
    {
        var la = (string)e.Attribute("lang");
        bool g = la != null ? la == "greek" : greek;
        string name = e.Name.LocalName;
        string open = null, close = null;
        switch (name)
        {
            case "orth": open = "<b class=\"g\">"; close = "</b>"; break;
            case "sense":
                {
                    string n = (string)e.Attribute("n");
                    string lv = (string)e.Attribute("level") ?? "1";
                    open = "<div class=\"s l" + lv + "\">" + (n != null && n != "A" ? "<b class=\"sn\">" + G.Esc(n) + ".</b> " : "");
                    close = "</div>";
                    break;
                }
            case "tr":
                {
                    var t = G.WS.Replace(e.Value, " ").Trim().TrimEnd(',', ';', ':', '.', ' ');
                    if (t.Length > 0 && trs.Count < 5 && !trs.Contains(t)) trs.Add(t);
                    open = "<i class=\"tr\">"; close = "</i>";
                    break;
                }
            case "bibl":
                {
                    var parts = e.Elements().Select(x => G.WS.Replace(x.Value, " ").Trim()).Where(x => x.Length > 0);
                    string txt = string.Join(" ", parts);
                    if (txt.Length == 0) txt = G.WS.Replace(e.Value, " ").Trim();
                    sb.Append("<span class=\"bi\">").Append(G.Esc(txt)).Append("</span>");
                    return;
                }
            case "gram": case "itype": case "gen": case "pos": case "gramGrp": case "lbl":
                open = "<span class=\"gr\">"; close = "</span>"; break;
            case "etym": open = "<span class=\"et\">"; close = "</span>"; break;
            case "cit": case "quote": case "foreign": case "ref": case "xr":
                if (g) { open = "<span class=\"g\">"; close = "</span>"; }
                break;
        }
        if (open != null) sb.Append(open);
        foreach (var node in e.Nodes())
        {
            var t = node as XText;
            if (t != null)
            {
                string v = G.WS.Replace(t.Value, " ");
                sb.Append(G.Esc(g ? G.Beta(v) : v));
                continue;
            }
            var ce = node as XElement;
            if (ce != null) RenderLsj(ce, g, sb, trs);
        }
        if (close != null) sb.Append(close);
    }

    static Dictionary<string, List<object>> LsjShards = new Dictionary<string, List<object>>();

    static void ProcessLsj()
    {
        var dir = Path.Combine(Raw, "lexica-master", "CTS_XML_TEI", "perseus", "pdllex", "grc", "lsj");
        if (!Directory.Exists(dir)) { Log("LSJ fehlt"); return; }
        var lsjByNorm = new Dictionary<string, List<object[]>>();
        int count = 0;
        var files = Directory.GetFiles(dir, "*.xml");
        Parallel.ForEach(files, f =>
        {
            var local = new List<KeyValuePair<string, object[]>>();
            using (var r = XmlReader.Create(f, XmlSettings()))
            {
                r.MoveToContent();
                while (!r.EOF)
                {
                    if (r.NodeType == XmlNodeType.Element && r.LocalName == "entryFree")
                    {
                        var e = (XElement)XNode.ReadFrom(r);
                        string key = (string)e.Attribute("key") ?? "";
                        key = TrailingDigits.Replace(key, "");
                        string lemma = G.StripLength(G.Beta(key)).Trim(',', ' ', '.');
                        if (lemma.Length == 0 || lemma.IndexOfAny(new[] { '<', '>', '[', ']' }) >= 0 || !G.IsGreekish(lemma)) continue;
                        var sb = new StringBuilder();
                        var trs = new List<string>();
                        RenderLsj(e, false, sb, trs);
                        string html = G.WS.Replace(sb.ToString(), " ").Trim();
                        string shortG = trs.Count > 0 ? string.Join("; ", trs.Take(4)) : null;
                        if (shortG == null)
                        {
                            // Kurzbedeutung aus dem Text des ersten Abschnitts
                            string plain = System.Net.WebUtility.HtmlDecode(Regex.Replace(html, "<[^>]+>", ""));
                            plain = plain.Length > 120 ? plain.Substring(0, 120) + "…" : plain;
                            shortG = null;
                            if (plain.Contains(" = ") || plain.Contains("v. ")) shortG = plain;
                        }
                        var lx = GetLex(lemma);
                        lock (lx) { lx.Lsj = true; if (lx.LsjShort == null && shortG != null) lx.LsjShort = shortG; }
                        local.Add(new KeyValuePair<string, object[]>(G.Norm(lemma), new object[] { lemma, html }));
                        continue;
                    }
                    r.Read();
                }
            }
            lock (lsjByNorm)
            {
                foreach (var kv in local)
                {
                    List<object[]> l;
                    if (!lsjByNorm.TryGetValue(kv.Key, out l)) { l = new List<object[]>(); lsjByNorm[kv.Key] = l; }
                    l.Add(kv.Value);
                    count++;
                }
            }
            Log("  LSJ " + Path.GetFileName(f) + " fertig");
        });
        // nach Datei-Schlüssel gruppieren und schreiben
        var byFile = lsjByNorm.GroupBy(kv => G.FileKey(kv.Key));
        foreach (var grp in byFile)
        {
            var d = new SortedDictionary<string, object>(StringComparer.Ordinal);
            foreach (var kv in grp) d[kv.Key] = kv.Value;
            G.WriteJs(Path.Combine(Out, "lsj", grp.Key + ".js"), "lsj/" + grp.Key, d);
        }
        Log("LSJ: " + count + " Einträge");
    }

    // ---------- Pape: Handwörterbuch der griechischen Sprache (Zeno.org, StarDict) ----------
    static readonly Regex PapeTag = new Regex(@"<(/?)(\w+)([^>]*)>", RegexOptions.Compiled);
    static readonly Regex PapeGlossTrim = new Regex(@"^[\s,;:.=–\-]+|[\s,;:=–\-]+$", RegexOptions.Compiled);

    static string PapeHtml(string raw)
    {
        // nur einfache Auszeichnung behalten: b, i, br, sup, sub, gesperrt -> span.sp
        var stack = new Stack<string>();
        string html = PapeTag.Replace(raw, m =>
        {
            bool close = m.Groups[1].Value == "/";
            string tag = m.Groups[2].Value.ToLowerInvariant();
            string attrs = m.Groups[3].Value;
            if (tag == "br") return "<br>";
            if (tag == "img") return "";
            if (!close)
            {
                string outTag = null;
                if (tag == "b" || tag == "i" || tag == "sup" || tag == "sub") outTag = "<" + tag + ">";
                else if (tag == "span" && attrs.Contains("zenoTXSpaced")) outTag = "<span class=\"sp\">";
                stack.Push(outTag == null ? null : (tag == "span" ? "</span>" : "</" + tag + ">"));
                return outTag ?? "";
            }
            return stack.Count > 0 ? (stack.Pop() ?? "") : "";
        });
        html = html.Replace('ϑ', 'θ');
        html = Regex.Replace(html, @"(<br>\s*)+$", "");
        return G.WS.Replace(html, " ").Trim();
    }

    // Kurzbedeutung: deutscher Text außerhalb der kursiven Stellen (Griechisch, Belegstellen), erster Abschnitt
    static readonly HashSet<string> PapeSpacedStop = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Homer", "Hom", "Hesiod", "Pindar", "Aristarch", "Alexandrinischen", "Attiker", "Tragiker", "Grammatiker", "Herodot",
        "Thucydides", "Plato", "Xenophon", "Sp", "Späteren", "Spätern", "Dichter", "Prosa", "Ionier", "Dorier", "Aeolier", "Epiker"
    };

    static readonly HashSet<string> PapeFunctionWords = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "man", "und", "oder", "od", "wie", "auch", "nicht", "so", "das", "der", "die", "den", "dem", "des", "ein", "eine", "einem",
        "einen", "einer", "eines", "Vorigem", "Vorigen", "Vorige", "Folgde", "Folgdm", "Folgendem", "Folgende", "folgde", "vorigem", "dass", "daß", "sich", "mit", "von", "zu", "in", "im", "als", "aber", "nur", "sehr", "noch", "doch", "wo", "wenn"
    };

    static string PapeShort(string html)
    {
        // 1. Wahl: gesperrt gedruckte Kernbedeutungen (Pape hebt die Hauptbedeutungen so hervor)
        var spaced = new List<string>();
        foreach (Match m in Regex.Matches(html, @"<span class=""sp"">(.*?)</span>"))
        {
            if (m.Groups[1].Value.Contains("<i>")) continue; // enthält Griechisch/Zitat -> nicht als Kurzbedeutung
            string t = G.WS.Replace(Regex.Replace(m.Groups[1].Value, @"<[^>]+>", ""), " ").Trim().Trim(',', ';', ':', '.', ' ');
            t = System.Net.WebUtility.HtmlDecode(t);
            if (t.Count(char.IsLetter) < 3 || t.Contains('.') || G.IsGreekish(t) || PapeSpacedStop.Contains(t) || spaced.Contains(t)) continue;
            if (t.Split(' ', ',').Where(x => x.Length > 0).All(x => PapeFunctionWords.Contains(x))) continue;
            spaced.Add(t);
            if (spaced.Count == 4) break;
        }
        if (spaced.Count > 0)
        {
            string r = string.Join("; ", spaced);
            return r.Length > 160 ? r.Substring(0, 160) + "…" : r;
        }

        // 2. Wahl: erster deutscher Textabschnitt (ohne Kursives = Griechisch/Belegstellen, ohne Klammern)
        string s = Regex.Replace(html, @"^\s*<b>.*?</b>", "");
        s = Regex.Replace(s, @"<i>.*?</i>", " ");
        s = Regex.Replace(s, @"<[^>]+>", " ");
        s = System.Net.WebUtility.HtmlDecode(s);
        for (int k = 0; k < 3; k++) s = Regex.Replace(s, @"\([^()]*\)", " ");
        s = Regex.Replace(s, @"\b\d+[a-z]?\)?", " ");
        s = Regex.Replace(s, @"\s*=\s*(?=[,;.:])", " ");
        s = Regex.Replace(s, @"\s+([,;.:])", "$1");
        s = Regex.Replace(s, @"([,;.:])([,;.:\s])+", "$1 ");
        s = Regex.Replace(s, @"\b(p|poet|sp|Sp|att|ep|ion|dor|äol|lakon|böot|sc|Adv|adv|adj)\.\s*,?\s*", " ");
        s = G.WS.Replace(s, " ").Trim();
        foreach (var part in Regex.Split(s, @"(?<=[;:])\s|\.\s(?=[A-ZÄÖÜ–])| – "))
        {
            string p = part;
            // grammatische Anhänge abschneiden (fut. …, aor. …, vgl. …)
            var cut = Regex.Match(p, @"\b(fut|aor|perf|plqpf|pass|med|impf|vgl|verwandt|eigtl|Bekker|Krasis|Ableitung|schreibt|geschrieben|Form|Formen|neben|oft|häufig|überall|braucht)\b");
            if (cut.Success && cut.Index > 0) p = p.Substring(0, cut.Index);
            else if (cut.Success) continue;
            p = PapeGlossTrim.Replace(p, "").Trim();
            p = Regex.Replace(p, @"^(Daher|Dah|Auch|Bes|Übh|Uebh|Eigtl|So|Und|u|od|oder)\b\.?,?\s*", "").Trim();
            p = PapeGlossTrim.Replace(p, "").Trim();
            // Fragmente verwerfen: einzelne Buchstaben, zu wenig Inhalt
            var words = p.Split(new[] { ' ', ',', ';' }, StringSplitOptions.RemoveEmptyEntries);
            if (words.Length == 0 || words.Any(x => x.Trim('.').Length == 1) || words.Count(x => x.Trim('.').Length >= 4 && !PapeFunctionWords.Contains(x.Trim('.'))) == 0) continue;
            return p.Length > 160 ? p.Substring(0, 160) + "…" : p;
        }
        return null;
    }

    static string PapeLemma(string head)
    {
        // "δαιμονο-φόρητος" -> "δαιμονοφόρητος"; führendes "-" (Suffixe) bleibt
        string h = head.Trim().Replace('ϑ', 'θ');
        string lead = h.StartsWith("-") ? "-" : "";
        h = lead + h.TrimStart('-').Replace("-", "");
        // Zeno-Satzfehler "ΛΎω": mehrere Großbuchstaben am Anfang, danach klein -> ganz klein
        string core = h.TrimStart('-');
        if (core.Length > 2 && char.IsUpper(core[0]) && char.IsUpper(core[1]))
        {
            // kleinschreiben und Hauchzeichen im Wortinneren entfernen (nur am ersten Vokal/Diphthong erlaubt)
            string d = h.ToLowerInvariant().Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder();
            int baseIdx = -1;
            foreach (char c in d)
            {
                if (c == '̓' || c == '̔') { if (baseIdx > 1) continue; }
                else if (!(c >= '̀' && c <= 'ͯ') && c != '-') baseIdx++;
                sb.Append(c);
            }
            h = sb.ToString().Normalize(NormalizationForm.FormC);
            if (h.EndsWith("σ")) h = h.Substring(0, h.Length - 1) + "ς";
        }
        return G.StripLength(h.Trim(',', ' ', '.'));
    }

    static void ProcessPape()
    {
        var baseName = Path.Combine(Raw, "pape", "pape_gr-de", "pape_gr-de");
        if (!File.Exists(baseName + ".idx")) { Log("Pape fehlt"); return; }
        var idx = File.ReadAllBytes(baseName + ".idx");
        var dict = File.ReadAllBytes(baseName + ".dict");
        var byNorm = new Dictionary<string, List<object[]>>();
        int i = 0, n = 0, withShort = 0;
        while (i < idx.Length)
        {
            int j = Array.IndexOf(idx, (byte)0, i);
            string head = Encoding.UTF8.GetString(idx, i, j - i);
            int off = (idx[j + 1] << 24) | (idx[j + 2] << 16) | (idx[j + 3] << 8) | idx[j + 4];
            int len = (idx[j + 5] << 24) | (idx[j + 6] << 16) | (idx[j + 7] << 8) | idx[j + 8];
            i = j + 9;
            string lemma = PapeLemma(head);
            if (!G.IsGreekish(lemma)) continue;
            string html = PapeHtml(Encoding.UTF8.GetString(dict, off, len));
            string shortG = PapeShort(html);
            var lx = GetLex(lemma);
            lx.Pape = true;
            if (lx.PapeShort == null && shortG != null) { lx.PapeShort = shortG; withShort++; }
            string norm = G.Norm(lemma);
            List<object[]> l;
            if (!byNorm.TryGetValue(norm, out l)) { l = new List<object[]>(); byNorm[norm] = l; }
            l.Add(new object[] { lemma, html });
            n++;
        }
        foreach (var grp in byNorm.GroupBy(kv => G.FileKey(kv.Key)))
        {
            var d = new SortedDictionary<string, object>(StringComparer.Ordinal);
            foreach (var kv in grp) d[kv.Key] = kv.Value;
            G.WriteJs(Path.Combine(Out, "pape", grp.Key + ".js"), "pape/" + grp.Key, d);
        }
        Log("Pape: " + n + " Einträge (" + withShort + " mit Kurzbedeutung)");
    }

    // ---------- Perseus-Texte (TEI) ----------
    static readonly HashSet<string> SkipEls = new HashSet<string> { "note", "bibl", "rdg", "figure", "pb", "cb", "teiHeader", "app", "wit", "ref", "sic", "orig", "label" };
    static readonly Regex DivName = new Regex(@"^div\d?$");

    class Sec
    {
        public string Ref;
        public List<object> Blocks = new List<object>();
    }

    static bool IsStructDiv(XElement e)
    {
        if (!DivName.IsMatch(e.Name.LocalName)) return false;
        var type = (string)e.Attribute("type");
        if (type == "edition" || type == "translation" || type == "commentary") return false;
        return e.Attribute("n") != null;
    }

    static void CollectText(XElement e, StringBuilder sb)
    {
        foreach (var node in e.Nodes())
        {
            var t = node as XText;
            if (t != null) { sb.Append(t.Value); continue; }
            var c = node as XElement;
            if (c == null) continue;
            string n = c.Name.LocalName;
            if (SkipEls.Contains(n)) continue;
            if (n == "lb") { sb.Append(' '); continue; }
            if (n == "gap") { sb.Append(" … "); continue; }
            if (n == "milestone")
            {
                var unit = (string)c.Attribute("unit");
                var num = (string)c.Attribute("n");
                if (num != null && unit != "line" && unit != "card" && unit != "para") sb.Append(" \u0001" + num + "\u0002 ");
                continue;
            }
            if (n == "choice")
            {
                var pick = c.Elements().FirstOrDefault(x => x.Name.LocalName == "corr" || x.Name.LocalName == "reg") ?? c.Elements().FirstOrDefault();
                if (pick != null) CollectText(pick, sb);
                continue;
            }
            CollectText(c, sb);
        }
    }

    static string CleanText(StringBuilder sb) { return G.WS.Replace(sb.ToString(), " ").Trim(); }

    static void CollectBlocks(XElement e, Sec sec, ref int words)
    {
        var para = new StringBuilder();
        Action flush = null;
        int w = 0;
        flush = () =>
        {
            var t = CleanText(para);
            para.Clear();
            if (t.Length > 0 && G.IsGreekish(t)) { sec.Blocks.Add(new object[] { "p", t }); w += t.Count(ch => ch == ' ') + 1; }
        };
        foreach (var node in e.Nodes())
        {
            var tx = node as XText;
            if (tx != null) { para.Append(tx.Value); continue; }
            var c = node as XElement;
            if (c == null) continue;
            string n = c.Name.LocalName;
            if (SkipEls.Contains(n)) continue;
            switch (n)
            {
                case "l":
                    {
                        flush();
                        var sb = new StringBuilder();
                        CollectText(c, sb);
                        var t = CleanText(sb);
                        if (t.Length > 0) { sec.Blocks.Add(new object[] { "l", (string)c.Attribute("n") ?? "", t }); w += t.Count(ch => ch == ' ') + 1; }
                        break;
                    }
                case "p":
                    {
                        flush();
                        if (c.Elements().Any(x => x.Name.LocalName == "l" || x.Name.LocalName == "lg" || x.Name.LocalName == "sp")) { int ww = 0; CollectBlocks(c, sec, ref ww); w += ww; break; }
                        var sb = new StringBuilder();
                        CollectText(c, sb);
                        var t = CleanText(sb);
                        if (t.Length > 0) { sec.Blocks.Add(new object[] { "p", t }); w += t.Count(ch => ch == ' ') + 1; }
                        break;
                    }
                case "speaker":
                    {
                        flush();
                        var t = G.WS.Replace(c.Value, " ").Trim();
                        if (t.Length > 0) sec.Blocks.Add(new object[] { "s", t });
                        break;
                    }
                case "head":
                    {
                        flush();
                        var sb = new StringBuilder();
                        CollectText(c, sb);
                        var t = CleanText(sb);
                        if (t.Length > 0) sec.Blocks.Add(new object[] { "h", t });
                        break;
                    }
                case "sp": case "lg": case "div": case "div1": case "div2": case "div3": case "div4": case "div5": case "quote": case "q": case "cit": case "ab": case "body": case "group": case "text": case "floatingText":
                    {
                        if (n == "quote" || n == "q")
                        {
                            if (!c.Elements().Any(x => x.Name.LocalName == "l" || x.Name.LocalName == "p" || x.Name.LocalName == "lg"))
                            {
                                CollectText(c, para);
                                break;
                            }
                        }
                        if (n == "ab" && !c.Elements().Any(x => x.Name.LocalName == "l" || x.Name.LocalName == "p"))
                        {
                            flush();
                            var sb = new StringBuilder();
                            CollectText(c, sb);
                            var t = CleanText(sb);
                            if (t.Length > 0) { sec.Blocks.Add(new object[] { "p", t }); w += t.Count(ch => ch == ' ') + 1; }
                            break;
                        }
                        flush();
                        int ww = 0;
                        CollectBlocks(c, sec, ref ww);
                        w += ww;
                        break;
                    }
                case "milestone":
                    {
                        var unit = (string)c.Attribute("unit");
                        var num = (string)c.Attribute("n");
                        if (num != null && unit != "line" && unit != "card" && unit != "para") para.Append(" \u0001" + num + "\u0002 ");
                        break;
                    }
                default:
                    {
                        var sb = new StringBuilder();
                        CollectText(c, sb);
                        para.Append(sb);
                        break;
                    }
            }
        }
        flush();
        words += w;
    }

    static void WalkDivs(XElement e, List<string> path, List<Sec> secs, ref int words)
    {
        bool hasStruct = e.Descendants().Any(IsStructDiv);
        if (!hasStruct)
        {
            var sec = new Sec { Ref = string.Join(".", path) };
            CollectBlocks(e, sec, ref words);
            if (sec.Blocks.Count > 0) secs.Add(sec);
            return;
        }
        // gemischter Inhalt vor/zwischen Unterabschnitten
        Sec loose = null;
        foreach (var c in e.Elements())
        {
            if (IsStructDiv(c))
            {
                loose = null;
                var np = new List<string>(path);
                np.Add((string)c.Attribute("n"));
                WalkDivs(c, np, secs, ref words);
            }
            else if (c.Descendants().Any(IsStructDiv) || DivName.IsMatch(c.Name.LocalName) || c.Name.LocalName == "body")
            {
                WalkDivs(c, path, secs, ref words);
            }
            else if (!SkipEls.Contains(c.Name.LocalName))
            {
                if (loose == null) { loose = new Sec { Ref = string.Join(".", path) }; secs.Add(loose); }
                var wrapper = new XElement("div", c);
                CollectBlocks(wrapper, loose, ref words);
            }
        }
        secs.RemoveAll(s => s.Blocks.Count == 0);
    }

    static void ProcessPerseusTexts()
    {
        var dirs = LitDirs();
        if (dirs.Count == 0) { Log("Keine TEI-Textquellen"); return; }
        var fullTb = new HashSet<string>(Works.Where(w => w.Treebank && !w.Partial).Select(w => w.Tlg + "." + w.WorkId));
        bool haveSblgnt = Works.Any(w => w.Source == "SBLGNT");
        // Dateinamen wie tlg0012.tlg001.perseus-grc2.xml, stoa0033a.tlg028.1st1K-grc1.xml, ggm0001.ggm001.1st1K-grc1.xml
        var editionRe = new Regex(@"^([a-z]+\d+[a-z]?)\.([a-z]+\d+[a-z]?)\.([A-Za-z0-9]+)-grc(\d+)\.xml$");
        var candidates = new List<Tuple<string, string, string, int, string[]>>();
        foreach (var src in dirs)
            foreach (var f in Directory.GetFiles(src[0], "*.xml", SearchOption.AllDirectories))
            {
                var m = editionRe.Match(Path.GetFileName(f));
                if (!m.Success) continue;
                string ed = m.Groups[3].Value;
                int prio = int.Parse(m.Groups[4].Value) + (ed == "perseus" ? 200 : ed == "1st1K" ? 100 : 0) + (src[1] == "Perseus" ? 1000 : 0);
                candidates.Add(Tuple.Create(m.Groups[1].Value, m.Groups[2].Value, f, prio, src));
            }
        // je Werk eine Edition (Perseus bevorzugt)
        var chosen = candidates.GroupBy(c => c.Item1 + "." + c.Item2).Select(g => g.OrderByDescending(c => c.Item4).First()).ToList();
        Log("TEI-Texte: " + chosen.Count + " Werke (" + string.Join(", ", chosen.GroupBy(c => c.Item5[1]).Select(g => g.Key + " " + g.Count())) + ")");
        var newWorks = new ConcurrentBag<Work>();
        int done = 0;
        Parallel.ForEach(chosen, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, c =>
        {
            string id = c.Item1 + "." + c.Item2;
            if (fullTb.Contains(id)) return;
            if (haveSblgnt && c.Item1 == "tlg0031") return;   // NT: vollständig annotierte SBLGNT-Fassung vorhanden
            try
            {
                XDocument doc;
                using (var r = XmlReader.Create(c.Item3, XmlSettings())) doc = XDocument.Load(r);
                var body = doc.Descendants().FirstOrDefault(x => x.Name.LocalName == "body");
                if (body == null) return;
                var secs = new List<Sec>();
                int words = 0;
                WalkDivs(body, new List<string>(), secs, ref words);
                if (words < 20) return;
                var w = NewWork(c.Item1, c.Item2, null, null);
                w.Id = id;
                w.File = id;
                w.Words = words;
                w.Source = c.Item5[1]; w.Dir = c.Item5[2];
                if (w.Cat == Meta.OTHER || !w.Verse)
                {
                    int lines = secs.Sum(s => s.Blocks.Count(b => (string)((object[])b)[0] == "l"));
                    int paras = secs.Sum(s => s.Blocks.Count(b => (string)((object[])b)[0] == "p"));
                    w.Verse = lines > paras;
                }
                var data = new Dictionary<string, object>();
                data["id"] = w.Id; data["a"] = w.AuthorDe; data["t"] = w.Title; data["tb"] = 0; data["v"] = w.Verse ? 1 : 0;
                data["s"] = secs.Select(s => new object[] { s.Ref, s.Blocks }).ToList();
                G.WriteJs(Path.Combine(Out, w.Dir, w.Id + ".js"), "text/" + w.Id, data);
                newWorks.Add(w);
            }
            catch (Exception ex) { Log("Fehler " + id + ": " + ex.Message); }
            int d = Interlocked.Increment(ref done);
            if (d % 100 == 0) Log("  " + d + " Texte verarbeitet");
        });
        Works.AddRange(newWorks);
        Log("Texte gesamt: " + Works.Count);
    }

    static void WriteTextIndex()
    {
        var list = new List<object>();
        foreach (var w in Works.OrderBy(w => Array.IndexOf(Meta.CatOrder, w.Cat)).ThenBy(w => w.AuthorDe).ThenBy(w => w.WorkId).ThenBy(w => w.Treebank ? 0 : 1))
        {
            var d = new Dictionary<string, object>();
            d["id"] = w.Id; d["c"] = w.Cat; d["a"] = w.AuthorDe; d["ao"] = w.Author; d["t"] = w.Title; d["to"] = w.TitleOrig;
            d["w"] = w.Words; d["tb"] = w.Treebank ? 1 : 0; d["tlg"] = w.Tlg + "." + w.WorkId;
            d["src"] = w.Source;
            if (w.Dir != "texts") d["dir"] = w.Dir;
            list.Add(d);
        }
        var idx = new Dictionary<string, object>();
        idx["cats"] = Meta.CatOrder;
        idx["works"] = list;
        G.WriteJs(Path.Combine(Out, "texts", "index.js"), "texts", idx);
        Log("Textindex: " + list.Count + " Werke");
    }

    static void WriteMorph()
    {
        // fehlende Wortart aus dem Lexikon ergänzen
        foreach (var r in Morph.Values)
        {
            if (r.Tag[0] != '-') continue;
            Lex lx;
            string p;
            if (Lexicon.TryGetValue(r.Lemma, out lx) && lx.Pos != null && Tags.PosMap.TryGetValue(lx.Pos, out p))
                r.Tag = p + r.Tag.Substring(1);
        }
        var groups = Morph.Values.GroupBy(r => G.Norm(r.Form)).GroupBy(g => G.FileKey(g.Key));
        int files = 0;
        foreach (var fg in groups)
        {
            var d = new SortedDictionary<string, object>(StringComparer.Ordinal);
            foreach (var g in fg)
            {
                var rows = g.OrderByDescending(r => r.Count).ThenBy(r => r.Lemma).Select(r =>
                {
                    var row = new List<object> { r.Form, r.Lemma, r.Tag, r.Count };
                    if (r.OutDial != null) row.Add(r.OutDial);
                    return (object)row;
                }).ToList();
                d[g.Key] = rows;
            }
            G.WriteJs(Path.Combine(Out, "morph", fg.Key + ".js"), "morph/" + fg.Key, d);
            files++;
        }
        Log("Morphologie: " + Morph.Count + " Analysen in " + files + " Dateien");

        // Paradigmen: Lemma -> alle Formen (für Konjugations-/Deklinationstabellen)
        int pfiles = 0;
        var useful = Morph.Values.Where(r => r.Tag[4] != '-' || r.Tag[7] != '-');
        foreach (var fg in useful.GroupBy(r => G.Norm(r.Lemma)).GroupBy(g => G.FileKey(g.Key)))
        {
            var d = new SortedDictionary<string, object>(StringComparer.Ordinal);
            foreach (var g in fg)
            {
                var byLemma = new Dictionary<string, object>();
                foreach (var lg in g.GroupBy(r => r.Lemma))
                {
                    byLemma[lg.Key] = lg.OrderByDescending(r => r.Count).Select(r =>
                    {
                        return (object)new List<object> { r.Form, r.Tag, r.Count, r.OutDial ?? "", r.Src };
                    }).ToList();
                }
                d[g.Key] = byLemma;
            }
            G.WriteJs(Path.Combine(Out, "para", fg.Key + ".js"), "para/" + fg.Key, d);
            pfiles++;
        }
        Log("Paradigmen in " + pfiles + " Dateien");
    }

    static void WriteLexicon()
    {
        foreach (var kv in LemmaFreq) { Lex lx; if (Lexicon.TryGetValue(kv.Key, out lx)) lx.Freq = kv.Value; }
        var all = Lexicon.Values.Where(l => l.De.Count > 0 || l.En.Count > 0 || l.Lsj || l.Pape).ToList();
        var lexKeys = new List<string>();
        foreach (var fg in all.GroupBy(l => G.Norm(l.L)).GroupBy(g => G.FileKey(g.Key)))
        {
            lexKeys.Add(fg.Key);
            var d = new SortedDictionary<string, object>(StringComparer.Ordinal);
            foreach (var g in fg)
            {
                d[g.Key] = g.OrderByDescending(l => l.Freq).Select(l =>
                {
                    var o = new Dictionary<string, object>();
                    o["l"] = l.L;
                    if (l.Pos != null) o["p"] = l.Pos;
                    if (l.De.Count > 0) o["de"] = l.De;
                    if (l.En.Count > 0) o["en"] = l.En;
                    if (l.Head != null) o["h"] = l.Head;
                    if (l.LsjShort != null) o["s"] = l.LsjShort;
                    if (l.Lsj) o["x"] = 1;
                    if (l.Pape) o["pa"] = 1;
                    if (l.PapeShort != null) o["ps"] = l.PapeShort;
                    if (l.Freq > 0) o["f"] = l.Freq;
                    return (object)o;
                }).ToList();
            }
            G.WriteJs(Path.Combine(Out, "lex", fg.Key + ".js"), "lex/" + fg.Key, d);
        }
        // Wörterbuch-Listen pro Anfangsbuchstabe
        var letters = all.GroupBy(l => { var n = G.Norm(l.L); return n.Length > 0 ? G.FileKey(n.Substring(0, 1)) : "_"; });
        var letterInfo = new Dictionary<string, object>();
        foreach (var lg in letters)
        {
            var rows = lg.OrderBy(l => G.Norm(l.L), StringComparer.Ordinal).ThenBy(l => l.L, StringComparer.Ordinal).Select(l =>
            {
                string gl = l.De.Count > 0 ? l.De[0] : (l.PapeShort ?? (l.En.Count > 0 ? l.En[0] : (l.LsjShort ?? "")));
                if (gl.Length > 140) gl = gl.Substring(0, 140) + "…";
                var row = new List<object> { l.L, gl, (l.De.Count > 0 || l.PapeShort != null) ? 1 : 0, l.Freq };
                return (object)row;
            }).ToList();
            G.WriteJs(Path.Combine(Out, "dict", lg.Key + ".js"), "dict/" + lg.Key, rows);
            letterInfo[lg.Key] = rows.Count;
        }
        var stats = new Dictionary<string, object>();
        stats["lemmas"] = all.Count;
        stats["forms"] = Morph.Count;
        stats["texts"] = Works.Count;
        stats["words"] = Works.Sum(w => (long)w.Words);
        stats["de"] = all.Count(l => l.De.Count > 0);
        stats["pape"] = all.Count(l => l.Pape);
        stats["letters"] = letterInfo;
        stats["lexKeys"] = lexKeys.OrderBy(k => k, StringComparer.Ordinal).ToList();
        stats["built"] = DateTime.Now.ToString("yyyy-MM-dd");
        G.WriteJs(Path.Combine(Out, "stats.js"), "stats", stats);
        Log("Lexikon: " + all.Count + " Lemmata (" + stats["de"] + " mit deutscher Bedeutung)");
    }
}

