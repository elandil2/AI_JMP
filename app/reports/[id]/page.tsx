"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Navigation, Share2, Printer, Link as LinkIcon } from "lucide-react";
import { authFetch } from "@/lib/apiClient";
import Header from "@/components/Header";
import { SummaryCards } from "@/components/SummaryCards";
import { SourceCoverageNotice } from "@/components/SourceCoverageNotice";
import { RiskCharts } from "@/components/RiskCharts";
import { CriticalPointsTable } from "@/components/CriticalPointsTable";
import { RouteSchematic } from "@/components/RouteSchematic";
import { RouteTimeline } from "@/components/RouteTimeline";
import { ReportSources } from "@/components/ReportSources";
import { publicReportUrl } from "@/lib/publicReportUrl";
import { pdfFileTitle } from "@/lib/tripDocument";
import { analysisVias, type RouteAnalysis } from "@/types";
import { getReportStatusKind, reportStatusLabel, reportStatusMessage, shouldPollReport } from "@/lib/reportStatus";

type ReportDetail = {
  id: string;
  public_slug: string;
  origin_city: string;
  origin_county: string;
  origin_lat?: number;
  origin_lng?: number;
  destination_city: string;
  destination_county: string;
  destination_lat?: number;
  destination_lng?: number;
  status: string;
  analysis?: RouteAnalysis | null;
  error_message?: string | null;
  created_at?: string | null;
};

