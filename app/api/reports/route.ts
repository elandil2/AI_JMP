import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { isUsageCostKnown, recordReportUsage } from "@/lib/generationTelemetry";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { findLocation } from "@/lib/location";
import { generateSlug } from "@/lib/slug";
import { analyzeRoute } from "@/services/geminiService";
import { GEMINI_MODELS } from "@/lib/aiModels";
import { sanitizeAnalysis } from "@/lib/analysis";
import { assertPublishableRoute } from "@/lib/reportQuality";
import { MAX_VIA_POINTS, type RouteAnalysis, type ViaPoint } from "@/types";

export const maxDuration = 300;

type ReportPayload = {
  originCity: string;
  originCounty?: string;
  originLat?: number;
  originLng?: number;
  destinationCity: string;
  destinationCounty?: string;
  destinationLat?: number;
  destinationLng?: number;
  stopName?: string;
  stopLat?: number;
  stopLng?: number;
  /** Route-shaping waypoint picked by il/ilçe; resolved to its centre coordinate. */
  stopCity?: string;
  stopCounty?: string;
  /** Route-shaping waypoints by il/ilçe, in driving order (max 2). Wins over the single stop fields. */
  viaStops?: Array<{ city: string; county?: string }>;
  /** Admin-only model override for comparisons; others always get the default. */
  model?: string;
  /** Admin-only separate weather model ("karma"). */
  weatherModel?: string;
  /** False when the driver has no 10 h extension left this week. Default true. */
  driverHasExtension?: boolean;
  useTolls?: boolean;
  departureTime?: string | null;
};

const ensureProfile = async (userId: string, email?: string | null) => {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase.from("profiles").select("id").eq("id", userId).maybeSingle();
  if (data) return;
  await supabase.from("profiles").insert({ id: userId, email: email ?? "" });
};

