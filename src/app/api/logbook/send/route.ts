import { NextRequest, NextResponse } from "next/server";
import { createClient, getUser } from "@/lib/supabase/server";
import { parseLinks, parseTags } from "@/features/logbook/text";

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // Telegram sendPhoto limit
const CAPTION_LIMIT = 1024;
const MESSAGE_LIMIT = 4096;

export async function POST(req: NextRequest) {
    const user = await getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    let text = "";
    let groupId = "";
    let parentId: string | null = null;
    let imageFile: File | null = null;

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
        const formData = await req.formData();
        text = (formData.get("text") as string) || "";
        groupId = (formData.get("groupId") as string) || "";
        parentId = (formData.get("parentId") as string) || null;
        imageFile = (formData.get("image") as File) || null;
    } else {
        const body = await req.json();
        text = body.text || "";
        groupId = body.groupId || "";
        parentId = body.parentId || null;
    }

    if (!text?.trim() && !imageFile) {
        return NextResponse.json({ error: "Missing text or image" }, { status: 400 });
    }

    if (!groupId) {
        return NextResponse.json({ error: "Missing groupId" }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: membership, error: membershipError } = await supabase.from('group_members')
        .select('id').eq('group_id', groupId).eq('user_id', user.id).eq('status', 'active').maybeSingle();
    if (membershipError || !membership) return NextResponse.json({ error: 'Active group membership required' }, { status: 403 });

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (imageFile) {
        if (!botToken || !chatId) return NextResponse.json({ error: "Image uploads are not configured" }, { status: 503 });
        if (imageFile.size > MAX_PHOTO_BYTES) return NextResponse.json({ error: "Images must be 10 MB or smaller" }, { status: 413 });
    }

    let parentTelegramId: number | null = null;
    if (parentId) {
        const { data: parent } = await (supabase as any)
            .from("logbook_entries")
            .select("id, telegram_message_id")
            .eq("id", parentId)
            .eq("group_id", groupId)
            .maybeSingle();
        if (!parent) return NextResponse.json({ error: "The entry you are replying to no longer exists" }, { status: 404 });
        parentTelegramId = parent.telegram_message_id ?? null;
    }

    const trimmedText = text.trim();
    const isTaskCommand = trimmedText.startsWith("..");
    const content = isTaskCommand ? trimmedText.slice(2).trim() : trimmedText;
    // Plain text on purpose: notes such as SiO_2 are not valid Telegram Markdown.
    const telegramText = parentId ? trimmedText : `📓 Logbook (web)\n\n${trimmedText}`;

    // Telegram stores the image, so nothing is saved unless the upload worked.
    let telegramMessageId: number | null = null;
    let mediaFiles: Array<{ type: "image"; telegram_file_id: string }> = [];
    if (imageFile) {
        try {
            const form = new FormData();
            form.append("chat_id", chatId!);
            form.append("caption", telegramText.slice(0, CAPTION_LIMIT));
            form.append("photo", imageFile);
            if (parentTelegramId) form.append("reply_to_message_id", String(parentTelegramId));

            const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, { method: "POST", body: form });
            const photos = tgRes.ok ? (await tgRes.json()).result : null;
            const fileId = photos?.photo?.at(-1)?.file_id;
            if (fileId) {
                telegramMessageId = photos.message_id ?? null;
                mediaFiles = [{ type: "image", telegram_file_id: fileId }];
            } else {
                console.error("Telegram sendPhoto failed", { status: tgRes.status });
            }
        } catch {
            console.error("Telegram image upload failed; credential-bearing request details omitted");
        }
        if (!mediaFiles.length) {
            return NextResponse.json({ error: "The image could not be uploaded. Nothing was saved." }, { status: 502 });
        }
    }

    let taskId: string | null = null;
    if (isTaskCommand) {
        const priority = /#(urgente|alta|high)/i.test(text) ? "high" : /#(baja|low)/i.test(text) ? "low" : "medium";
        const { data: task, error: taskError } = await supabase
            .from("tasks")
            .insert({
                group_id: groupId,
                title: content.replace(/#urgente|#alta|#high|#baja|#low/gi, "").trim() || "Untitled Task from Logbook",
                description: `Created via Logbook command: "${trimmedText}"`,
                status: "todo",
                priority,
                created_by: user.id,
                subtasks: [],
            })
            .select("id")
            .single();
        if (taskError || !task) {
            console.error("Task creation error:", taskError?.message);
            return NextResponse.json({ error: "The task could not be created. Nothing was saved." }, { status: 500 });
        }
        taskId = task.id;
        const { error: assigneeError } = await supabase.from("task_assignees").insert({ task_id: task.id, user_id: user.id });
        if (assigneeError) console.error("Task assignment error:", assigneeError.message);
    }

    const { data: entry, error: dbError } = await (supabase as any)
        .from("logbook_entries")
        .insert({
            group_id: groupId,
            user_id: user.id,
            content,
            entry_type: isTaskCommand ? "task_command" : mediaFiles.length ? (content ? "mixed" : "image") : "text",
            media_files: mediaFiles,
            tags: parseTags(text),
            links: parseLinks(text),
            source: "web",
            parent_id: parentId || null,
            metadata: taskId ? { task_id: taskId } : null,
            ...(telegramMessageId ? { telegram_message_id: telegramMessageId, telegram_chat_id: chatId } : {}),
        })
        .select()
        .single();
    if (dbError) {
        console.error("Logbook insert error:", dbError.message);
        // Do not leave a task behind that a retry would duplicate.
        if (taskId) await supabase.from("tasks").delete().eq("id", taskId);
        return NextResponse.json({ error: dbError.message }, { status: 500 });
    }

    // The entry is already saved: a failed copy is reported, not treated as an error.
    let mirrored = !!telegramMessageId;
    if (!mirrored && botToken && chatId) {
        try {
            const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    chat_id: chatId,
                    text: telegramText.slice(0, MESSAGE_LIMIT),
                    ...(parentTelegramId ? { reply_to_message_id: parentTelegramId } : {}),
                }),
            });
            const messageId = tgRes.ok ? (await tgRes.json()).result?.message_id : null;
            if (messageId) {
                mirrored = true;
                await (supabase as any)
                    .from("logbook_entries")
                    .update({ telegram_message_id: messageId, telegram_chat_id: chatId })
                    .eq("id", entry.id);
            } else {
                console.error("Telegram sendMessage failed", { status: tgRes.status });
            }
        } catch {
            console.error("Telegram mirror failed; credential-bearing request details omitted");
        }
    }

    return NextResponse.json({ success: true, entry, mirrored: mirrored || !botToken || !chatId });
}
