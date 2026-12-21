import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { GatewayError, PaymentRequiredError, RateLimitError, streamResponse } from "@lovable.dev/ai-gateway";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { systemPrompt } from "@/services/gemini";

// The built-in AI of the studio's chat: signed-in people only, each with a daily allowance
// counted in the database, because every answer is paid for by the app's owner.

const Body = z.object({
  mode: z.string().max(80),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(60_000) }))
    .min(1)
    .max(8),
  files: z.record(z.string().max(300), z.string().max(400_000)),
  image: z
    .object({ mimeType: z.string().regex(/^image\/(png|jpeg|webp|gif)$/), data: z.string().max(6_000_000) })
    .nullable(),
});

const MAX_CONTEXT = 600_000;

const refuse = (status: number, message: string) =>
  new Response(JSON.stringify({ message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = process.env["SUPABASE_URL"];
        const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
        if (!url || !key) return refuse(500, "Die eingebaute KI ist nicht eingerichtet.");

        const token = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
        if (token.split(".").length !== 3)
          return refuse(401, "Bitte melde dich an, um die eingebaute KI zu nutzen.");
        const supabase = createClient<Database>(url, key, {
          global: {
            fetch: (input, init) => {
              const headers = new Headers(init?.headers);
              headers.set("apikey", key);
              headers.set("Authorization", `Bearer ${token}`);
              return fetch(input, { ...init, headers });
            },
          },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const claims = await supabase.auth.getClaims(token);
        if (claims.error || !claims.data?.claims.sub)
          return refuse(401, "Bitte melde dich erneut an, um die eingebaute KI zu nutzen.");

        let body: z.infer<typeof Body>;
        try {
          body = Body.parse(await request.json());
        } catch {
          return refuse(400, "Die Anfrage konnte nicht gelesen werden.");
        }
        const last = body.messages[body.messages.length - 1];
        if (!last || last.role !== "user") return refuse(400, "Die Anfrage konnte nicht gelesen werden.");
        if (Object.values(body.files).reduce((sum, text) => sum + text.length, 0) > MAX_CONTEXT)
          return refuse(413, "Der ausgewählte Kontext ist zu groß. Bitte weniger Dateien auswählen.");

        const left = await supabase.rpc("claim_ai_request");
        if (left.error) {
          console.error(`claim_ai_request: ${left.error.message}`);
          return refuse(500, "Die eingebaute KI ist gerade nicht erreichbar. Bitte erneut versuchen.");
        }
        if (left.data < 0)
          return refuse(
            429,
            "Dein Tageskontingent der eingebauten KI ist aufgebraucht. Morgen geht es weiter – oder du verbindest in den Einstellungen einen eigenen Schlüssel.",
          );

        try {
          const stream = await streamResponse({
            model: "openai/gpt-6-astra",
            instructions: systemPrompt(body.mode, body.files),
            reasoning: { effort: "low" },
            max_output_tokens: 4000,
            input: body.messages.map((message, index) =>
              message.role === "user" && body.image && index === body.messages.length - 1
                ? {
                    role: "user" as const,
                    content: [
                      { type: "input_text" as const, text: message.content },
                      {
                        type: "input_image" as const,
                        detail: "auto" as const,
                        image_url: `data:${body.image.mimeType};base64,${body.image.data}`,
                      },
                    ],
                  }
                : { role: message.role, content: message.content },
            ),
          });
          const encoder = new TextEncoder();
          const text = new ReadableStream<Uint8Array>({
            async start(controller) {
              try {
                for await (const event of stream)
                  if (event.type === "response.output_text.delta")
                    controller.enqueue(encoder.encode(event.delta));
                controller.close();
              } catch (error) {
                console.error(error);
                controller.error(error);
              }
            },
          });
          return new Response(text, {
            headers: {
              "content-type": "text/plain; charset=utf-8",
              "cache-control": "no-store",
              "x-ai-requests-left": String(left.data),
            },
          });
        } catch (error) {
          console.error(error);
          if (error instanceof PaymentRequiredError)
            return refuse(402, "Die eingebaute KI ist gerade nicht verfügbar. Du kannst in den Einstellungen einen eigenen Schlüssel verbinden.");
          if (error instanceof RateLimitError)
            return refuse(429, "Die eingebaute KI ist gerade ausgelastet. Bitte in einem Moment erneut versuchen.");
          return refuse(
            502,
            error instanceof GatewayError
              ? "Die eingebaute KI konnte die Anfrage nicht beantworten. Bitte erneut versuchen."
              : "KI-Anfrage fehlgeschlagen.",
          );
        }
      },
    },
  },
});