export async function POST(req: Request) {
  const auth = await requireAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = (await req.json().catch(() => null)) as ReportPayload | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  const {
    originCity,
    originCounty,
    originLat,
    originLng,
    destinationCity,
    destinationCounty,
    destinationLat,
    destinationLng,
    stopName,
    stopLat,
    stopLng,
    stopCity,
    stopCounty,
    viaStops,
    model,
    weatherModel,
    driverHasExtension = true,
    useTolls = true,
    departureTime
  } = body;

  if (typeof originCity !== 'string' || !originCity.trim() || typeof destinationCity !== 'string' || !destinationCity.trim()) {
    return NextResponse.json({ error: "Origin and destination are required" }, { status: 400 });
  }
  if ((originCounty !== undefined && typeof originCounty !== 'string') || (destinationCounty !== undefined && typeof destinationCounty !== 'string') || typeof useTolls !== 'boolean') return NextResponse.json({ error: 'Geçersiz rota bilgisi.' }, { status: 400 });
  for (const [coordinate, limit] of [[originLat, 90], [originLng, 180], [destinationLat, 90], [destinationLng, 180], [stopLat, 90], [stopLng, 180]] as const) {
    if (coordinate !== undefined && (typeof coordinate !== 'number' || !Number.isFinite(coordinate) || Math.abs(coordinate) > limit)) return NextResponse.json({ error: 'Geçersiz koordinat.' }, { status: 400 });
  }
  if ((stopCity !== undefined && typeof stopCity !== 'string') || (stopCounty !== undefined && typeof stopCounty !== 'string') || typeof driverHasExtension !== 'boolean') return NextResponse.json({ error: 'Geçersiz ara durak bilgisi.' }, { status: 400 });
  if ((departureTime != null && typeof departureTime !== 'string') || (stopName !== undefined && typeof stopName !== 'string')) return NextResponse.json({ error: 'Geçersiz kalkış zamanı veya durak bilgisi.' }, { status: 400 });
  if (viaStops !== undefined && (!Array.isArray(viaStops) || viaStops.length > MAX_VIA_POINTS
    || viaStops.some(v => !v || typeof v.city !== 'string' || !v.city.trim() || (v.county !== undefined && typeof v.county !== 'string')))) {
    return NextResponse.json({ error: `Ara durak listesi geçersiz (en fazla ${MAX_VIA_POINTS}).` }, { status: 400 });
  }
  if (model !== undefined && (typeof model !== 'string' || !(GEMINI_MODELS as readonly string[]).includes(model))) {
    return NextResponse.json({ error: 'Geçersiz model.' }, { status: 400 });
  }
  if (weatherModel !== undefined && (typeof weatherModel !== 'string' || !(GEMINI_MODELS as readonly string[]).includes(weatherModel))) {
    return NextResponse.json({ error: 'Geçersiz hava modeli.' }, { status: 400 });
  }
  if (model !== undefined || weatherModel !== undefined) {
    const { data: profile } = await getSupabaseAdmin().from("profiles").select("is_admin").eq("id", auth.userId).maybeSingle();
    if (!profile?.is_admin) return NextResponse.json({ error: 'Model seçimi yalnızca yöneticilere açık.' }, { status: 403 });
  }
  const departure = departureTime ? new Date(departureTime) : new Date();
  if (Number.isNaN(departure.getTime()) || departure.getTime() < Date.now() - 60000) return NextResponse.json({ error: 'Başlangıç zamanı geçerli ve gelecekte olmalıdır.' }, { status: 400 });

  await ensureProfile(auth.userId, auth.email);

  // Resolve coords from dataset if not provided
  const originMatch = findLocation(originCity, originCounty);
  const destMatch = findLocation(destinationCity, destinationCounty);

  const resolvedOriginLat = originLat ?? originMatch.lat;
  const resolvedOriginLng = originLng ?? originMatch.lng;
  const resolvedDestLat = destinationLat ?? destMatch.lat;
  const resolvedDestLng = destinationLng ?? destMatch.lng;
  const viaMatch = stopLat === undefined && stopCity?.trim() ? findLocation(stopCity, stopCounty) : undefined;
  if (viaMatch && (!Number.isFinite(viaMatch.lat) || !Number.isFinite(viaMatch.lng))) return NextResponse.json({ error: 'Ara durak konumu bulunamadı.' }, { status: 400 });
  const resolvedStopLat = stopLat ?? viaMatch?.lat;
  const resolvedStopLng = stopLng ?? viaMatch?.lng;
  const viaLabel = stopName?.trim() || (stopCity?.trim() ? `${stopCity}${stopCounty ? ", " + stopCounty : ""}` : undefined);
  const vias: ViaPoint[] = [];
  for (const stop of viaStops ?? []) {
    const match = findLocation(stop.city, stop.county || undefined);
    if (!Number.isFinite(match.lat) || !Number.isFinite(match.lng)) return NextResponse.json({ error: `Ara durak konumu bulunamadı: ${stop.city}` }, { status: 400 });
    vias.push({ name: `${stop.city}${stop.county ? ", " + stop.county : ""}`, lat: match.lat as number, lng: match.lng as number });
  }

  const originCoords =
    resolvedOriginLat !== undefined && resolvedOriginLng !== undefined
      ? `${resolvedOriginLat},${resolvedOriginLng}`
      : undefined;
  const destCoords =
    resolvedDestLat !== undefined && resolvedDestLng !== undefined ? `${resolvedDestLat},${resolvedDestLng}` : undefined;
  const stopCoords =
    resolvedStopLat !== undefined && resolvedStopLng !== undefined ? `${resolvedStopLat},${resolvedStopLng}` : undefined;

  const originLabel = `${originCity}${originCounty ? ", " + originCounty : ""}`;
  const destLabel = `${destinationCity}${destinationCounty ? ", " + destinationCounty : ""}`;

  const supabase = getSupabaseAdmin();
  const publicSlug = generateSlug(10);

  // Create initial report row with processing status
  const { data: inserted, error: insertError } = await supabase
    .from("reports")
    .insert({
      public_slug: publicSlug,
      operator_id: auth.userId,
      origin_city: originCity,
      origin_county: originCounty ?? "",
      origin_lat: resolvedOriginLat ?? null,
      origin_lng: resolvedOriginLng ?? null,
      destination_city: destinationCity,
      destination_county: destinationCounty ?? "",
      destination_lat: resolvedDestLat ?? null,
      destination_lng: resolvedDestLng ?? null,
      departure_time: departure.toISOString(),
      status: "processing",
      error_message: null
    })
    .select("id, public_slug")
    .single();

  if (insertError || !inserted) {
    return NextResponse.json({ error: insertError?.message || "Failed to create report" }, { status: 500 });
  }

  try {
    const attemptId = randomUUID();
    let telemetryEventCount = 0;
    let telemetryPersistenceFailed = false;
    let unknownCost = false;
    const rawAnalysis: RouteAnalysis = await analyzeRoute(originLabel, destLabel, originCoords, destCoords, {
      useTolls,
      stopName: viaLabel,
      stopCoords,
      ...(vias.length ? { vias } : {}),
      ...(model ? { model } : {}),
      ...(weatherModel ? { weatherModel } : {}),
      ...(driverHasExtension ? {} : { maxExtendedDays: 0 }),
      departureTime: departure.toISOString(),
      onUsage: async event => {
        telemetryEventCount += 1;
        if (!isUsageCostKnown(event)) unknownCost = true;
        const result = await recordReportUsage(inserted.id, attemptId, event);
        if (!result.persisted) telemetryPersistenceFailed = true;
      }
    });
    const analysis = sanitizeAnalysis(rawAnalysis);
    assertPublishableRoute(analysis);

    const { error: saveError } = await supabase
      .from("reports")
      .update({
        analysis,
        status: "ready",
        error_message: null
      })
      .eq("id", inserted.id);
    if (saveError) throw new Error('Rapor sonucu kaydedilemedi.');

    return NextResponse.json({
      id: inserted.id,
      publicSlug,
      analysis,
      telemetry: {
        eventCount: telemetryEventCount,
        persistenceFailed: telemetryPersistenceFailed,
        costKnown: telemetryEventCount > 0 && !unknownCost && !telemetryPersistenceFailed,
        warning: telemetryPersistenceFailed
          ? "Rapor oluşturuldu; ancak kullanım telemetrisi kaydedilemedi. Kullanım ayrıntıları eksik olabilir."
          : telemetryEventCount === 0
            ? "Rapor oluşturuldu; ancak kullanım telemetrisi alınamadı."
            : undefined
      }
    });
  } catch (err: any) {
    await supabase
      .from("reports")
      .update({
        status: "failed",
        error_message: err?.message || "Gemini analysis failed"
      })
      .eq("id", inserted.id);

    return NextResponse.json({ error: "Rapor tamamlanamadı. Ayrıntılar rapor sayfasında görüntülenebilir.", reportId: inserted.id }, { status: 500 });
  }
}

export async function GET() {
  const auth = await requireAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("reports")
    .select("id, public_slug, origin_city, destination_city, status, created_at, updated_at")
    .eq("operator_id", auth.userId)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(
    { reports: data || [] },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate" } }
  );
}
