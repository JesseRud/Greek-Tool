// Seitenbild-Aufbereitung für den Gemoll-Scan: Graustufen, Papier weiß, Schrift dunkel (Tonwertkorrektur)
// Aufruf: GemollImage.exe in.png out.png [schwarzpunkt=60] [weisspunkt=200] [breite=0]
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

static class GemollImage
{
    static int Main(string[] a)
    {
        int black = a.Length > 2 ? int.Parse(a[2]) : 60, white = a.Length > 3 ? int.Parse(a[3]) : 200, width = a.Length > 4 ? int.Parse(a[4]) : 0;
        using (var src = new Bitmap(a[0]))
        {
            Bitmap bmp = src;
            if (width > 0 && width != src.Width)
            {
                int h = (int)Math.Round(src.Height * (double)width / src.Width);
                bmp = new Bitmap(width, h, PixelFormat.Format32bppArgb);
                using (var g = Graphics.FromImage(bmp))
                {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.DrawImage(src, 0, 0, width, h);
                }
            }
            var lut = new byte[256];
            for (int i = 0; i < 256; i++)
            {
                double v = (i - black) / (double)(white - black);
                v = Math.Max(0, Math.Min(1, v));
                v = Math.Pow(v, 1.15); // Schrift etwas kräftiger
                lut[i] = (byte)Math.Round(v * 255);
            }
            var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
            var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            var buf = new byte[data.Stride * bmp.Height];
            Marshal.Copy(data.Scan0, buf, 0, buf.Length);
            for (int y = 0; y < bmp.Height; y++)
            {
                int row = y * data.Stride;
                for (int x = 0; x < bmp.Width; x++)
                {
                    int p = row + x * 4;
                    int gray = (buf[p] * 29 + buf[p + 1] * 150 + buf[p + 2] * 77) >> 8;
                    byte v = lut[gray];
                    buf[p] = buf[p + 1] = buf[p + 2] = v; buf[p + 3] = 255;
                }
            }
            Marshal.Copy(buf, 0, data.Scan0, buf.Length);
            bmp.UnlockBits(data);
            bmp.Save(a[1], ImageFormat.Png);
            if (!ReferenceEquals(bmp, src)) bmp.Dispose();
        }
        return 0;
    }
}
