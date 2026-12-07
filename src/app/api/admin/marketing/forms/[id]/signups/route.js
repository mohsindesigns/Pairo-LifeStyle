import { NextResponse } from "next/server";
import FormSignup from "@/models/FormSignup";
import { requireMarketing, errorResponse, jsonError, isObjectId } from "../../../contacts/_lib/audience-server";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

// GET ?page=1 -> { signups: [{ _id, createdAt, email, firstName, phone, birthday, gender, rewardCode, status }], total, page, pages }
export async function GET(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    if (!isObjectId(id)) return jsonError("Form not found.", 404);
    const page = Math.max(1, Number(new URL(req.url).searchParams.get("page")) || 1);
    const [rows, total] = await Promise.all([
      FormSignup.find({ formId: id })
        .select("createdAt email firstName phone birthday gender rewardCode status confirmedAt")
        .sort({ createdAt: -1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .lean(),
      FormSignup.countDocuments({ formId: id }),
    ]);
    return NextResponse.json({
      signups: rows.map((r) => ({ ...r, _id: String(r._id) })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      pageSize: PAGE_SIZE,
    });
  } catch (e) {
    return errorResponse(e, "forms.signups");
  }
}
