import { withRetry } from "../http.js";

/** Posts a message to a Google Chat space through an incoming webhook URL. */
export async function postToGoogleChat(webhookUrl: string, text: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (!/^https:\/\/chat\.googleapis\.com\//.test(webhookUrl)) {
    throw new Error("GOOGLE_CHAT_WEBHOOK_URL must be a https://chat.googleapis.com/ webhook");
  }
  await withRetry(
    () =>
      fetchImpl(webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ text }),
      }),
    { service: "Google Chat" },
  );
}
