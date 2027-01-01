import { api, unwrap } from "../api/client";
import type { MessagePage } from "../features/messages/cache";
import type { Message } from "../types/message";

/** A page of a channel's messages, newest first, older than {@code before} if given. */
export const getChannelMessages = (channelId: number, before?: string): Promise<MessagePage> =>
  unwrap(
    api.GET("/api/messages/channels/{channelId}", {
      params: { path: { channelId }, query: { before } },
    }),
  );

export const editMessage = (messageId: string, content: string): Promise<Message> =>
  unwrap(
    api.PUT("/api/messages/{messageId}", {
      params: { path: { messageId } },
      body: { content },
    }),
  );

export const deleteMessage = async (messageId: string): Promise<void> => {
  await unwrap(
    api.DELETE("/api/messages/{messageId}", {
      params: { path: { messageId } },
    }),
  );
};
