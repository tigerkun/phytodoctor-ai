import type { GardenContext } from '../lib/assistantContext';
import { authHeaders, cloudSignInRequiredMessage, hasCloudAuth } from '../lib/authSession';

export interface Message {
  role: 'user' | 'model';
  content: string;
}

export async function chatWithGardener(messages: Message[], garden?: GardenContext): Promise<string> {
  if (!hasCloudAuth()) {
    const err = new Error(cloudSignInRequiredMessage('Gardener AI cloud chat'));
    (err as any).code = 'SIGN_IN_REQUIRED';
    throw err;
  }
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
      },
      body: JSON.stringify(garden ? { messages, garden } : { messages }),
    });

    const result = await response.json();
    if (response.ok && result.content) return result.content;
    throw new Error(result.error || `HTTP ${response.status}`);
  } catch (err) {
    console.warn("Network or server connection issue for Chat API:", err);
    throw err;
  }
}

export const chatWithBotanist = chatWithGardener;
