import { NextRequest, NextResponse } from "next/server";
import { createClient, getUser } from "@/lib/supabase/server";
import { parseLinks, parseTags } from "@/features/logbook/text";

export async function PATCH(req: NextRequest) {
    const user = await getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id, text, groupId } = await req.json();
    const cleanText = typeof text === "string" ? text.trim() : "";

    if (!id || !groupId || !cleanText) {
        return NextResponse.json({ error: "Missing id, text or groupId" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: entry, error } = await (supabase as any)
        .from("logbook_entries")
        .update({
            content: cleanText,
            tags: parseTags(cleanText),
            links: parseLinks(cleanText),
        })
        .eq("id", id)
        .eq("group_id", groupId)
        .select()
        .maybeSingle();

    if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // RLS only lets authors edit; a blocked update returns no row and no error.
    if (!entry) {
        return NextResponse.json({ error: "Entry not found or not yours" }, { status: 404 });
    }

    return NextResponse.json({ success: true, entry });
}
