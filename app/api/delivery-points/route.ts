import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

// Customer delivery points for Total FTL destinations. Rows hold customer facility names, so they live only in
// the Supabase `delivery_points` table (service role only), loaded by scripts/load-delivery-points.ts.
// If the table is missing or empty the form falls back to il/ilçe destinations.
export async function GET() {
  const auth = await requireAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { data, error } = await getSupabaseAdmin()
    .from("delivery_points")
    .select("id, name, city, county, lat, lng")
    .eq("active", true);
  if (error) {
    console.error("[delivery-points] read failed:", error.message);
    return NextResponse.json({ points: [] });
  }
  const points = (data ?? [])
    .filter(p => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map(p => ({ id: String(p.id), name: p.name, city: p.city, county: p.county ?? "", lat: p.lat, lng: p.lng }))
    .sort((a, b) => a.city.localeCompare(b.city, "tr") || a.name.localeCompare(b.name, "tr"));
  return NextResponse.json({ points });
}
