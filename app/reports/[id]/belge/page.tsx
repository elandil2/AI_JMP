"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Printer } from "lucide-react";
import { authFetch } from "@/lib/apiClient";
import { publicReportUrl } from "@/lib/publicReportUrl";
import { buildTripDocument, fitMapView, formatClock, pdfFileTitle } from "@/lib/tripDocument";
import { analysisVias, type RouteAnalysis } from "@/types";

// Short, signable trip document (2–3 A4 pages) built from the saved report. Plain tables instead of report cards.

type ReportDetail = {
  id: string; public_slug: string; status: string; created_at?: string | null;
  origin_city: string; origin_county: string; origin_lat?: number; origin_lng?: number;
  destination_city: string; destination_county: string; destination_lat?: number; destination_lng?: number;
  analysis?: RouteAnalysis | null;
};

const MAP_CROP_PX = 80;
const th = "border border-slate-400 bg-slate-100 px-1.5 py-1 text-left font-semibold";
const td = "border border-slate-400 px-1.5 py-1 align-top";

const Field = ({ label, value }: { label: string; value?: string | number | null }) => (
  <tr><th className={`${th} w-[34%]`}>{label}</th><td className={td}>{value ?? "—"}</td></tr>
);

const BlankLine = ({ label }: { label: string }) => (
  <div className="flex items-end gap-2"><span className="whitespace-nowrap">{label}:</span><span className="mb-0.5 flex-1 border-b border-dotted border-slate-500" /></div>
);

