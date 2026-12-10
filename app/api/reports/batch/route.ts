import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { batchLocationErrors } from "@/lib/batchLocations";
import { parseBatchCsv } from "@/lib/csv";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { TOTAL_MENEMEN } from "@/lib/totalOperation";
import { DEFAULT_GEMINI_MODEL, DEFAULT_WEATHER_MODEL, GEMINI_MODELS } from "@/lib/aiModels";

const ALLOWED_MODELS = new Set<string>(GEMINI_MODELS);
const MAX_ROWS = 20;

type BatchRequest = { csv: string; fileName?: string; useTolls?: boolean; departureTime?: string | null; model?: string; weatherModel?: string; operation?: "total" | "genel"; driverHasExtension?: boolean };



const getProfile = async (userId: string, email?: string) => {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("profiles").select("id, is_admin").eq("id", userId).maybeSingle();
  if (error) return { error: error.message };
  if (data) return { isAdmin: Boolean(data.is_admin) };
  const { error: insertError } = await supabase.from("profiles").insert({ id: userId, email: email ?? "" });
  if (insertError) return { error: insertError.message };
  return { isAdmin: false };
};

const parsePayload = async (req: Request): Promise<BatchRequest | { error: string }> => {
  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = await req.json().catch(() => null);
    return body && typeof body.csv === "string" ? body as BatchRequest : { error: "Missing csv field" };
  }
  return contentType.includes("text/csv") ? { csv: await req.text() } : { error: "Send CSV text or JSON { csv: string }" };
};

const rowKey = (row: { originCity: string; originCounty: string; destinationCity: string; destinationCounty: string; viaCity?: string; viaCounty?: string }) =>
  [row.originCity, row.originCounty, row.destinationCity, row.destinationCounty, row.viaCity ?? "", row.viaCounty ?? ""].map((value) => value.trim().normalize("NFC").toLocaleLowerCase("tr-TR")).join("\u001f");

export async function POST(req: Request) {
  const auth = await requireAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const payload = await parsePayload(req);
  if ("error" in payload) return NextResponse.json({ error: payload.error }, { status: 400 });

  const total = payload.operation !== "genel";
  if (payload.driverHasExtension !== undefined && typeof payload.driverHasExtension !== "boolean") return NextResponse.json({ error: "Geçersiz sürücü hakkı bilgisi" }, { status: 400 });
  const parsed = parseBatchCsv(payload.csv, total ? { fixedOrigin: { city: TOTAL_MENEMEN.city, county: TOTAL_MENEMEN.county } } : {});
  if (parsed.errors.length) return NextResponse.json({ error: "CSV doğrulanamadı", errors: parsed.errors }, { status: 400 });
  if (!parsed.rows.length) return NextResponse.json({ error: "Geçerli satır bulunamadı" }, { status: 400 });
  if (parsed.rows.length > MAX_ROWS) return NextResponse.json({ error: `Bir kuyrukta en fazla ${MAX_ROWS} satır olabilir` }, { status: 400 });
  const unknownLocations = batchLocationErrors(parsed.rows);
  if (unknownLocations.length) return NextResponse.json({ error: "CSV'de bulunamayan il/ilçe var", errors: unknownLocations }, { status: 400 });
  const duplicates = parsed.rows.filter((row, index, rows) => rows.findIndex((candidate) => rowKey(candidate) === rowKey(row)) !== index);
  if (duplicates.length) return NextResponse.json({ error: `Aynı rota kuyrukta birden fazla kez var (satır: ${duplicates.map((row) => row.sourceRow).join(", ")})`, rows: duplicates.map((row) => row.sourceRow) }, { status: 400 });

  const profile = await getProfile(auth.userId, auth.email);
  if ("error" in profile) return NextResponse.json({ error: profile.error }, { status: 500 });
  // Default is "karma" (Hydrogen road warnings + 3.7 Flash weather). Any explicit model choice is admin-only.
  if ((payload.model !== undefined && !ALLOWED_MODELS.has(payload.model)) || (payload.weatherModel !== undefined && !ALLOWED_MODELS.has(payload.weatherModel))) return NextResponse.json({ error: "Unsupported model" }, { status: 400 });
  if ((payload.model !== undefined || payload.weatherModel !== undefined) && !profile.isAdmin) return NextResponse.json({ error: "The selected model is available to administrators only" }, { status: 403 });
  const model = payload.model ?? DEFAULT_GEMINI_MODEL;
  // The weather model is kept per row in raw_json (no schema change).
  const weatherModel = payload.weatherModel ?? (payload.model === undefined ? DEFAULT_WEATHER_MODEL : undefined);

  let departureTime: string | null = null;
  if (payload.departureTime) {
    const date = new Date(payload.departureTime);
    if (Number.isNaN(date.valueOf())) return NextResponse.json({ error: "departureTime must be a valid ISO date" }, { status: 400 });
    if (date.getTime() < Date.now()) return NextResponse.json({ error: "Past departure times are not permitted for a batch" }, { status: 400 });
    departureTime = date.toISOString();
  }
  const useTolls = payload.useTolls ?? true;
  // Per-row options live in raw_json, so the batch tables need no new columns.
  const canonicalRows = parsed.rows.map(({ sourceRow: _, ...row }) => ({
    ...row,
    ...(total ? { originLat: TOTAL_MENEMEN.lat, originLng: TOTAL_MENEMEN.lng, operation: "total" as const } : {}),
    ...(payload.driverHasExtension === false ? { driverHasExtension: false } : {}),
    ...(weatherModel && weatherModel !== model ? { weatherModel } : {})
  }));
  const inputHash = createHash("sha256").update(JSON.stringify({ rows: canonicalRows, useTolls, departureTime })).digest("hex");
  const supabase = getSupabaseAdmin();
  const { data: batch, error: batchError } = await supabase
    .from("batches")
    .insert({ operator_id: auth.userId, file_name: typeof payload.fileName === "string" ? payload.fileName.slice(0, 255) : "upload.csv", status: "pending", model, use_tolls: useTolls, departure_time: departureTime, input_hash: inputHash })
    .select("id, status, model, use_tolls, departure_time, input_hash")
    .single();
  if (batchError || !batch) return NextResponse.json({ error: batchError?.message || "Failed to create batch" }, { status: 500 });

  const { data: items, error: itemsError } = await supabase
    .from("batch_items")
    .insert(canonicalRows.map((row, rowIndex) => ({ batch_id: batch.id, row_index: rowIndex, raw_json: row, status: "pending" })))
    .select("id, row_index, status");
  if (itemsError || !items) {
    const { error: cleanupError } = await supabase.from("batches").delete().eq("id", batch.id).eq("operator_id", auth.userId);
    if (cleanupError) console.error("Failed to remove incomplete batch", cleanupError.message);
    return NextResponse.json({ error: itemsError?.message || "Failed to create batch items" }, { status: 500 });
  }
  return NextResponse.json({ batchId: batch.id, batch, items, isAdmin: profile.isAdmin }, { status: 201 });
}