export default function OperatorReportPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [report, setReport] = useState<ReportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const fetchReport = async (isPolling = false) => {
    if (!id) return;
    if (!isPolling) setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/reports/${id}`);
      if (!res.ok) {
        setError("Rapor şu anda yüklenemedi. Lütfen daha sonra tekrar deneyin.");
        setLoading(false);
        return;
      }
      const json = await res.json();
      setReport(json.report);
    } catch (err) {
      console.error(err);
      setError("Bir hata oluştu");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [id]);

  // "Save as PDF" names the file after the page title.
  useEffect(() => {
    if (report) document.title = pdfFileTitle(report.destination_city, report.destination_county, report.created_at);
  }, [report]);

  useEffect(() => {
    if (report && shouldPollReport(report)) {
      const timer = setTimeout(() => fetchReport(true), 3000);
      return () => clearTimeout(timer);
    }
  }, [report]);

  const originLabel = report ? `${report.origin_city}${report.origin_county ? ", " + report.origin_county : ""}` : "";
  const destLabel = report
    ? `${report.destination_city}${report.destination_county ? ", " + report.destination_county : ""}`
    : "";

  const statusKind = report ? getReportStatusKind(report) : null;
  const hasAnalysis = statusKind === "ready" && Boolean(report?.analysis);
  const vias = analysisVias(report?.analysis);
  const viaEmbed = vias.map(v => `${v.lat},${v.lng}+to:`).join("");
  const viaNav = vias.length ? `&waypoints=${encodeURIComponent(vias.map(v => `${v.lat},${v.lng}`).join("|"))}` : "";
  const mapEmbedUrl =
    report && hasAnalysis
      ? `https://maps.google.com/maps?saddr=${report.origin_lat && report.origin_lng
        ? `${report.origin_lat},${report.origin_lng}`
        : encodeURIComponent(originLabel)
      }&daddr=${viaEmbed}${report.destination_lat && report.destination_lng
        ? `${report.destination_lat},${report.destination_lng}`
        : encodeURIComponent(destLabel)
      }&dirflg=d&t=m&z=6&output=embed`
      : null;

  const publicLink = hasAnalysis && report
    ? publicReportUrl(report.public_slug, window.location.origin, process.env.NEXT_PUBLIC_APP_URL)
    : "";

  const navigationUrl = hasAnalysis && report
    ? `https://www.google.com/maps/dir/?api=1&origin=${report.origin_lat && report.origin_lng
      ? `${report.origin_lat},${report.origin_lng}`
      : encodeURIComponent(originLabel)
    }&destination=${report.destination_lat && report.destination_lng
      ? `${report.destination_lat},${report.destination_lng}`
      : encodeURIComponent(destLabel)
    }${viaNav}&travelmode=driving`
    : "";

  const shareWhatsapp = () => {
    if (!report) return;
    const text = `Rapor: ${originLabel} -> ${destLabel}\n${publicLink}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
  };

  const copyLink = async () => {
    if (!publicLink) return;
    await navigator.clipboard.writeText(publicLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Header />
      <main className="px-4 py-6 lg:px-8 lg:py-10 mx-auto w-full max-w-6xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-slate-500 font-semibold">Operatör Görünümü</p>
            <h1 className="text-2xl font-bold text-slate-900">
              {report ? `${originLabel} → ${destLabel}${vias.length ? ` (${vias.map(v => v.name).join(" ve ")} üzerinden)` : ""}` : "Rapor"}
            </h1>
            {report && <p className="text-sm text-slate-500">Durum: {statusKind ? reportStatusLabel(statusKind) : report.status}</p>}
          </div>
          <div className="flex gap-2">
            {/* Dashboard button removed */}
          </div>
        </div>

        {loading && <div className="text-sm text-slate-500" role="status">Yükleniyor...</div>}
        {error && <div role="alert" className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</div>}

        {report && statusKind && statusKind !== "ready" && <div role="alert" className={`rounded-xl border px-4 py-3 text-sm ${statusKind === "failed" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{reportStatusMessage(report)}</div>}

        {report && hasAnalysis && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="print-keep lg:col-span-2 bg-slate-100 border border-slate-200 rounded-2xl overflow-hidden min-h-[340px] print:min-h-0">
                <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950">
                  Güncel Google haritası rotayı yeniden hesaplar; kayıtlı raporun mesafe ve süre hesabından farklı bir yol gösterebilir.
                </p>
                {mapEmbedUrl && (
                  <iframe
                    title="Google Map"
                    width="100%"
                    height="100%"
                    style={{ border: 0, minHeight: "340px" }}
                    className="print:!h-[230px] print:!min-h-[230px]"
                    src={mapEmbedUrl}
                    allowFullScreen
                    loading="lazy"
                  ></iframe>
                )}
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-3 print:hidden">
                <h4 className="font-semibold text-slate-900">Paylaşım</h4>
                <button
                  onClick={() => window.open(navigationUrl, "_blank")}
                  className="min-h-11 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 px-4 rounded-xl"
                >
                  <Navigation className="w-4 h-4" /> Navigasyonu Aç
                </button>
                <button
                  onClick={shareWhatsapp}
                  className="min-h-11 flex items-center justify-center gap-2 bg-green-500 hover:bg-green-600 text-white font-semibold py-2.5 px-4 rounded-xl"
                >
                  <Share2 className="w-4 h-4" /> WhatsApp ile Paylaş
                </button>
                <button
                  onClick={copyLink}
                  className="min-h-11 flex items-center justify-center gap-2 bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold py-2.5 px-4 rounded-xl"
                >
                  <LinkIcon className="w-4 h-4" /> {copied ? "Kopyalandı" : "Bağlantıyı Kopyala"}
                </button>
                <a
                  href={`/reports/${report.id}/belge`}
                  target="_blank"
                  rel="noopener"
                  className="min-h-11 flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-900 text-white font-semibold py-2.5 px-4 rounded-xl"
                >
                  <Printer className="w-4 h-4" /> İmza belgesi (PDF)
                </a>
                <button
                  onClick={handlePrint}
                  className="min-h-9 text-sm text-slate-600 underline hover:text-slate-900"
                >
                  Tam raporu yazdır
                </button>
                <p className="text-xs text-slate-500">Bu kontroller yalnızca operatör için görünür.</p>
              </div>
            </div>

            {report.analysis && (
              <div className="space-y-8">
                {/* Summary Cards - Moved to top as requested */}
                <SummaryCards data={report.analysis.summary} weather={report.analysis.weather} />
                <SourceCoverageNotice analysis={report.analysis} />

                {/* Risk Charts */}
                <RiskCharts
                  intensityData={report.analysis.riskIntensity}
                  typeData={report.analysis.riskTypes}
                  trafficCoverage={report.analysis.summary.mapboxTrafficCoverage}
                />

                {/* Critical Points Table */}
                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                    <span className="text-2xl">🚧</span> Bölgesel Riskler ve Yol Durumu
                  </h3>
                  <CriticalPointsTable points={report.analysis.criticalPoints || []} weather={report.analysis.weather} totalDistance={report.analysis.summary.totalDistance} />
                </section>

                {report.analysis.timeline?.length > 0 && <RouteTimeline events={report.analysis.timeline} />}

                {/* Route Schematic - Moved to bottom */}
                {report.analysis.routeSchematic && report.analysis.routeSchematic.nodes && report.analysis.routeSchematic.nodes.length > 0 && (
                  <section className="print:hidden">
                    <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                      <span className="text-2xl">📍</span> Rota Şeması
                    </h3>
                    <RouteSchematic data={report.analysis.routeSchematic} />
                  </section>
                )}

                <ReportSources sources={report.analysis.groundingMetadata} routeSchematic={report.analysis.routeSchematic} />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