export default function TripDocumentPage() {
  const params = useParams<{ id: string }>();
  const [report, setReport] = useState<ReportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    authFetch(`/api/reports/${params.id}`)
      .then(async res => { if (!res.ok) throw new Error(); setReport((await res.json()).report); })
      .catch(() => setError("Rapor yüklenemedi. Giriş yaptığınızdan emin olun."));
  }, [params?.id]);

  // "Save as PDF" names the file after the page title.
  useEffect(() => {
    if (report) document.title = pdfFileTitle(report.destination_city, report.destination_county, report.created_at);
  }, [report]);

  if (error) return <p className="p-8 text-sm text-rose-700">{error}</p>;
  if (!report) return <p className="p-8 text-sm text-slate-500">Yükleniyor…</p>;
  if (!report.analysis || report.status !== "ready") return <p className="p-8 text-sm text-slate-600">Rapor henüz hazır değil.</p>;

  const a = report.analysis;
  const doc = buildTripDocument(a);
  const origin = `${report.origin_city}${report.origin_county ? ", " + report.origin_county : ""}`;
  const destination = `${report.destination_city}${report.destination_county ? ", " + report.destination_county : ""}`;
  const vias = analysisVias(a);
  const o = report.origin_lat && report.origin_lng ? `${report.origin_lat},${report.origin_lng}` : encodeURIComponent(origin);
  const d = report.destination_lat && report.destination_lng ? `${report.destination_lat},${report.destination_lng}` : encodeURIComponent(destination);
  // Google centres the embedded directions on the route itself and only honours the zoom, so pick the zoom that
  // fits the route (origin, vias, destination) into the visible part of the printed map: 186 mm × 70 mm ≈
  // 703 × 265 px, minus the top strip with Google's directions card, which is cropped off.
  const view = fitMapView([
    ...(report.origin_lat && report.origin_lng ? [{ lat: report.origin_lat, lng: report.origin_lng }] : []),
    ...vias,
    ...(report.destination_lat && report.destination_lng ? [{ lat: report.destination_lat, lng: report.destination_lng }] : [])
  ], 703, 265 - MAP_CROP_PX, 40);
  const mapUrl = `https://maps.google.com/maps?saddr=${o}&daddr=${vias.map(v => `${v.lat},${v.lng}+to:`).join("")}${d}&dirflg=d&t=m&z=${view?.zoom ?? 6}&output=embed`;
  const link = publicReportUrl(report.public_slug, window.location.origin, process.env.NEXT_PUBLIC_APP_URL);
  const f = doc.facts;

  return (
    <div className="bg-slate-200 print:bg-white">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-[#14213D] px-4 py-3 text-white print:hidden">
        <span className="text-sm">Sefer belgesi · A4. Haritada mavi rota çizgisi görünene kadar (10–15 sn) bekleyip yazdırın.</span>
        <button onClick={() => window.print()} className="inline-flex min-h-10 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-[#14213D]">
          <Printer className="h-4 w-4" aria-hidden /> Yazdır / PDF
        </button>
      </div>

      <article className="trip-doc mx-auto my-6 w-[210mm] max-w-full bg-white p-[12mm] text-[10.5px] leading-snug text-slate-900 shadow print:my-0 print:w-auto print:p-0 print:shadow-none">
        <header className="flex items-start justify-between border-b-2 border-slate-900 pb-2">
          <div>
            <h1 className="text-[16px] font-bold">Sefer Güzergâh ve Mola Planı Belgesi</h1>
            <p className="text-slate-600">TotalEnergies Menemen FTL · Yolculuk yönetim planı</p>
          </div>
          <div className="text-right text-slate-700">
            <p>Belge no: <b>{report.public_slug}</b></p>
            <p>Hazırlanma: {formatClock(report.created_at ?? undefined)}</p>
          </div>
        </header>

        {/* 1. Trip */}
        <h2 className="mt-3 mb-1 text-[12px] font-bold">1. Sefer bilgileri</h2>
        <div className="grid grid-cols-2 gap-3">
          <table className="w-full border-collapse">
            <tbody>
              <Field label="Çıkış" value={origin} />
              <Field label="Varış" value={destination} />
              <Field label="Ara durak (güzergâh)" value={doc.vias.length ? doc.vias.join(" → ") : "Yok"} />
              <Field label="Planlanan kalkış" value={formatClock(f.departure)} />
              <Field label="Tahmini varış" value={formatClock(f.arrival)} />
            </tbody>
          </table>
          <table className="w-full border-collapse">
            <tbody>
              <Field label="Mesafe" value={f.distance} />
              <Field label="Tahmini sürüş" value={f.driving} />
              <Field label="Mola + dinlenme" value={`${f.restTotal ?? "—"} (${f.shortBreaks ?? 0} mola, ${f.dailyRests ?? 0} günlük dinlenme)`} />
              <Field label="Toplam süre" value={f.total} />
              <Field label="10 sa uzatılmış gün" value={f.extendedDays ? `${f.extendedDays} gün kullanıldı` : f.driverHasExtension ? "Kullanılmadı" : "Sürücünün hakkı yok"} />
            </tbody>
          </table>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-4">
          <BlankLine label="Sürücü adı soyadı" />
          <BlankLine label="Araç plakası" />
          <BlankLine label="Sürücü telefonu" />
        </div>

        {/* Map */}
        <div className="mt-3 h-[70mm] overflow-hidden border border-slate-400 print-keep">
          <iframe title="Güzergâh haritası" src={mapUrl} className="block w-full border-0" style={{ height: `calc(70mm + ${MAP_CROP_PX}px)`, marginTop: -MAP_CROP_PX }} loading="eager" />
        </div>
        <p className="mt-0.5 text-[9px] text-slate-500">Harita Google'ın güncel otomobil rotasıdır; kayıtlı plandaki mesafe ve sürelerden farklı olabilir.</p>

        {/* 2. Rests */}
        <h2 className="mt-3 mb-1 text-[12px] font-bold">2. Mola ve dinlenme planı</h2>
        {doc.rests.length ? (
          <table className="w-full border-collapse">
            <thead><tr><th className={th}>#</th><th className={th}>Yer</th><th className={th}>Tür</th><th className={th}>Sürüşten sonra</th><th className={th}>Km</th><th className={th}>Planlanan saat</th><th className={`${th} w-[18%]`}>Gerçekleşen saat</th></tr></thead>
            <tbody>
              {doc.rests.map(r => (
                <tr key={r.no}><td className={td}>{r.no}</td><td className={td}>{r.place}</td><td className={td}>{r.kind}</td><td className={td}>{r.afterDriving}</td><td className={td}>{r.km}</td><td className={td}>{formatClock(r.plannedAt)}</td><td className={td} /></tr>
              ))}
            </tbody>
          </table>
        ) : <p>Bu sefer için mola gerekmiyor.</p>}
        <p className="mt-1 text-[9.5px] text-slate-600">Kural: en geç 4,5 sa sürüşte 45 dk mola; günlük en fazla 9 sa sürüş (haftada 2 kez 10 sa); günlük dinlenme 11 sa. Plan 60 km/sa ortalama hızla hesaplanmıştır; takograf kaydı esastır.</p>

        {/* 3. Warnings */}
        <h2 className="mt-3 mb-1 text-[12px] font-bold">3. Güzergâh uyarıları</h2>
        {doc.warnings.length ? (
          <table className="w-full border-collapse">
            <thead><tr><th className={th}>#</th><th className={th}>Tahmini geçiş</th><th className={th}>Yer</th><th className={th}>Tür</th><th className={th}>Açıklama</th></tr></thead>
            <tbody>
              {doc.warnings.map(w => (
                <tr key={w.no}><td className={td}>{w.no}</td><td className={`${td} whitespace-nowrap`}>{formatClock(w.at)}</td><td className={td}>{w.place}</td><td className={td}>{w.type}</td><td className={td}>{w.text}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p>Bu rapor için yol uyarısı alınamadı; bu, yolun sorunsuz olduğu anlamına gelmez.</p>}
        <p className="mt-1 text-[9.5px] text-slate-600">Uyarılar yapay zekâ araması ve trafik sağlayıcılarından derlenmiştir; yola çıkmadan önce güncelliği kontrol edilmelidir.</p>

        {/* 4. Weather */}
        {doc.weather.length > 0 && (
          <>
            <h2 className="mt-3 mb-1 text-[12px] font-bold">4. Hava durumu (planlanan geçiş saatine göre)</h2>
            <table className="w-full border-collapse">
              <thead><tr><th className={th}>Yer</th><th className={th}>Geçiş</th><th className={th}>Sıcaklık</th><th className={th}>Durum</th></tr></thead>
              <tbody>
                {doc.weather.map((w, i) => (
                  <tr key={i}><td className={td}>{w.place}</td><td className={`${td} whitespace-nowrap`}>{formatClock(w.at)}</td><td className={td}>{w.temp}</td><td className={td}>{w.condition}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {/* 5. Signatures */}
        <section className="print-keep mt-4">
          <h2 className="mb-1 text-[12px] font-bold">5. Beyan ve onay</h2>
          <p className="mb-2">Sürücü; bu belgedeki güzergâhı, mola ve dinlenme planını ve güzergâh uyarılarını okuduğunu, anladığını ve sefer boyunca sürüş ve dinlenme kurallarına uyacağını beyan eder.</p>
          <div className="grid grid-cols-2 gap-4">
            {["Sürücü", "Hazırlayan / Operasyon yetkilisi"].map(role => (
              <div key={role} className="border border-slate-400 p-2">
                <p className="mb-3 font-semibold">{role}</p>
                <div className="space-y-4"><BlankLine label="Ad soyad" /><BlankLine label="Tarih / saat" /><BlankLine label="İmza" /></div>
              </div>
            ))}
          </div>
        </section>

        <footer className="mt-3 border-t border-slate-300 pt-1 text-[9px] text-slate-500">
          Bu belge planlama amaçlıdır; gerçek trafik, yol ve hava koşulları farklılık gösterebilir. Dijital rapor: {link}
        </footer>
      </article>
    </div>
  );
}
